import React from 'react';
import { MoveAnalysis } from '../types/chess';
import { formatEval } from '../utils/analysis';

interface EvalChartProps {
  moves: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const EvalChart: React.FC<EvalChartProps> = ({ moves, currentPly, onSelectPly }) => {
  if (!moves || moves.length === 0) {
    return null;
  }

  const width = 430;
  const height = 90;
  const padding = 6;
  const midY = height / 2;

  // Map each move's eval into a y-coordinate: clamp between -800 and +800 cp
  const getCoordinates = (index: number, scoreCp: number, mate?: number) => {
    const x = padding + (index / (moves.length - 1 || 1)) * (width - 2 * padding);
    let effectiveCp = scoreCp;
    if (mate !== undefined && mate !== 0) {
      effectiveCp = mate > 0 ? 800 : -800;
    }
    const clampedCp = Math.max(-800, Math.min(800, effectiveCp));
    // +800 is at top (padding), -800 is at bottom (height - padding)
    const y = midY - (clampedCp / 800) * (midY - padding);
    return { x, y };
  };

  // Build SVG path
  const points = moves.map((m, idx) => {
    const coords = getCoordinates(idx, m.evalAfter.scoreCp, m.evalAfter.mate);
    return `${coords.x},${coords.y}`;
  });

  const pathD = points.length > 0 ? `M ${points.join(' L ')}` : '';
  // Area path closing back to middle zero line
  const areaPathD =
    points.length > 0
      ? `M ${padding},${midY} L ${points.join(' L ')} L ${width - padding},${midY} Z`
      : '';

  // Current active move coordinate
  const activeCoord =
    currentPly > 0 && currentPly <= moves.length
      ? getCoordinates(currentPly - 1, moves[currentPly - 1].evalAfter.scoreCp, moves[currentPly - 1].evalAfter.mate)
      : null;

  return (
    <div className="eval-chart-wrapper" style={{ padding: '8px 12px', background: '#1c1b18', borderRadius: '8px', border: '1px solid #2b2922' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', fontSize: '0.72rem', color: '#a8a6a0', fontWeight: 600 }}>
        <span>Vorteilsverlauf</span>
        {activeCoord && (
          <span style={{ color: '#ffffff' }}>
            Zug {moves[currentPly - 1].moveNumber}
            {moves[currentPly - 1].color === 'w' ? '. ' : '... '}
            {moves[currentPly - 1].san} ({formatEval(moves[currentPly - 1].evalAfter.scoreCp, moves[currentPly - 1].evalAfter.mate)})
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: '104px', display: 'block', cursor: 'pointer', overflow: 'visible' }}
        onClick={(e) => {
          // T21: echte SVG-Transformation statt CSS-Pixel-Annahme — viewBox
          // (430×90) wird in der CSS-Box (height 104px, fluid width)
          // letterboxed; getScreenCTM mappt exakt zurück in viewBox-Einheiten.
          const ctm = e.currentTarget.getScreenCTM();
          if (!ctm) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
          const ratio = Math.max(0, Math.min(1, (p.x - padding) / (width - 2 * padding)));
          const targetIndex = Math.round(ratio * (moves.length - 1));
          onSelectPly(targetIndex + 1);
        }}
      >
        {/* Midline (Zero Advantage) */}
        <line x1={padding} y1={midY} x2={width - padding} y2={midY} stroke="#3a372f" strokeDasharray="3 3" strokeWidth="1" />

        {/* Shaded Area under curve */}
        <path d={areaPathD} fill="rgba(129, 182, 76, 0.18)" />

        {/* Advantage Curve */}
        <path d={pathD} fill="none" stroke="#81b64c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

        {/* Highlight key move dots (Blunder = Red, Mistake = Orange, Brilliant = Cyan) */}
        {moves.map((m, idx) => {
          if (m.quality === 'blunder' || m.quality === 'mistake' || m.quality === 'brilliant') {
            const coord = getCoordinates(idx, m.evalAfter.scoreCp, m.evalAfter.mate);
            const color =
              m.quality === 'blunder'
                ? '#ca3431'
                : m.quality === 'mistake'
                ? '#e66800'
                : '#1ba0a8';
            return (
              <circle
                key={idx}
                cx={coord.x}
                cy={coord.y}
                r={m.quality === 'blunder' ? 3.5 : 2.5}
                fill={color}
                stroke="#1c1b18"
                strokeWidth="1"
              />
            );
          }
          return null;
        })}

        {/* Active Move Indicator */}
        {activeCoord && (
          <g>
            <line x1={activeCoord.x} y1={padding} x2={activeCoord.x} y2={height - padding} stroke="#ffffff" strokeWidth="1.5" strokeDasharray="2 2" />
            <circle cx={activeCoord.x} cy={activeCoord.y} r="4.5" fill="#ffffff" stroke="#81b64c" strokeWidth="2" />
          </g>
        )}
      </svg>
    </div>
  );
};
