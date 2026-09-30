import React from 'react';
import { GameAnalysis, MoveAnalysis, MoveQuality } from '../types/chess';
import { formatEval, reviewBadgeQuality } from '../utils/analysis';
import { QualityGlyph } from './QualityGlyph';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Play,
  Pause,
  RotateCcw,
  RefreshCcw,
  Sparkles,
  Dumbbell,
} from 'lucide-react';

interface ReviewPanelProps {
  game: GameAnalysis;
  targetPlayer: string;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onFlipBoard: () => void;
  onStartTraining: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onReanalyze: () => void;
}

const BADGE_CONFIG: Record<
  MoveQuality,
  { label: string; bg: string; text: string }
> = {
  brilliant: { label: 'Brillant', bg: 'var(--color-brilliant)', text: '#ffffff' },
  great: { label: 'Großartig', bg: 'var(--color-great)', text: '#ffffff' },
  best: { label: 'Bester Zug', bg: 'var(--color-best)', text: '#ffffff' },
  excellent: { label: 'Exzellent', bg: 'var(--color-excellent)', text: '#203211' },
  good: { label: 'Gut', bg: 'var(--color-good)', text: '#252a12' },
  book: { label: 'Buch', bg: 'var(--color-book)', text: '#33240c' },
  inaccuracy: { label: 'Ungenau', bg: 'var(--color-inaccuracy)', text: '#382706' },
  mistake: { label: 'Fehler', bg: 'var(--color-mistake)', text: '#ffffff' },
  blunder: { label: 'Patzer', bg: 'var(--color-blunder)', text: '#ffffff' },
  miss: { label: 'Verpasst', bg: 'var(--color-miss)', text: '#ffffff' },
};

// Guard gegen unbekannte Legacy-Qualities (z. B. nach Analyse-Änderungen)
const FALLBACK_BADGE = BADGE_CONFIG.best;
const badgeFor = (quality: MoveQuality) => BADGE_CONFIG[quality] ?? FALLBACK_BADGE;

const QualityPill: React.FC<{ quality: MoveQuality }> = ({ quality }) => {
  const badge = badgeFor(quality);
  return (
    <span className="quality-pill" style={{ backgroundColor: badge.bg, color: badge.text }}>
      <span className="quality-pill-icon"><QualityGlyph quality={quality} /></span>
      <span>{badge.label}</span>
    </span>
  );
};

