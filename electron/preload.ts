import { contextBridge, ipcRenderer } from 'electron';
import { GameAnalysis, AppSettings } from '../src/types/chess';

export const electronAPI = {
  engine: {
    getStatus: () => ipcRenderer.invoke('engine:get-status'),
    openEngineFolder: () => ipcRenderer.invoke('engine:open-engine-folder'),
    setPath: (customPath: string) => ipcRenderer.invoke('engine:set-path', customPath),
    evaluateFen: (fen: string, depth?: number) => ipcRenderer.invoke('engine:evaluate-fen', fen, depth),
    evaluateFenMultiPv: (fen: string, depth?: number, multiPv?: number) => ipcRenderer.invoke('engine:evaluate-fen-multipv', fen, depth, multiPv),
    selectStockfishFile: () => ipcRenderer.invoke('engine:select-file'),
  },
  db: {
    saveGame: (game: GameAnalysis) => ipcRenderer.invoke('db:save-game', game),
    getGames: () => ipcRenderer.invoke('db:get-games'),
    getGame: (id: string) => ipcRenderer.invoke('db:get-game', id),
    deleteGame: (id: string) => ipcRenderer.invoke('db:delete-game', id),
    getPlayerStats: (playerName: string) => ipcRenderer.invoke('db:get-player-stats', playerName),
    getFingerprints: () => ipcRenderer.invoke('db:get-fingerprints'),
  },
  chesscom: {
    fetchGames: (username: string, year: number, month: number) =>
      ipcRenderer.invoke('chesscom:fetch-games', username, year, month),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (settings: Partial<AppSettings>) => ipcRenderer.invoke('settings:save', settings),
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
