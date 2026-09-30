import React from 'react';
import { formatEval } from '../utils/analysis';

interface EvalBarProps {
  scoreCp: number;
  mate?: number;
  isFlipped?: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({ scoreCp, mate, isFlipped = false }) => {
  // Convert centipawns / mate into height percentage for White (0 - 100%)
  const getWhitePercentage = (): number => {
    if (mate !== undefined && mate === 0) {
      // Matt am Brett (T03): Gewinner aus dem white-POV-scoreCp-Vorzeichen
      return scoreCp >= 0 ? 100 : 0;
    }
    if (mate !== undefined && mate !== 0) {
      return mate > 0 ? 100 : 0;
    }
    // Sigmoidal percentage mapping centered at 50%
    const capped = Math.max(-1000, Math.min(1000, scoreCp));
    const pct = 50 + 50 * (2 / (1 + Math.exp(-0.004 * capped)) - 1);
    return Math.max(5, Math.min(95, pct));
  };

  const whitePct = getWhitePercentage();
  const blackPct = 100 - whitePct;

  // Format evaluation text
  const evalText = formatEval(scoreCp, mate);
  const isWhiteWinning = (mate && mate > 0) || (!mate && scoreCp >= 0);

  // If flipped, Black is on bottom, White on top
  const topPct = isFlipped ? whitePct : blackPct;
  const bottomPct = isFlipped ? blackPct : whitePct;
  const topColor = isFlipped ? '#ffffff' : '#161512';
  const bottomColor = isFlipped ? '#161512' : '#ffffff';

  return (
    <div className="eval-bar-wrapper">
      {/* Top Section */}
      <div
        className="eval-bar-top"
        style={{
          height: `${topPct}%`,
          backgroundColor: topColor,
          transition: 'height 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      />

      {/* Bottom Section */}
      <div
        className="eval-bar-bottom"
        style={{
          height: `${bottomPct}%`,
          backgroundColor: bottomColor,
          transition: 'height 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      />

      {/* Score indicator badge — sitzt immer auf der Flaeche der fuehrenden
          Seite, daher muss der Text kontraer zu DIESER Flaeche sein. Die
         Spiegelung dreht nur die Position (oben/unten), nicht die Farbe:
          fuehrt Weiss -> Badge auf weisser Flaeche -> dunkler Text. */}
      <div
        className={`eval-badge ${isWhiteWinning !== isFlipped ? 'bottom' : 'top'}`}
        style={{
          color: isWhiteWinning ? '#161512' : '#ffffff',
        }}
      >
        {evalText}
      </div>
    </div>
  );
};
