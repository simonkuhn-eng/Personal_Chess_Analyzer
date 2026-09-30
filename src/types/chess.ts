export type MoveQuality = 
  | 'brilliant' 
  | 'great' 
  | 'best' 
  | 'excellent' 
  | 'good' 
  | 'book' 
  | 'inaccuracy' 
  | 'mistake' 
  | 'blunder' 
  | 'miss';

export interface QualitySummary {
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  miss: number;
}

export type MissedIdea = 'mate' | 'capture' | 'fork' | 'check' | 'quiet';

export interface EngineEvalResult {
  scoreCp: number;      // Always from White's perspective (+ = White advantage)
  mate?: number;        // Mate in X (+ = White wins, - = Black wins)
  bestMoveUci: string;
  bestMoveSan?: string;
  pv: string[];
  depth: number;
  /** Tatsächlich erreichte Suchtiefe (kann bei Timeouts unter `depth` liegen). */
  actualDepth?: number;
  /** Score-Güte: 'lower'/'upper' bei vorzeitig abgebrochenen Suchen. */
  bound?: 'exact' | 'lower' | 'upper';
  /**
   * Herkunft des Ergebnisses (T03): 'complete' = bestmove erhalten,
   * 'partial' = abgebrochen mit Teildaten, 'unavailable' = keine Engine.
   * Fehlt das Feld (alte Datensätze), gilt 'complete'.
   */
  status?: 'complete' | 'partial' | 'unavailable';
}

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: string;
  captured?: string;
  isCheck: boolean;
  isCheckmate: boolean;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineEvalResult;
  evalAfter: EngineEvalResult;
  winChanceBefore: number;  // 0 - 100% from player's perspective
  winChanceAfter: number;   // 0 - 100% from player's perspective
  winChanceDrop: number;    // drop in win% caused by this move
  quality: MoveQuality;
  comment?: string;
  /** Eröffnungstheorie-Name dieser Stellung (getrennt von quality, T04). */
  openingAnnotation?: string;
}

export interface GameMetadata {
  id: string;
  createdAt: string;
  event?: string;
  site?: string;
  date?: string;
  white: string;
  black: string;
  result: string;
  whiteElo?: string;
  blackElo?: string;
  eco?: string;
  openingName?: string;
  timeControl?: string;
}

export interface GameAnalysis extends GameMetadata {
  pgn: string;
  accuracyWhite: number;
  accuracyBlack: number;
  summaryWhite: QualitySummary;
  summaryBlack: QualitySummary;
  moves: MoveAnalysis[];
  /** T03: true, wenn mindestens ein Zug nur Teildaten (Timeout/Crash) hat. */
  analysisPartial?: boolean;
}

export interface PlayerStats {
  playerName: string;
  totalGames: number;
  winCount: number;
  lossCount: number;
  drawCount: number;
  avgAccuracy: number;
  colorPerformance: {
    white: { games: number; wins: number; losses: number; draws: number; avgAccuracy: number; winRate: number };
    black: { games: number; wins: number; losses: number; draws: number; avgAccuracy: number; winRate: number };
  };
  phaseDistribution: {
    openingBlunders: number;
    middlegameBlunders: number;
    endgameBlunders: number;
  };
  blunderedPieces: {
    p: number;
    n: number;
    b: number;
    r: number;
    q: number;
  };
  openingsStats: {
    name: string;
    eco: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    avgAccuracy: number;
    blunders: number;
    whiteGames: number;
    whiteWins: number;
    blackGames: number;
    blackWins: number;
  }[];
  accuracyHistory: {
    date?: string;
    accuracy: number;
    result: string;
    win: boolean;
    draw: boolean;
  }[];
  timeControlStats: {
    label: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    avgAccuracy: number;
    winRate: number;
  }[];
  avgErrorSeverity: number;
  worstError: {
    san: string;
    moveNumber: number;
    winChanceDrop: number;
    date?: string;
    openingName?: string;
    color: 'w' | 'b';
  } | null;
  coachingInsights: string[];
  /** „Was hätte der Bestzug gebracht?" - Klassifikation aller Fehlerzüge */
  overlookedIdeas: {
    total: number;
    counts: Record<MissedIdea, number>;
    examples: {
      san: string;
      bestSan: string;
      moveNumber: number;
      idea: MissedIdea;
      winChanceDrop: number;
      date?: string;
      openingName?: string;
    }[];
  };
  /** Mattmuster aus verloren gegangenen Partien */
  matePatterns: {
    backRank: number;
    smothered: number;
    net: number;
    total: number;
  };
  /** Varianten (tiefster Buch-Name), gruppiert nach Fehlerbelastung */
  variationStats: {
    variation: string;
    games: number;
    blunders: number;
    avgAccuracy: number;
  }[];
}

export interface ArchiveItem extends GameMetadata {
  accuracyWhite: number;
  accuracyBlack: number;
  mistakeCount: number;
  blunderCount: number;
}

export interface AppSettings {
  playerName: string;
  stockfishPath: string;
  engineDepth: number;
  soundEnabled: boolean;
  theme: 'chesscom-green' | 'chesscom-dark' | 'glass';
}
