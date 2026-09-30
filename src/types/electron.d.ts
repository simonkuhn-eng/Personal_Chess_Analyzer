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
    evaluateFen: (fen: string, depth?: number, historyUci?: string[]) => Promise<EngineEvalResult>;
    evaluateFenMultiPv: (fen: string, depth?: number, multiPv?: number, historyUci?: string[]) => Promise<MultiPvResponse>;
    selectStockfishFile: () => Promise<string | null>;
  };
  db: {
    saveGame: (game: GameAnalysis) => Promise<GameAnalysis>;
    getGames: (playerName?: string) => Promise<ArchiveItem[]>;
    getGame: (id: string) => Promise<GameAnalysis | null>;
    deleteGame: (id: string) => Promise<boolean>;
    getPlayerStats: (playerName: string) => Promise<PlayerStats>;
    getFingerprints: () => Promise<string[]>;
  };
  chesscom: {
    fetchGames: (username: string, year: number, month: number) => Promise<ChessComGameSummary[]>;
  };
  settings: {
    get: () => Promise<AppSettings | null>;
    save: (settings: Partial<AppSettings>) => Promise<AppSettings>;
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