const MoveQualityMark: React.FC<{ quality: MoveQuality; title?: string }> = ({ quality, title }) => {
  const badge = badgeFor(quality);
  return (
    <span
      className="move-quality-mark"
      style={{ backgroundColor: badge.bg, color: badge.text }}
      title={title ?? badge.label}
      aria-label={title ?? badge.label}
    >
      <QualityGlyph quality={quality} />
    </span>
  );
};

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  game,
  targetPlayer,
  currentPly,
  onSelectPly,
  onFlipBoard,
  onStartTraining,
  isPlaying,
  onTogglePlay,
  onReanalyze,
}) => {
  const currentMove: MoveAnalysis | undefined = currentPly > 0 ? game.moves[currentPly - 1] : undefined;

  // Fehler/Patzer des konfigurierten Spielers — Farbe aus dem Spielernamen ableiten.
  // Ist der Spieler nicht eindeutig zuzuordnen, werden alle Fehler gezeigt (wie bisher).
  const target = targetPlayer.trim().toLowerCase();
  const isUserWhite = game.white.toLowerCase().includes(target) && !game.black.toLowerCase().includes(target);
  const isUserBlack = game.black.toLowerCase().includes(target) && !game.white.toLowerCase().includes(target);
  const playerColor: 'w' | 'b' | null = isUserWhite ? 'w' : isUserBlack ? 'b' : null;
  const playerMistakes = game.moves.filter(
    (m) => (m.quality === 'mistake' || m.quality === 'blunder') && (!playerColor || m.color === playerColor)
  );

  return (
    <div className="analysis-panel">
      {/* Game Header */}
      <div style={{ padding: '16px 18px', borderBottom: '1px solid #2b2922', background: '#24231e' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '0.8rem', color: '#a8a6a0', fontWeight: 600 }}>
            {game.openingName || game.eco} • {game.date}
          </span>
          <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#81b64c' }}>
            {game.result}
          </span>
        </div>
        <button
          className="btn-secondary"
          onClick={onReanalyze}
          style={{ width: '100%', marginBottom: '12px', padding: '7px 10px', fontSize: '0.8rem' }}
        >
          <RefreshCcw size={14} />
          <span>Mit Stockfish neu analysieren</span>
        </button>

        {/* Players & Accuracy Scores */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          {/* White Player */}
          <div style={{ background: '#161512', padding: '8px 12px', borderRadius: '8px', border: '1px solid #3a372f' }}>
            <div style={{ fontSize: '0.78rem', color: '#a8a6a0', display: 'flex', justifyContent: 'space-between' }}>
              <span>♔ Weiß</span>
              {game.whiteElo && <span>{game.whiteElo}</span>}
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#ffffff', margin: '2px 0' }}>
              {game.white}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '1.1rem', fontWeight: 800, color: '#81b64c' }}>
                {game.accuracyWhite}%
              </span>
              <span style={{ fontSize: '0.7rem', color: '#a8a6a0' }}>Genauigkeit</span>
            </div>
          </div>

          {/* Black Player */}
          <div style={{ background: '#161512', padding: '8px 12px', borderRadius: '8px', border: '1px solid #3a372f' }}>
            <div style={{ fontSize: '0.78rem', color: '#a8a6a0', display: 'flex', justifyContent: 'space-between' }}>
              <span>♚ Schwarz</span>
              {game.blackElo && <span>{game.blackElo}</span>}
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#ffffff', margin: '2px 0' }}>
              {game.black}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '1.1rem', fontWeight: 800, color: '#81b64c' }}>
                {game.accuracyBlack}%
              </span>
              <span style={{ fontSize: '0.7rem', color: '#a8a6a0' }}>Genauigkeit</span>
            </div>
          </div>
        </div>

        {/* Training CTA Button */}
        {playerMistakes.length > 0 && (
          <button
            className="btn-primary"
            style={{ width: '100%', marginTop: '12px', padding: '9px 14px', fontSize: '0.86rem' }}
            onClick={onStartTraining}
          >
            <Dumbbell size={16} />
            Fehler trainieren ({playerMistakes.length} Patzer / Fehler)
          </button>
        )}
      </div>

      {/* Move Quality Review Box (Active Move) */}
      <div style={{ padding: '14px 18px', borderBottom: '1px solid #2b2922', background: '#24231e', minHeight: '94px' }}>
        {currentMove ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <QualityPill quality={reviewBadgeQuality(currentMove)} />
                {currentMove.openingAnnotation && (currentMove.quality === 'mistake' || currentMove.quality === 'blunder') && (
                  <QualityPill quality={currentMove.quality} />
                )}
                <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                  {currentMove.moveNumber}.{currentMove.color === 'w' ? '' : '..'}{' '}
                  {currentMove.san}
                </span>
              </div>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#cbc9c4' }}>
                Eval: {formatEval(currentMove.evalAfter.scoreCp, currentMove.evalAfter.mate)}
              </span>
            </div>

            <div style={{ fontSize: '0.82rem', color: '#bcbab4', lineHeight: '1.3' }}>
              {currentMove.openingAnnotation
                ? `${currentMove.openingAnnotation}${currentMove.quality === 'mistake' || currentMove.quality === 'blunder' ? ` · ${currentMove.comment || ''}` : ''}`
                : currentMove.comment}
            </div>

            {currentMove.evalBefore.bestMoveUci && currentMove.evalBefore.bestMoveUci !== currentMove.uci &&
              (currentMove.quality === 'mistake' || currentMove.quality === 'blunder' ||
                (!currentMove.openingAnnotation && currentMove.quality !== 'best' && currentMove.quality !== 'book')) && (
              <div style={{ marginTop: '6px', fontSize: '0.8rem', color: '#81b64c', fontWeight: 600 }}>
                💡 Besser vor diesem Zug: {currentMove.evalBefore.bestMoveUci} (
                {formatEval(currentMove.evalBefore.scoreCp, currentMove.evalBefore.mate)})
                <button
                  type="button"
                  onClick={() => onSelectPly(currentPly - 1)}
                  style={{ marginLeft: '8px', border: 0, padding: 0, background: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
                >
                  Stellung davor zeigen
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#a8a6a0', fontSize: '0.85rem' }}>
            <Sparkles size={18} color="#81b64c" />
            <span>Klicke auf einen Zug oder navigiere mit den Pfeilen zur Analyse.</span>
          </div>
        )}
      </div>

      {/* Move List Table */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 12px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '40px 1fr 1fr', gap: '4px', fontSize: '0.85rem' }}>
          {Array.from({ length: Math.ceil(game.moves.length / 2) }).map((_, moveIdx) => {
            const whiteMove = game.moves[moveIdx * 2];
            const blackMove = game.moves[moveIdx * 2 + 1];
            const isWhiteActive = currentPly === moveIdx * 2 + 1;
            const isBlackActive = currentPly === moveIdx * 2 + 2;

            return (
              <React.Fragment key={moveIdx}>
                {/* Move Number */}
                <div style={{ color: '#7d7b74', fontWeight: 600, padding: '4px 0' }}>
                  {moveIdx + 1}.
                </div>

                {/* White Move */}
                <div
                  style={{
                    padding: '4px 8px',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    background: isWhiteActive ? '#3a372f' : 'transparent',
                    color: isWhiteActive ? '#ffffff' : '#e3e1dc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontWeight: isWhiteActive ? 700 : 500,
                  }}
                  onClick={() => onSelectPly(moveIdx * 2 + 1)}
                >
                  <span className="review-move-san">{whiteMove?.san}</span>
                  {whiteMove && (
                    <span className="move-quality-marks">
                      <MoveQualityMark quality={reviewBadgeQuality(whiteMove)} title={whiteMove.openingAnnotation} />
                      {whiteMove.openingAnnotation && (whiteMove.quality === 'mistake' || whiteMove.quality === 'blunder')
                        ? <MoveQualityMark quality={whiteMove.quality} /> : null}
                    </span>
                  )}
                </div>

                {/* Black Move */}
                <div
                  style={{
                    padding: '4px 8px',
                    borderRadius: '5px',
                    cursor: blackMove ? 'pointer' : 'default',
                    background: isBlackActive ? '#3a372f' : 'transparent',
                    color: isBlackActive ? '#ffffff' : '#e3e1dc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontWeight: isBlackActive ? 700 : 500,
                  }}
                  onClick={() => blackMove && onSelectPly(moveIdx * 2 + 2)}
                >
                  <span className="review-move-san">{blackMove?.san}</span>
                  {blackMove && (
                    <span className="move-quality-marks">
                      <MoveQualityMark quality={reviewBadgeQuality(blackMove)} title={blackMove.openingAnnotation} />
                      {blackMove.openingAnnotation && (blackMove.quality === 'mistake' || blackMove.quality === 'blunder')
                        ? <MoveQualityMark quality={blackMove.quality} /> : null}
                    </span>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Navigation Controls Toolbar */}
      <div
        style={{
          padding: '10px 16px',
          borderTop: '1px solid #2b2922',
          background: '#24231e',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            className="btn-icon"
            onClick={() => onSelectPly(0)}
            disabled={currentPly === 0}
            title="Zum Anfang"
          >
            <ChevronsLeft size={18} />
          </button>
          <button
            className="btn-icon"
            onClick={() => onSelectPly(Math.max(0, currentPly - 1))}
            disabled={currentPly === 0}
            title="Vorheriger Zug (Pfeil Links)"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="btn-icon"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause' : 'Autoplay'}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button
            className="btn-icon"
            onClick={() => onSelectPly(Math.min(game.moves.length, currentPly + 1))}
            disabled={currentPly === game.moves.length}
            title="Nächster Zug (Pfeil Rechts)"
          >
            <ChevronRight size={18} />
          </button>
          <button
            className="btn-icon"
            onClick={() => onSelectPly(game.moves.length)}
            disabled={currentPly === game.moves.length}
            title="Zum Ende"
          >
            <ChevronsRight size={18} />
          </button>
        </div>

        <button className="btn-secondary" onClick={onFlipBoard} title="Brett drehen">
          <RotateCcw size={16} />
          <span>Drehen</span>
        </button>
      </div>
    </div>
  );
};
