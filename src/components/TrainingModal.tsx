import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Chess } from 'chess.js';
import { GameAnalysis, MoveAnalysis } from '../types/chess';
import { formatEval } from '../utils/analysis';
import { Chessboard } from './Chessboard';
import { sounds } from '../utils/sound';
import { explainWrongMove, MoveExplanation } from '../utils/moveExplanation';
import { CheckCircle2, AlertCircle, Eye, ArrowRight, X, Lightbulb, Play, RotateCcw, Undo2, Waypoints } from 'lucide-react';
import { useLinePlayback } from '../hooks/useLinePlayback';

interface TrainingModalProps {
  game: GameAnalysis;
  targetPlayer: string;
  onClose: () => void;
}

export const TrainingModal: React.FC<TrainingModalProps> = ({ game, targetPlayer, onClose }) => {
  // Nur Fehler/Patzer des konfigurierten Spielers trainieren (Farbe aus dem Namen ableiten).
  // Karten ohne gültige Engine-Empfehlung (bestMoveUci leer, z. B. Engine fehlte bei
  // der Analyse) wären unspielbar — diese werden ausgefiltert.
  const mistakePuzzles = useMemo(() => {
    const target = targetPlayer.trim().toLowerCase();
    const isUserWhite = game.white.toLowerCase().includes(target) && !game.black.toLowerCase().includes(target);
    const isUserBlack = game.black.toLowerCase().includes(target) && !game.white.toLowerCase().includes(target);
    const playerColor: 'w' | 'b' | null = isUserWhite ? 'w' : isUserBlack ? 'b' : null;
    return game.moves.filter(
      (m) => (m.quality === 'mistake' || m.quality === 'blunder')
        && (!playerColor || m.color === playerColor)
        && (m.evalBefore.bestMoveUci || '').length >= 4
    );
  }, [game, targetPlayer]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [userSuccess, setUserSuccess] = useState<boolean | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [lastTrainingMove, setLastTrainingMove] = useState<{ from: string; to: string } | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  const [playedArrowVisible, setPlayedArrowVisible] = useState(false);
  const [explanation, setExplanation] = useState<MoveExplanation | null>(null);
  const [explanationLoading, setExplanationLoading] = useState(false);
  const [lastWrongUci, setLastWrongUci] = useState<string | null>(null);
  const [boardFen, setBoardFen] = useState<string>(
    mistakePuzzles[0]?.fenBefore || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  );

  const currentPuzzle: MoveAnalysis | undefined = mistakePuzzles[currentIndex];

  const currentPuzzleIndex = currentPuzzle ? game.moves.findIndex((move) => move.ply === currentPuzzle.ply) : -1;
  const previousMove = currentPuzzleIndex > 0 ? game.moves[currentPuzzleIndex - 1] : undefined;

  // Wiedergabe des Fehlversuchs + Widerlegung auf dem Brett
  const PLAYBACK_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const playbackFenStart = currentPuzzle?.fenBefore || PLAYBACK_START_FEN;
  const playbackLine = useMemo(
    () => (explanation && lastWrongUci ? [lastWrongUci, ...explanation.refutationLineUci] : []),
    [explanation, lastWrongUci]
  );
  const playback = useLinePlayback(playbackFenStart, playbackLine, 1000);

  // Automatisch abspielen, sobald die Erklärung (mit Widerlegungslinie) da ist
  useEffect(() => {
    if (!explanation || explanation.refutationLineUci.length === 0 || !lastWrongUci) return;
    if (playback.playing || playback.finished) return;
    const timer = window.setTimeout(() => playback.start(), 900);
    return () => window.clearTimeout(timer);
  }, [explanation, lastWrongUci, playback.playing, playback.finished, playback.start]);

  useEffect(() => {
    if (!currentPuzzle) return;

    let animationTimer: number | undefined;
    setLastTrainingMove(null);
    setHintVisible(false);
    setPlayedArrowVisible(false);
    setExplanation(null);
    setExplanationLoading(false);
    setLastWrongUci(null);
    setBoardFen(previousMove?.fenBefore || currentPuzzle.fenBefore);

    if (previousMove) {
      animationTimer = window.setTimeout(() => {
        setBoardFen(currentPuzzle.fenBefore);
        setLastTrainingMove({ from: previousMove.from, to: previousMove.to });
      }, 1000);
    }

    return () => {
      if (animationTimer !== undefined) window.clearTimeout(animationTimer);
    };
  }, [currentIndex, currentPuzzle?.ply]);

  const playedMoveSan = currentPuzzle
    ? (() => {
        try {
          const chess = new Chess(currentPuzzle.fenBefore);
          const move = chess.move({
            from: currentPuzzle.uci.substring(0, 2) as import('chess.js').Square,
            to: currentPuzzle.uci.substring(2, 4) as import('chess.js').Square,
            promotion: currentPuzzle.uci[4],
          });
          return move.san;
        } catch {
          return currentPuzzle.san;
        }
      })()
    : '';

  if (!currentPuzzle) {
    return (
      <div className="modal-backdrop">
        <div className="modal-content" style={{ textAlign: 'center' }}>
          <h2 className="modal-title">Keine Fehler gefunden!</h2>
          <p style={{ color: '#a8a6a0', margin: '16px 0' }}>
            In dieser Partie wurden keine groben Fehler oder Patzer festgestellt. Hervorragende Leistung!
          </p>
          <button className="btn-primary" onClick={onClose} style={{ margin: '0 auto' }}>
            Zurück zur Analyse
          </button>
        </div>
      </div>
    );
  }

  const handleUserMove = (move: { from: string; to: string; promotion?: string }) => {
    if (userSuccess) return;

    const playedUci = move.from + move.to + (move.promotion || '');
    const bestUci = currentPuzzle.evalBefore.bestMoveUci;

    // Check if played move matches best move or if it's the exact same target
    if (playedUci === bestUci || (move.from === bestUci.substring(0, 2) && move.to === bestUci.substring(2, 4))) {
      // Zug real ausfuehren: Figur zieht/schlaegt mit Slide-Animation, statt
      // nur einen Pfeil zu zeigen.
      try {
        const played = new Chess(currentPuzzle.fenBefore);
        played.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
        setBoardFen(played.fen());
      } catch {
        /* Fallback: Stellung bleibt, Pfeil-Markierung reicht */
      }
      setUserSuccess(true);
      sounds.playSuccess();
      confetti({
        particleCount: 70,
        spread: 60,
        origin: { y: 0.6 },
      });
    } else {
      setUserSuccess(false);
      sounds.playBlunder();
      setLastWrongUci(playedUci);
      // Erklärung per Stockfish nachschieben: warum ist der Versuch schlecht,
      // warum ist der Erwartungszug besser?
      setExplanation(null);
      setExplanationLoading(true);
      void explainWrongMove(
        currentPuzzle.fenBefore,
        playedUci,
        bestUci,
        currentPuzzle.evalBefore
      )
        .then((result) => setExplanation(result))
        .finally(() => setExplanationLoading(false));
    }
    setLastTrainingMove({ from: move.from, to: move.to });
  };

  const handleNextPuzzle = () => {
    if (currentIndex < mistakePuzzles.length - 1) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setUserSuccess(null);
      setRevealed(false);
      setExplanation(null);
      setExplanationLoading(false);
      setLastWrongUci(null);
    } else {
      onClose();
    }
  };

  const handleRevealSolution = () => {
    setRevealed(true);
  };

  const handleHint = () => {
    setHintVisible(true);
  };

  const bestMoveFrom = currentPuzzle.evalBefore.bestMoveUci.substring(0, 2);

  // Während der Wiedergabe zeigt das Brett die Widerlegungslinie statt der Ausgangsstellung
  const showPlayback = userSuccess === false && playback.active;
  const displayFen = showPlayback ? playback.fen : boardFen;
  const displayLastMove = showPlayback
    ? playback.lastMove
    : userSuccess === true && lastTrainingMove
      ? { ...lastTrainingMove, quality: 'best' as const }
      : lastTrainingMove;

  const bestArrow =
    revealed || userSuccess
      ? {
          from: currentPuzzle.evalBefore.bestMoveUci.substring(0, 2),
          to: currentPuzzle.evalBefore.bestMoveUci.substring(2, 4),
        }
      : null;

  return (
    <div className="modal-backdrop">
      <div
        className="modal-content training-modal"
      >
        <div className="training-titlebar">
          <div>
            <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span>Fehler trainieren</span>
              <span className="brand-badge">
                {currentIndex + 1} von {mistakePuzzles.length}
              </span>
            </h2>
            <div className="training-turn">
              Zug {Math.floor((currentPuzzle.ply - 1) / 2) + 1} • {currentPuzzle.color === 'w' ? 'Weiß' : 'Schwarz'} ist am Zug
            </div>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="training-prompt">
          <div className="training-prompt-title">
            Gespielter Fehlerzug: <strong>{playedMoveSan}</strong>
            <span className={`training-quality ${currentPuzzle.quality === 'blunder' ? 'blunder' : 'mistake'}`}>
              {currentPuzzle.quality === 'blunder' ? 'Patzer' : 'Fehler'}
            </span>
          </div>
          <div className="training-prompt-text">
            Die Stellung wird vor diesem Zug gezeigt. Finde den besten Zug für {currentPuzzle.color === 'w' ? 'Weiß' : 'Schwarz'}.
          </div>
        </div>

        <div className="training-area">
          <div className="training-board">
            <Chessboard
              fen={displayFen}
              isFlipped={currentPuzzle.color === 'b'}
              bestMoveArrow={showPlayback ? null : bestArrow}
              lastMove={displayLastMove}
              hintSquare={!showPlayback && hintVisible ? bestMoveFrom : null}
              mistakeMoveArrow={!showPlayback && playedArrowVisible ? { from: currentPuzzle.from, to: currentPuzzle.to } : null}
              onMove={handleUserMove}
              interactive={!userSuccess && !showPlayback}
            />
          </div>
        </div>

        <div className="training-controls">
          <div className="training-insights">
            <div><span>Stellung vorher</span><strong>{formatEval(currentPuzzle.evalBefore.scoreCp, currentPuzzle.evalBefore.mate)}</strong></div>
            <div><span>Nach dem Fehler</span><strong>{formatEval(currentPuzzle.evalAfter.scoreCp, currentPuzzle.evalAfter.mate)}</strong></div>
            <div><span>Verlust</span><strong>{currentPuzzle.winChanceDrop.toFixed(1)}%</strong></div>
          </div>

          <div className="training-help-actions">
            <button className="btn-secondary" onClick={handleHint} disabled={hintVisible || Boolean(userSuccess)}>
              <Lightbulb size={16} />
              <span>{hintVisible ? `Beste Figur: ${bestMoveFrom}` : 'Hinweis: beste Figur markieren'}</span>
            </button>
            <button className="btn-secondary" onClick={() => setPlayedArrowVisible((visible) => !visible)}>
              <Waypoints size={16} />
              <span>{playedArrowVisible ? 'Fehlerpfeil ausblenden' : 'Gespielten Zug anzeigen'}</span>
            </button>
          </div>

            {/* Status Message */}
            {userSuccess === true && (
              <div
                style={{
                  background: 'rgba(129, 182, 76, 0.15)',
                  border: '1px solid #81b64c',
                  padding: '14px',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#81b64c',
                  fontWeight: 700,
                }}
              >
                <CheckCircle2 size={22} />
                <span>Perfekt gelöst! Das ist der stärkste Zug in dieser Stellung.</span>
              </div>
            )}

            {userSuccess === false && (
              <div
                style={{
                  background: 'rgba(202, 52, 49, 0.15)',
                  border: '1px solid #ca3431',
                  padding: '14px',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#ff6b68',
                  fontWeight: 700,
                }}
              >
                <AlertCircle size={22} />
                <span>Nicht ganz optimal. Probiere eine andere Idee oder lass dir die Lösung zeigen!</span>
              </div>
            )}

            {userSuccess === false && (
              <div className="training-explanation">
                {explanationLoading && !explanation && <div className="te-loading">Engine analysiert deinen Versuch …</div>}
                {explanation && (
                  <>
                    <div className="te-title">Warum ist {explanation.playedSan} ein Fehler?</div>
                    <ul className="te-list te-wrong">
                      {explanation.wrongReasons.map((reason, i) => <li key={i}>{reason}</li>)}
                    </ul>
                    <div className="te-title te-best-title">Warum ist {explanation.bestSan} besser?</div>
                    <ul className="te-list te-best">
                      {explanation.bestReasons.map((reason, i) => <li key={i}>{reason}</li>)}
                    </ul>
                    {explanation.bestLineSan.length > 0 && (
                      <div className="te-line"><span>Beste Fortsetzung</span> {explanation.bestLineSan.join(' ')}</div>
                    )}
                    {explanation.refutationLineUci.length > 0 && (
                      <div className="te-playback-row">
                        {!playback.playing && (
                          <button className="btn-secondary te-playback-btn" onClick={playback.start}>
                            {playback.finished ? <RotateCcw size={14} /> : <Play size={14} />}
                            <span>{playback.finished ? 'Ablauf erneut zeigen' : `Ablauf zeigen (${1 + explanation.refutationLineUci.length} Halbzüge)`}</span>
                          </button>
                        )}
                        {playback.active && (
                          <button className="btn-secondary te-playback-btn" onClick={playback.reset}>
                            <Undo2 size={14} />
                            <span>Zurück zur Stellung</span>
                          </button>
                        )}
                        <span className="te-playback-note">
                          {playback.playing ? 'Ablauf läuft …' : playback.finished ? 'Endstellung nach deinem Versuch' : 'Dein Versuch + Widerlegung'}
                        </span>
                      </div>
                    )}
                  </>
                )}
                {!explanationLoading && !explanation && (
                  <div className="te-loading">Erklärung nicht verfügbar — Engine im Hintergrund nicht erreichbar.</div>
                )}
              </div>
            )}

            {/* Actions */}
            <div className="training-actions">
              {!userSuccess && (
                <button className="btn-secondary" onClick={handleRevealSolution} style={{ flex: 1 }}>
                  <Eye size={16} />
                  Lösung zeigen
                </button>
              )}

              <button className="btn-primary" onClick={handleNextPuzzle} style={{ flex: 1 }}>
                <span>{currentIndex < mistakePuzzles.length - 1 ? 'Nächster Fehler' : 'Training abschließen'}</span>
                <ArrowRight size={16} />
              </button>
            </div>
        </div>
      </div>
    </div>
  );
};
