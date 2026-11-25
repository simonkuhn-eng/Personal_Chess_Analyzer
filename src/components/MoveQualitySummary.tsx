import React, { useRef } from 'react';
import { X } from 'lucide-react';
import type { MoveAnalysis } from '../types/chess';
import { QUALITY_ORDER, qualityAppearance, reviewQualityCounts } from '../utils/moveQuality';
import { QualityBadge } from './QualityBadge';

export const MoveQualitySummary: React.FC<{ moves: MoveAnalysis[] }> = ({ moves }) => {
  const counts = reviewQualityCounts(moves);
  const dialog = useRef<HTMLDialogElement>(null);
  return <div className="move-quality-summary">
    <button type="button" className="move-quality-summary-toggle" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>Zugbewertungen <span>Weiß · Schwarz</span></button>
    <dialog ref={dialog} className="move-quality-summary-dialog" aria-label="Zugbewertungen" onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="move-quality-summary-heading"><strong>Zugbewertungen</strong><button className="btn-icon" type="button" aria-label="Übersicht schließen" onClick={() => dialog.current?.close()}><X size={18} /></button></div>
    <div className="move-quality-summary-scroll"><table title="Verpasste Chancen zählen ausschließlich unter Miss, nicht zusätzlich als Fehler oder Patzer. Fehlerhafte Buchzüge zählen unter ihrer Fehlerbewertung. Jeder Zug wird einmal gezählt.">
      <thead><tr><th scope="col">Zugtyp</th><th scope="col">Weiß</th><th scope="col" aria-label="Symbol" /><th scope="col">Schwarz</th></tr></thead>
      <tbody>{QUALITY_ORDER.filter(quality => quality !== 'great' || counts.white.great + counts.black.great > 0).map(quality => {
        const appearance = qualityAppearance(quality);
        return <tr key={quality} data-quality-row={quality}><th scope="row">{appearance.label}</th><td style={{ color: appearance.color }}>{counts.white[quality]}</td><td><QualityBadge quality={quality} /></td><td style={{ color: appearance.color }}>{counts.black[quality]}</td></tr>;
      })}</tbody>
    </table></div>
    </dialog>
  </div>;
};
