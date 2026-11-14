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
  /** Nachweis der lokalen, konservativen Figurenopfer-Erkennung. */
  brilliantEvidence?: BrilliantEvidence;
  missedOpportunity?: MissedOpportunity;
}

export interface MissedOpportunity {
  version: number;
  kind: 'mate' | 'material';
  bestMoveUci: string;
  bestSan: string;
  bestLine: string[];
  materialGain?: number;
  description: string;
  depth: number;
}

export interface BrilliantEvidence {
  version: number;
  piece: string;
  square: string;
  materialInvestment: number;
  acceptingMoveUci: string;
  acceptedEval: EngineEvalResult;
  playedScoreCp: number;
  playedMate?: number;
  alternativeUci: string;
  alternativeScoreCp: number;
  alternativeMate?: number;
  depth: number;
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
  /** T13: API-Zeitklasse (chess.com time_class) — Vorrang vor Ableitung aus TimeControl. */
  timeClass?: string;
}

export interface GameAnalysis extends GameMetadata {
  pgn: string;
  /** Version der Bewertungs-/POV-Pipeline; ältere Daten können repariert werden. */
  analysisVersion?: number;
  accuracyWhite: number;
  accuracyBlack: number;
  summaryWhite: QualitySummary;
  summaryBlack: QualitySummary;
  moves: MoveAnalysis[];
  /** T03: true, wenn mindestens ein Zug nur Teildaten (Timeout/Crash) hat. */
  analysisPartial?: boolean;
  /** R07: frühere IDs (Legacy-UUID oder alter Stand), die zu diesem Eintrag migriert wurden — Basis der Lernschlüssel-Migration. */
  previousIds?: string[];
  brilliantScan?: { version: number; depth: number; complete: boolean };
  missedOpportunityVersion?: number;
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
    /** T13: Königszugfehler ohne belegbaren Figurenverlust (z. B. mattgefährdende Königsflucht). */
    k: number;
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
    /** T13: UTC-Zeitstempel der Partie (end_time/Import) — sortiert gleiche Tage deterministisch. */
    createdAt?: string;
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
    /** T18: Diagnose → Beleg: Partie + Position vor dem Fehler. */
    gameId?: string;
    ply?: number;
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
      /** T14: true = Motiv nur geometrisch erkannt (UI hängt "(heuristisch)" an). */
      heuristic?: boolean;
      winChanceDrop: number;
      date?: string;
      openingName?: string;
      /** T18: Diagnose → Beleg: Partie + Position vor dem Fehler. */
      gameId?: string;
      ply?: number;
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
    /** T13: Fehler je Partie — relative Belastung statt absoluter Zahl. */
    blundersPerGame: number;
    /** T13: Fehler in der Eröffnungsphase (max. Zug 10, nicht Endspiel) getrennt. */
    openingPhaseBlunders: number;
    avgAccuracy: number;
  }[];
}

export interface ArchiveItem extends GameMetadata {
  accuracyWhite: number;
  accuracyBlack: number;
  mistakeCount: number;
  blunderCount: number;
  brilliantCount?: number;
  brilliantMoves?: Array<Pick<MoveAnalysis, 'ply' | 'moveNumber' | 'san' | 'color'>>;
  brilliantScan?: GameAnalysis['brilliantScan'];
}

/** Wiederholungsabstände (Phase 6): Preset oder explizite Intervallliste in Tagen. */
export interface ReviewScheduleConfig {
  mode: 'preset' | 'custom';
  preset: 'frequent' | 'normal' | 'relaxed';
  /** Nur mode 'custom': monoton steigende Intervalle (Tage), 1–8 Stufen. */
  intervalsDays?: number[];
}

export interface AppSettings {
  playerName: string;
  /** Synchronisierung — getrennte Konten (leer = nicht konfiguriert). */
  chessComUsername: string;
  lichessUsername: string;
  /** Discovery-Job beim App-Start; Standard aus (Brief-Punkt 4). */
  autoSyncOnStartup: boolean;
  /** Auto-Sync legt analysierende Jobs an; aus → nur manueller Sync. */
  autoAnalyzeNewGames: boolean;
  stockfishPath: string;
  engineDepth: number;
  /** UCI setoption — sicher geklemmt (1–4 Threads, 16–512 MB). */
  engineThreads: number;
  engineHashMb: number;
  soundEnabled: boolean;
  /** Review overlays. Old settings files receive defaults via normalizeAppSettings. */
  showBestMoveArrows: boolean;
  showThreatArrows: boolean;
  /** Wiederholungsabstände für alle Trainingsformate. */
  trainingSchedule: ReviewScheduleConfig;
  /** Version des Settings-Schemas; Normalisierung füllt fehlende/ungültige Felder. */
  settingsVersion: number;
  theme: 'chesscom-green' | 'chesscom-dark' | 'glass';
}

