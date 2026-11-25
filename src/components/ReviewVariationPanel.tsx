import { ChevronLeft, ChevronRight, Play, Pause, Undo2 } from 'lucide-react';
import type { ReviewVariation } from '../utils/reviewVariation';
import { variationPosition } from '../utils/reviewVariation';

interface Props {
  variation: ReviewVariation | null;
  anchorFen: string;
  onCursor: (cursor: number) => void;
  onReturn: () => void;
  playing: boolean;
  onTogglePlay: () => void;
}

export function ReviewVariationPanel({ variation, anchorFen, onCursor, onReturn, playing, onTogglePlay }: Props) {
  if (!variation) return null;
  const position = variationPosition(anchorFen, variation.line, variation.cursor);
  return <section className="review-variation-panel" aria-label="Variantenanalyse">
    <div className="variation-heading"><strong>{variation.label}</strong><button className="btn-secondary" onClick={onReturn}><Undo2 size={14} /> Zur Partie zurück</button></div>
    <div className="variation-moves"><button className={position.cursor === 0 ? 'active' : ''} onClick={() => onCursor(0)}>Ausgangsstellung</button>
      {position.steps.map((step, index) => <button key={index} className={position.cursor === index + 1 ? 'active' : ''} onClick={() => onCursor(index + 1)} aria-label={`Variante Halbzug ${index + 1}: ${step.san}`}>{step.number}{step.color === 'b' ? '…' : '.'} {step.san}</button>)}
    </div>
    <div className="variation-controls">
      <button className="btn-icon" aria-label="Variante zurück" disabled={position.cursor === 0} onClick={() => onCursor(position.cursor - 1)}><ChevronLeft size={18} /></button>
      <button className="btn-icon" aria-label={playing ? 'Variante pausieren' : 'Variante abspielen'} disabled={!position.steps.length} onClick={onTogglePlay}>{playing ? <Pause size={17} /> : <Play size={17} />}</button>
      <button className="btn-icon" aria-label="Variante weiter" disabled={position.cursor === position.steps.length} onClick={() => onCursor(position.cursor + 1)}><ChevronRight size={18} /></button>
      <small>{position.cursor}/{position.steps.length} Halbzüge · Pfeiltasten navigieren · eigene Abzweigung jederzeit möglich</small>
    </div>
  </section>;
}
