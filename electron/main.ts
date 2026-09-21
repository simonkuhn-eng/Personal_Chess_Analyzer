import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { StockfishEngine } from './stockfish';
import { ChessDatabase } from './db';
import { fetchMonthlyGames } from './chesscom';
import { AppSettings, GameAnalysis } from '../src/types/chess';

let mainWindow: BrowserWindow | null = null;
const engine = new StockfishEngine();
const db = new ChessDatabase();

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings(): AppSettings {
  const defaultSettings: AppSettings = {
    playerName: 'PlayerA',
    stockfishPath: engine.getPath(),
    engineDepth: 14,
    soundEnabled: true,
    theme: 'chesscom-green',
  };

  try {
    const sPath = getSettingsPath();
    if (fs.existsSync(sPath)) {
      const parsed = JSON.parse(fs.readFileSync(sPath, 'utf-8'));
      return { ...defaultSettings, ...parsed };
    }
  } catch (e) {
    console.error('Failed to load settings:', e);
  }
  return defaultSettings;
}

function saveSettings(settings: Partial<AppSettings>): AppSettings {
  const current = loadSettings();
  const updated = { ...current, ...settings };
  try {
    fs.writeFileSync(getSettingsPath(), JSON.stringify(updated, null, 2), 'utf-8');
  } catch (e) {
    console.error('Failed to save settings:', e);
  }
  return updated;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#161512',
    title: 'Personal Chess Analyzer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Remove menu bar for clean desktop app aesthetic
  mainWindow.setMenuBarVisibility(false);

  const isDev = process.env.NODE_ENV === 'development';
  const distIndex = path.join(app.getAppPath(), 'dist', 'index.html');

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    engine.dispose();
  });
}

app.whenReady().then(() => {
  // Apply saved stockfish path if configured
  const settings = loadSettings();
  if (settings.stockfishPath) {
    engine.setPath(settings.stockfishPath);
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  engine.dispose();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Engine Handlers
ipcMain.handle('engine:get-status', async () => {
  const installed = engine.isInstalled();
  const initResult = await engine.init();
  return {
    installed,
    path: engine.getPath(),
    engineName: initResult.name,
    isReady: initResult.success,
  };
});

ipcMain.handle('engine:open-engine-folder', async () => {
  const engineFolder = path.dirname(engine.getPath());
  if (!fs.existsSync(engineFolder)) {
    fs.mkdirSync(engineFolder, { recursive: true });
  }
  await shell.openPath(engineFolder);
  return true;
});

ipcMain.handle('engine:select-file', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Stockfish Executable (stockfish.exe) auswählen',
    filters: [{ name: 'Executables', extensions: ['exe'] }],
    properties: ['openFile'],
  });
  if (!result.canceled && result.filePaths.length > 0) {
    const chosen = result.filePaths[0];
    engine.setPath(chosen);
    saveSettings({ stockfishPath: chosen });
    return chosen;
  }
  return null;
});

ipcMain.handle('engine:set-path', async (_, customPath: string) => {
  const success = engine.setPath(customPath);
  if (success) {
    saveSettings({ stockfishPath: customPath });
  }
  return success;
});

ipcMain.handle('engine:evaluate-fen', async (_, fen: string, depth?: number) => {
  return await engine.evaluateFen(fen, depth || 14);
});

ipcMain.handle('engine:evaluate-fen-multipv', async (_, fen: string, depth?: number, multiPv?: number) => {
  return await engine.evaluateFenMultiPv(fen, depth || 14, multiPv || 3);
});

// IPC Database Handlers
ipcMain.handle('db:save-game', async (_, game: GameAnalysis) => {
  return db.saveGame(game);
});

ipcMain.handle('db:get-games', async () => {
  return db.getGames();
});

ipcMain.handle('db:get-game', async (_, id: string) => {
  return db.getGame(id);
});

ipcMain.handle('db:delete-game', async (_, id: string) => {
  return db.deleteGame(id);
});

ipcMain.handle('db:get-player-stats', async (_, playerName: string) => {
  return db.getPlayerStats(playerName);
});

ipcMain.handle('db:get-fingerprints', async () => {
  return db.getFingerprints();
});

// IPC Chess.com Handlers
ipcMain.handle('chesscom:fetch-games', async (_, username: string, year: number, month: number) => {
  return fetchMonthlyGames(username, year, month);
});

// IPC Settings Handlers
ipcMain.handle('settings:get', async () => {
  return loadSettings();
});

ipcMain.handle('settings:save', async (_, newSettings: Partial<AppSettings>) => {
  return saveSettings(newSettings);
});
