import type { GameAnalysis, MissedIdea, MoveQuality, MoveAnalysis } from '../types/chess';
import { classifyMissedIdea } from './moveInsights';
import { annotateMissedOpportunities } from './missedOpportunities';

export const TRAINING_QUALITY_OPTIONS = [
  { quality: 'blunder', label: 'Patzer', singular: 'Patzer' },
  { quality: 'mistake', label: 'Gröbere Fehler', singular: 'Gröberer Fehler' },
  { quality: 'inaccuracy', label: 'Leichte Fehler', singular: 'Ungenauigkeit' },
  { quality: 'miss', label: 'Verpasste Chancen', singular: 'Verpasste Chance' },
] as const;

export type TrainingQuality = typeof TRAINING_QUALITY_OPTIONS[number]['quality'];
const DEFAULT_QUALITIES: TrainingQuality[] = ['blunder', 'mistake', 'miss'];

export interface TrainingCard {
  key: string;
  game: GameAnalysis;
  move: MoveAnalysis;
}

function isTrainingQuality(quality: unknown): quality is TrainingQuality {
  return TRAINING_QUALITY_OPTIONS.some(option => option.quality === quality);
}

export function matchesTrainingQuality(move: MoveAnalysis, quality: TrainingQuality): boolean {
  return quality === 'miss' ? move.quality === 'miss' || !!move.missedOpportunity : move.quality === quality;
}

function storageKey(player: string): string {
  return `personal-chess-analyzer-training-qualities-v1:${player.trim().toLowerCase()}`;
}

export function loadTrainingQualities(player: string): TrainingQuality[] {
  try {
    const raw = localStorage.getItem(storageKey(player));
    if (raw === null) return [...DEFAULT_QUALITIES];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_QUALITIES];
    const valid = [...new Set(parsed.filter(isTrainingQuality))];
    return parsed.length > 0 && valid.length === 0 ? [...DEFAULT_QUALITIES] : valid;
  } catch {
    return [...DEFAULT_QUALITIES];
  }
}

export function saveTrainingQualities(player: string, qualities: TrainingQuality[]): void {
  try {
    localStorage.setItem(storageKey(player), JSON.stringify(qualities));
  } catch {
    // Die Auswahl bleibt bei nicht verfügbarem Speicher für die aktuelle Ansicht aktiv.
  }
}

/** Alle lösbaren eigenen Fehler; Schwere-Auswahl und Wiederholungsplan folgen separat. */
export function buildTrainingCards(
  games: GameAnalysis[],
  targetPlayer: string,
  filters: { motif?: MissedIdea | null; opening?: string | null } = {},
): TrainingCard[] {
  const target = targetPlayer.trim().toLowerCase();
  return games.flatMap((game): TrainingCard[] => {
    game = annotateMissedOpportunities(game);
    const isWhite = game.white.trim().toLowerCase() === target;
    const isBlack = game.black.trim().toLowerCase() === target;
    const playerColor = isWhite && !isBlack ? 'w' : isBlack && !isWhite ? 'b' : null;
    if (!playerColor || (filters.opening && (game.openingName || game.eco) !== filters.opening)) return [];
    return game.moves
      .filter(move => move.color === playerColor && (isTrainingQuality(move.quality) || !!move.missedOpportunity))
      .filter(move => (move.evalBefore.bestMoveUci || '').length >= 4)
      .filter(move => {
        if (!filters.motif) return true;
        const idea = classifyMissedIdea(move.fenBefore, move.evalBefore.bestMoveUci, move.captured, move.evalBefore.pv);
        return idea?.idea === filters.motif;
      })
      .map(move => ({ key: `${game.id}:${move.ply}`, game, move }));
  });
}

export function filterTrainingCards(cards: TrainingCard[], qualities: readonly TrainingQuality[]): TrainingCard[] {
  return cards.filter(card => qualities.some(quality => matchesTrainingQuality(card.move, quality)));
}
