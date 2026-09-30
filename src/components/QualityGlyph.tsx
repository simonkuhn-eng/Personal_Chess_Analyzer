import React from 'react';
import { BookOpen } from 'lucide-react';
import { MoveQuality } from '../types/chess';

const SYMBOLS: Record<MoveQuality, string> = {
  brilliant: '!!',
  great: '!',
  best: '★',
  excellent: '✓',
  good: '✓',
  book: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  miss: '✕',
};

/** A fixed-size glyph box avoids font and emoji baseline offsets in round badges. */
export const QualityGlyph: React.FC<{ quality: MoveQuality }> = ({ quality }) => (
  <span className={`quality-glyph quality-glyph-${quality}`} aria-hidden="true">
    {quality === 'book' ? <BookOpen /> : SYMBOLS[quality] ?? SYMBOLS.best}
  </span>
);