/** Zentrale Defaults — electron/main.ts und Renderer nutzen dieselbe Quelle. */
export const APP_SETTINGS_DEFAULTS: AppSettings = {
  playerName: 'PlayerA',
  chessComUsername: '',
  lichessUsername: '',
  autoSyncOnStartup: false,
  autoAnalyzeNewGames: true,
  stockfishPath: 'engine/stockfish.exe',
  engineDepth: 14,
  engineThreads: 1,
  engineHashMb: 64,
  soundEnabled: true,
  showBestMoveArrows: true,
  showThreatArrows: true,
  trainingSchedule: { mode: 'preset', preset: 'normal' },
  settingsVersion: 1,
  theme: 'chesscom-green',
};

const TRAINING_PRESETS = ['frequent', 'normal', 'relaxed'] as const;

/** Ungültige/grenzfällige Werte normalisieren (Brief-Punkt 7). */
export function normalizeTrainingSchedule(raw: unknown): ReviewScheduleConfig {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const preset = TRAINING_PRESETS.includes(p.preset as ReviewScheduleConfig['preset'])
    ? (p.preset as ReviewScheduleConfig['preset'])
    : 'normal';
  if (p.mode !== 'custom' || !Array.isArray(p.intervalsDays)) {
    return { mode: 'preset', preset };
  }
  const minDays = 10 * 60 / (24 * 60 * 60); // kürzeste Stufe = 10 Minuten
  const days = p.intervalsDays
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= minDays && v <= 365)
    .map((v) => Math.round(v * 1000) / 1000);
  const increasing: number[] = [];
  for (const d of days) {
    const last = increasing[increasing.length - 1];
    if (!increasing.length || d > last) increasing.push(d);
  }
  if (increasing.length === 0) return { mode: 'preset', preset };
  return { mode: 'custom', preset, intervalsDays: increasing.slice(0, 8) };
}

/** Alte settings.json lädt unverändert; fehlende Felder erhalten Defaults. */
export function normalizeAppSettings(parsed: unknown, stockfishPathFallback?: string): AppSettings {
  const p = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : NaN;
    return Number.isNaN(n) ? fallback : Math.max(lo, Math.min(hi, n));
  };
  return {
    playerName: str(p.playerName) || APP_SETTINGS_DEFAULTS.playerName,
    chessComUsername: str(p.chessComUsername),
    lichessUsername: str(p.lichessUsername),
    autoSyncOnStartup: bool(p.autoSyncOnStartup, APP_SETTINGS_DEFAULTS.autoSyncOnStartup),
    autoAnalyzeNewGames: bool(p.autoAnalyzeNewGames, APP_SETTINGS_DEFAULTS.autoAnalyzeNewGames),
    stockfishPath:
      (typeof p.stockfishPath === 'string' && p.stockfishPath.trim()) ||
      stockfishPathFallback ||
      APP_SETTINGS_DEFAULTS.stockfishPath,
    engineDepth: clampInt(p.engineDepth, 1, 30, APP_SETTINGS_DEFAULTS.engineDepth),
    engineThreads: clampInt(p.engineThreads, 1, 4, APP_SETTINGS_DEFAULTS.engineThreads),
    engineHashMb: clampInt(p.engineHashMb, 16, 512, APP_SETTINGS_DEFAULTS.engineHashMb),
    soundEnabled: bool(p.soundEnabled, APP_SETTINGS_DEFAULTS.soundEnabled),
    showBestMoveArrows: bool(p.showBestMoveArrows, true),
    showThreatArrows: bool(p.showThreatArrows, true),
    trainingSchedule: normalizeTrainingSchedule(p.trainingSchedule),
    settingsVersion: 1,
    theme:
      p.theme === 'chesscom-dark' || p.theme === 'glass' ? p.theme : APP_SETTINGS_DEFAULTS.theme,
  };
}
