import { contextBridge, ipcRenderer } from 'electron';
import { GameAnalysis, AppSettings } from '../src/types/chess';

export const electronAPI = {
  engine: {
    getStatus: () => ipcRenderer.invoke('engine:get-status'),
    openEngineFolder: () => ipcRenderer.invoke('engine:open-engine-folder'),
    setPath: (customPath: string) => ipcRenderer.invoke('engine:set-path', customPath),
    evaluateFen: (fen: string, depth?: number, historyUci?: string[], currentFen?: string) => ipcRenderer.invoke('engine:evaluate-fen', fen, depth, historyUci, currentFen),
    evaluateFenMultiPv: (fen: string, depth?: number, multiPv?: number, historyUci?: string[], currentFen?: string) => ipcRenderer.invoke('engine:evaluate-fen-multipv', fen, depth, multiPv, historyUci, currentFen),
    selectStockfishFile: () => ipcRenderer.invoke('engine:select-file'),
  },
  db: {
    saveGame: (game: GameAnalysis) => ipcRenderer.invoke('db:save-game', game),
    getGames: (playerName?: string) => ipcRenderer.invoke('db:get-games', playerName),
    getGame: (id: string) => ipcRenderer.invoke('db:get-game', id),
    deleteGame: (id: string) => ipcRenderer.invoke('db:delete-game', id),
    getPlayerStats: (playerName: string) => ipcRenderer.invoke('db:get-player-stats', playerName),
    getStableGameIds: () => ipcRenderer.invoke('db:get-stable-game-ids'),
    getReviewIdMap: () => ipcRenderer.invoke('db:get-review-id-map'),
  },
  chesscom: {
    fetchGames: (username: string, year: number, month: number) =>
      ipcRenderer.invoke('chesscom:fetch-games', username, year, month),
    fetchUserProfile: (username: string) => ipcRenderer.invoke('chesscom:fetch-profile', username),
    // T16: persistierte Pipeline
    listJobs: () => ipcRenderer.invoke('chesscom:jobs:list'),
    createJob: (username: string, daysWindow: number) => ipcRenderer.invoke('chesscom:jobs:create', username, daysWindow),
    claimNextJob: () => ipcRenderer.invoke('chesscom:jobs:claim'),
    markJob: (id: string, patch: { savedDelta?: number; failedDelta?: number; cursorSet?: number; status?: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled'; lastError?: string }) =>
      ipcRenderer.invoke('chesscom:jobs:mark', id, patch),
    cancelJob: (id: string) => ipcRenderer.invoke('chesscom:jobs:cancel', id),
  },
  lichess: {
    // Phase 6: persistierte Lichess-Pipeline (Spiegel, eigene lichess_jobs.json)
    listJobs: () => ipcRenderer.invoke('lichess:jobs:list'),
    createJob: (username: string, daysWindow: number) => ipcRenderer.invoke('lichess:jobs:create', username, daysWindow),
    claimNextJob: () => ipcRenderer.invoke('lichess:jobs:claim'),
    markJob: (id: string, patch: { savedDelta?: number; failedDelta?: number; cursorSet?: number; status?: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled'; lastError?: string }) =>
      ipcRenderer.invoke('lichess:jobs:mark', id, patch),
    cancelJob: (id: string) => ipcRenderer.invoke('lichess:jobs:cancel', id),
  },
  data: {
    getPath: () => ipcRenderer.invoke('app:get-data-path'),
    openFolder: () => ipcRenderer.invoke('app:open-data-folder'),
    createBackup: () => ipcRenderer.invoke('app:create-backup'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (settings: Partial<AppSettings>) => ipcRenderer.invoke('settings:save', settings),
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
