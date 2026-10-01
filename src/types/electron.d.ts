import type { AppSettings, ArchiveItem, EngineEvalResult, GameAnalysis, PlayerStats } from './chess';

export interface TopMoveResult {
  uci: string;
  scoreCp: number;
  mate?: number;
  pv: string[];
}

export interface MultiPvResponse {
  moves: TopMoveResult[];
  bestMoveUci: string;
  scoreCp: number;
  mate?: number;
  pv: string[];
  depth: number;
  actualDepth?: number;
  bound?: 'exact' | 'lower' | 'upper';
  status?: 'complete' | 'partial' | 'unavailable';
}

export interface ChessComGameSummary {
  pgn: string;
  url?: string;
  timeClass?: string;
  timeControl?: string;
  endTime?: number;
  white: string;
  black: string;
  result: string;
  date?: string;
}

export interface ElectronAPI {
  engine: {
    getStatus: () => Promise<{ installed: boolean; path: string; engineName: string; ready: boolean }>;
    openEngineFolder: () => Promise<boolean>;
    setPath: (customPath: string) => Promise<boolean>;
    evaluateFen: (fen: string, depth?: number, historyUci?: string[], currentFen?: string) => Promise<EngineEvalResult>;
    evaluateFenMultiPv: (fen: string, depth?: number, multiPv?: number, historyUci?: string[], currentFen?: string) => Promise<MultiPvResponse>;
    selectStockfishFile: () => Promise<string | null>;
  };
  db: {
    saveGame: (game: GameAnalysis) => Promise<GameAnalysis>;
    getGames: (playerName?: string) => Promise<ArchiveItem[]>;
    getGame: (id: string) => Promise<GameAnalysis | null>;
    deleteGame: (id: string) => Promise<boolean>;
    getPlayerStats: (playerName: string) => Promise<PlayerStats>;
    getStableGameIds: () => Promise<string[]>;
    getReviewIdMap: () => Promise<Record<string, string>>;
  };
  chesscom: {
    fetchGames: (username: string, year: number, month: number) => Promise<ChessComGameSummary[]>;
    fetchUserProfile: (username: string) => Promise<{ exists: boolean; name?: string }>;
    // T16: persistierte Pipeline
    listJobs: () => Promise<PipelineDataInfo>;
    createJob: (username: string, daysWindow: number) => Promise<{ job: PipelineJobInfo; created: boolean }>;
    claimNextJob: () => Promise<PipelineJobInfo | null>;
    markJob: (id: string, patch: { savedDelta?: number; failedDelta?: number; cursorSet?: number; status?: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled'; lastError?: string }) => Promise<PipelineJobInfo | null>;
    cancelJob: (id: string) => Promise<PipelineJobInfo | null>;
  };
  lichess: {
    // Phase 6: persistierte Lichess-Pipeline (Spiegel, eigene lichess_jobs.json)
    listJobs: () => Promise<PipelineDataInfo>;
    createJob: (username: string, daysWindow: number) => Promise<{ job: PipelineJobInfo; created: boolean }>;
    claimNextJob: () => Promise<PipelineJobInfo | null>;
    markJob: (id: string, patch: { savedDelta?: number; failedDelta?: number; cursorSet?: number; status?: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled'; lastError?: string }) => Promise<PipelineJobInfo | null>;
    cancelJob: (id: string) => Promise<PipelineJobInfo | null>;
  };
  data: {
    getPath: () => Promise<string>;
    openFolder: () => Promise<void>;
    createBackup: () => Promise<{ path: string; files: number }>;
  };
  settings: {
    get: () => Promise<AppSettings | null>;
    save: (settings: Partial<AppSettings>) => Promise<AppSettings>;
  };
}

export interface PipelineJobInfo {
  id: string;
  username: string;
  status: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled';
  games: { sourceId: string; pgn: string }[];
  cursor: number;
  savedCount: number;
  failedCount: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PipelineDataInfo {
  version: 1;
  knownIds: string[];
  lastSync?: { username: string; at: number; savedCount: number; failedCount: number; newCount: number };
  jobs: PipelineJobInfo[];
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
