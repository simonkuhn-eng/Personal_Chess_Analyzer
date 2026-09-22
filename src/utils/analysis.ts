import { MoveQuality, EngineEvalResult } from '../types/chess';

// Standard Chess.com / Lichess winning chance function from Centipawns
export function calculateWinChance(scoreCp: number, mate?: number): number {
  if (mate !== undefined && mate !== 0) {
    // If mate for White (positive), win chance is near 100%
    if (mate > 0) {
      return Math.max(99.9, 100 - mate * 0.1);
    } else {
      return Math.min(0.1, 0 + Math.abs(mate) * 0.1);
    }
  }

  // Cap extreme centipawn evaluations
  const cappedCp = Math.max(-2000, Math.min(2000, scoreCp));
  // Standard sigmoidal formula: win % = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
  const winChance = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cappedCp)) - 1);
  return Math.max(0, Math.min(100, winChance));
}

// Convert win chance to the player's perspective
export function getPlayerWinChance(evalResult: EngineEvalResult, color: 'w' | 'b'): number {
  const whiteWinChance = calculateWinChance(evalResult.scoreCp, evalResult.mate);
  return color === 'w' ? whiteWinChance : 100 - whiteWinChance;
}

// CAPS accuracy approximation for a single move based on Win Chance drop
export function calculateMoveAccuracy(winChanceDrop: number): number {
  if (winChanceDrop <= 0) return 100;
  // Apply a moderate strictness factor because local depth 12-18 analysis is
  // less stable than the deeper, platform-specific Chess.com analysis.
  const effectiveDrop = winChanceDrop * 1.35;
  const acc = 103.1668 * Math.exp(-0.04354 * effectiveDrop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

export interface ClassifyMoveParams {
  color: 'w' | 'b';
  evalBefore: EngineEvalResult;
  evalAfter: EngineEvalResult;
  isPlayedMoveBest: boolean;
  isSacrifice?: boolean;
  isOnlyGoodMove?: boolean;
  missedMateOrWin?: boolean;
  plyNumber: number;
  /** Zug führt zu einer bekannten ECO-Buchstellung (Transpositionen inklusive). */
  isBookMove?: boolean;
  /** Optionaler ECO-Name der Buchstellung, für den Kommentar. */
  bookName?: string | null;
}

export function classifyMove(params: ClassifyMoveParams): { quality: MoveQuality; comment: string; winChanceDrop: number } {
  const { color, evalBefore, evalAfter, isPlayedMoveBest, isSacrifice, isOnlyGoodMove, missedMateOrWin, plyNumber } = params;

  // Buchzug: Solange die Partie noch in einer bekannten ECO-Linie ist,
  // wird ALS Buchzug markiert — die normale Klassifikation (Best, Ungenauigkeit
  // etc.) greift erst, sobald die Buchlinie verlassen wurde. Das steuert der
  // Caller über isBookMove (Out-of-Book-Latch in analyzeGame).
  if (params.isBookMove) {
    return {
      quality: 'book',
      comment: params.bookName ? `Buchzug (${params.bookName})` : 'Buchzug aus der Eröffnungstheorie',
      winChanceDrop: 0,
    };
  }

  // Book moves (first 3-5 standard moves if evaluation is near equal)
  if (plyNumber <= 8 && Math.abs(evalAfter.scoreCp) <= 30 && isPlayedMoveBest) {
    return { quality: 'book', comment: 'Buchzug aus der Eröffnungstheorie', winChanceDrop: 0 };
  }

  const pWinBefore = getPlayerWinChance(evalBefore, color);
  const pWinAfter = getPlayerWinChance(evalAfter, color);
  const winChanceDrop = Math.max(0, pWinBefore - pWinAfter);

  // Brilliant move detection: sacrifice of material where position remains winning/sound
  if (isSacrifice && pWinAfter >= 60 && winChanceDrop <= 2) {
    return { quality: 'brilliant', comment: 'Brillant! Ein herausragendes Opfer für positionellen oder taktischen Vorteil.', winChanceDrop };
  }

  // Great move detection: found the only move that maintains advantage
  if (isPlayedMoveBest && isOnlyGoodMove && pWinAfter >= 50) {
    return { quality: 'great', comment: 'Großartiger Zug! Der einzige Zug, der die Stellung im Gleichgewicht hält oder gewinnt.', winChanceDrop };
  }

  // Best move
  if (isPlayedMoveBest || winChanceDrop < 1.0) {
    return { quality: 'best', comment: 'Bester Zug laut Engine.', winChanceDrop };
  }

  // Miss: opponent just made a blunder, but player failed to punish it
  if (missedMateOrWin && winChanceDrop > 15) {
    return { quality: 'miss', comment: 'Verpasste Chance! Eine taktische Gelegenheit wurde übersehen.', winChanceDrop };
  }

  // Standard thresholds based on win probability loss
  if (winChanceDrop < 3.0) {
    return { quality: 'excellent', comment: 'Exzellenter Zug, fast optimal.', winChanceDrop };
  }
  if (winChanceDrop < 7.0) {
    return { quality: 'good', comment: 'Guter, solider Zug.', winChanceDrop };
  }
  if (winChanceDrop < 15.0) {
    return { quality: 'inaccuracy', comment: 'Ungenauigkeit. Es gab eine präzisere Fortsetzung.', winChanceDrop };
  }
  if (winChanceDrop < 25.0) {
    return { quality: 'mistake', comment: 'Fehler. Verschlechtert die eigene Position spürbar.', winChanceDrop };
  }

  // Severe loss: Blunder
  return { quality: 'blunder', comment: 'Schwerer Patzer! Dreht die Partie oder gibt entscheidendes Material ab.', winChanceDrop };
}

// Format centipawns or mate into human readable string (+1.4, -0.8, M3, -M2)
export function formatEval(scoreCp: number, mate?: number): string {
  if (mate !== undefined && mate !== 0) {
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  const evalScore = scoreCp / 100;
  return evalScore >= 0 ? `+${evalScore.toFixed(1)}` : evalScore.toFixed(1);
}
