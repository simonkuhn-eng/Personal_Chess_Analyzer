import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Chess } from 'chess.js';
import { GameAnalysis, MoveAnalysis } from '../types/chess';
import { formatEval } from '../utils/analysis';
import { Chessboard } from './Chessboard';
import { sounds } from '../utils/sound';
import { explainWrongMove, MoveExplanation } from '../utils/moveExplanation';
import { judgeTrainingAttempt, TrainingJudgement } from '../utils/trainingJudge';
import { ReviewOutcome, ReviewStore, applyReview, formatDueIn, loadReviews, saveReviews } from '../utils/reviews';
import { CheckCircle2, AlertCircle, Eye, ArrowRight, X, Lightbulb, Play, RotateCcw, Undo2, Waypoints } from 'lucide-react';
import { useLinePlayback } from '../hooks/useLinePlayback';

interface TrainingModalProps {
  game: GameAnalysis;
  targetPlayer: string;
  onClose: () => void;
}

export const TrainingModal: React.FC<TrainingModalProps> = ({ game, targetPlayer, onClose }) => {
  // Nur Fehler/Patzer des konfigurierten Spielers trainieren (T13: EXAKTER
  // Namensvergleich — includes() fand fremde Spieler mit Namenspräfix wie
  // "audit-user" vs "audit-user-other"; bei unbekannter Farbe wird NICHT
  // beides trainiert, sondern ehrlich nichts).
  const mistakePuzzles = useMemo(() => {
    const target = targetPlayer.trim().toLowerCase();
    const isUserWhite = game.white.trim().toLowerCase() === target;
    const isUserBlack = game.black.trim().toLowerCase() === target;
    const playerColor: 'w' | 'b' | null = isUserWhite && !isUserBlack ? 'w' : isUserBlack && !isUserWhite ? 'b' : null;
    if (!playerColor) return [];
    return game.moves.filter(
      (m) => (m.quality === 'mistake' || m.quality === 'blunder')
        && m.color === playerColor
        && (m.evalBefore.bestMoveUci || '').length >= 4
    );
  }, [game, targetPlayer]);

  // T15: gemeinsame Review-Persistenz — gleiche Karten-IDs wie das Deck
  // (`gameId:ply`), damit Partie-Modal und Deck EINEN konsistenten
  // Lernfortschritt teilen statt getrennt zu zählen.
  const [store, setStore] = useState<ReviewStore>(() => loadReviews(targetPlayer));
  const helpedRef = useRef(false);
  const recordReview = (key: string, outcome: ReviewOutcome) => {
    setStore((prev) => {
      const next: ReviewStore = { version: 1, reviews: { ...prev.reviews } };
      applyReview(next, key, outcome);
      saveReviews(targetPlayer, next);
      return next;
    });
  };

  const [currentIndex, setCurrentIndex] = useState(0);
  const [userSuccess, setUserSuccess] = useState<boolean | null>(null);
  const [acceptedReason, setAcceptedReason] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [lastTrainingMove, setLastTrainingMove] = useState<{ from: string; to: string } | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  const [playedArrowVisible, setPlayedArrowVisible] = useState(false);
  const [explanation, setExplanation] = useState<MoveExplanation | null>(null);
  const [explanationLoading, setExplanationLoading] = useState(false);
  const [lastWrongUci, setLastWrongUci] = useState<string | null>(null);
  // T09: checking = Judge/Erklärung läuft; introLock = 1s-Einblendung des
  // vorigen Gegnerzugs — Brett in beiden Phasen gesperrt.
  const [checking, setChecking] = useState(false);
  const [introLock, setIntroLock] = useState(true);
  const [boardFen, setBoardFen] = useState<string>(
    mistakePuzzles[0]?.fenBefore || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  );

  // T09: Generationszähler gegen späte Promises (Puzzlewechsel/Unmount) +
  // Auto-Playback max. einmal pro Versuch.
  const attemptGenRef = useRef(0);
  const autoPlaybackGenRef = useRef(-1);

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

  // Automatisch abspielen, sobald die Erklärung (mit Widerlegungslinie) da ist —
  // aber höchstens EINMAL pro Versuch (T09).
  useEffect(() => {
    if (!explanation || explanation.refutationLineUci.length === 0 || !lastWrongUci) return;
    if (playback.playing || playback.finished) return;
    if (autoPlaybackGenRef.current === attemptGenRef.current) return;
    autoPlaybackGenRef.current = attemptGenRef.current;
    const timer = window.setTimeout(() => playback.start(), 900);
    return () => window.clearTimeout(timer);
  }, [explanation, lastWrongUci, playback.playing, playback.finished, playback.start]);

  useEffect(() => {
    if (!currentPuzzle) return;

    let animationTimer: number | undefined;
    // T09: neuer Versuch → neue Generation + Playback-Reset (auch bei
    // identischer Ausgangs-FEN).
    attemptGenRef.current += 1;
    autoPlaybackGenRef.current = -1;
    playback.reset();

    setLastTrainingMove(null);
    setHintVisible(false);
    helpedRef.current = false; // T15: neues Puzzle → Hilfsflag zurücksetzen
    setPlayedArrowVisible(false);
    setExplanation(null);
    setExplanationLoading(false);
    setLastWrongUci(null);
    setChecking(false);
    setBoardFen(previousMove?.fenBefore || currentPuzzle.fenBefore);

    if (previousMove) {
      setIntroLock(true);
      animationTimer = window.setTimeout(() => {
        setBoardFen(currentPuzzle.fenBefore);
        setLastTrainingMove({ from: previousMove.from, to: previousMove.to });
        setIntroLock(false);
      }, 1000);
    } else {
      setIntroLock(false);
    }

    return () => {
      if (animationTimer !== undefined) window.clearTimeout(animationTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, currentPuzzle?.ply]);

  useEffect(() => {
    return () => {
      // T09: Unmount invalidiert in-flight Judge-/Erklär-Promises.
      attemptGenRef.current += 1;
    };
  }, []);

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

  const evaluateAfter = (fen: string) =>
    (window.electronAPI?.engine?.evaluateFen
      ? window.electronAPI.engine.evaluateFen(fen, 12)
      : Promise.resolve(null));

  // T07: Schachliche Bewertung statt reiner UCI-Vergleichs.
  const applyJudgement = (judgement: TrainingJudgement, playedUci: string) => {
    setChecking(false);
    if (judgement.verdict.kind === 'uncertain') {
      // R03: Technikproblem — kein Scheduler-Eintrag (Mastery unverändert),
      // ehrliche Meldung; der Versuch kann wiederholt werden (Brett bleibt
      // bedienbar, userSuccess bleibt null).
      setAcceptedReason(judgement.verdict.reason);
      return;
    }
    if (judgement.verdict.kind === 'best' || judgement.verdict.kind === 'accepted') {
      // Zug real ausfuehren: vollständige UCI inkl. gewählter Umwandlungsfigur (T07/T08).
      if (judgement.fenAfter) setBoardFen(judgement.fenAfter);
      setUserSuccess(true);
      setAcceptedReason(judgement.verdict.kind === 'accepted' ? judgement.verdict.reason : null);
      sounds.playSuccess();
      // T15: unabhängige richtige Antwort verlängert das Intervall; mit
      // Hinweis/Lösung nur kurze Wiederholung. Enginefehler zählen nicht.
      recordReview(`${game.id}:${currentPuzzle.ply}`, helpedRef.current ? 'help' : 'correct');
      helpedRef.current = false;
      confetti({
        particleCount: 70,
        spread: 60,
        origin: { y: 0.6 },
      });
    } else {
      // T15: unabhängiger Fehlversuch = Lapse (kurze Wiederholung).
      recordReview(`${game.id}:${currentPuzzle.ply}`, 'wrong');
      helpedRef.current = false;
      setUserSuccess(false);
      sounds.playBlunder();
      setLastWrongUci(playedUci);
      // Erklärung nachschieben — generationsgebunden + .catch (T09).
      const gen = attemptGenRef.current;
      setExplanation(null);
      setExplanationLoading(true);
      void explainWrongMove(
        currentPuzzle.fenBefore,
        playedUci,
        currentPuzzle.evalBefore.bestMoveUci,
        currentPuzzle.evalBefore
      )
        .then((result) => {
          if (attemptGenRef.current !== gen) return;
          setExplanation(result);
        })
        .catch(() => {
          if (attemptGenRef.current !== gen) return;
          setExplanation(null);
        })
        .finally(() => {
          if (attemptGenRef.current !== gen) return;
          setExplanationLoading(false);
        });
    }
    setLastTrainingMove({ from: playedUci.substring(0, 2), to: playedUci.substring(2, 4) });
  };

  const handleUserMove = (move: { from: string; to: string; promotion?: string }) => {
    // T09: während Prüfung, Intro-Einblendung, Feedback oder Playback keine
    // weiteren Versuche.
    if (userSuccess !== null || checking || introLock || playback.active) return;

    const playedUci = (move.from + move.to + (move.promotion || '')).toLowerCase();
    setChecking(true);
    const gen = attemptGenRef.current;
    judgeTrainingAttempt(
      currentPuzzle.fenBefore,
      playedUci,
      currentPuzzle.evalBefore.bestMoveUci,
      currentPuzzle.evalBefore,
      { evaluateAfter }
    )
      .then((judgement) => {
        if (attemptGenRef.current !== gen) return; // Puzzle gewechselt — verwerfen
        applyJudgement(judgement, playedUci);
      })
      .catch(() => {
        if (attemptGenRef.current !== gen) return;
        setChecking(false);
      });
  };

  const handleNextPuzzle = () => {
    if (currentIndex < mistakePuzzles.length - 1) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setUserSuccess(null);
      setAcceptedReason(null);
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
    helpedRef.current = true; // T15: Lösung gezeigt = unterstützte Antwort
  };

  const handleHint = () => {
    setHintVisible(true);
    helpedRef.current = true; // T15: Hinweis = unterstützte Antwort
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
              Zug {currentPuzzle.moveNumber} • {currentPuzzle.color === 'w' ? 'Weiß' : 'Schwarz'} ist am Zug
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
              interactive={userSuccess === null && !checking && !introLock && !showPlayback}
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
                <span>
                  {acceptedReason ? `Richtig! ${acceptedReason}` : 'Perfekt gelöst! Das ist der stärkste Zug in dieser Stellung.'}
                  {` Nächste Wiederholung: ${formatDueIn(store.reviews[`${game.id}:${currentPuzzle.ply}`])}`}
                </span>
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

            {/* R03: Technikproblem — ehrlicher Hinweis, kein Scheduler-Eintrag */}
            {userSuccess === null && acceptedReason !== null && (
              <div
                style={{
                  background: 'rgba(224, 195, 106, 0.12)',
                  border: '1px solid rgba(224, 195, 106, 0.4)',
                  padding: '14px',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#e0c36a',
                  fontWeight: 600,
                }}
              >
                <AlertCircle size={22} />
                <span>{acceptedReason} Du kannst den Zug erneut versuchen.</span>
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
