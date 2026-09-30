import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { StockfishEngine } from './stockfish';
import { ChessDatabase } from './db';
import { fetchMonthlyGames, fetchUserProfile } from './chesscom';
import { cancelJob, claimNextJob, createJob, markJob, readPipeline, resumeStaleJobs } from './chesscomPipeline';
import { writeJsonFileAtomic } from './jsonStore';
import { AppSettings, GameAnalysis } from '../src/types/chess';

// Single-Instance-Lock: mehrere App-Instanzen würden games_db.json gegenseitig
// beschädigen (T05).
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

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

/**
 * Settings-Persistenz: Fehler werden NICHT verschluckt, sondern an den Renderer
 * propagiert (T05) — sonst meldet die UI Erfolg, obwohl nichts gespeichert wurde.
 */
function saveSettings(settings: Partial<AppSettings>): AppSettings {
  const current = loadSettings();
  const updated = { ...current, ...settings };
  writeJsonFileAtomic(getSettingsPath(), updated);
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
  // T16: hängengebliebene Pipeline-Analysen beim Start fortsetzen (analyzing → queued)
  resumeStaleJobs();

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
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  // Letzte Chance: kein Engine-Prozess darf das App-Ende überleben (T01).
  engine.dispose();
});

// IPC Engine Handlers
ipcMain.handle('engine:get-status', async () => {
  // Rein beobachtend — KEIN init() mehr, das bei jedem Aufruf einen neuen
  // Engine-Prozess erzeugt (T01).
  return engine.getStatus();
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

// FEN/Depth/MultiPV an der IPC-Grenze validieren und klemmen (T02/T22).
ipcMain.handle('engine:evaluate-fen', async (_, fen: unknown, depth?: unknown, historyUci?: unknown) => {
  const d = typeof depth === 'number' && Number.isFinite(depth) ? Math.round(depth) : 14;
  const history = Array.isArray(historyUci) ? (historyUci as string[]) : undefined;
  return await engine.evaluateFen(fen as string, Math.min(30, Math.max(1, d)), history);
});

ipcMain.handle('engine:evaluate-fen-multipv', async (_, fen: unknown, depth?: unknown, multiPv?: unknown, historyUci?: unknown) => {
  const d = typeof depth === 'number' && Number.isFinite(depth) ? Math.round(depth) : 14;
  const pv = typeof multiPv === 'number' && Number.isFinite(multiPv) ? Math.round(multiPv) : 3;
  const history = Array.isArray(historyUci) ? (historyUci as string[]) : undefined;
  return await engine.evaluateFenMultiPv(fen as string, Math.min(30, Math.max(1, d)), Math.min(5, Math.max(1, pv)), history);
});

// IPC Database Handlers
ipcMain.handle('db:save-game', async (_, game: GameAnalysis) => {
  return db.saveGame(game);
});

// T13: Fehler-/Patzerzähler zählen nur die eigenen Züge des konfigurierten
// Spielers (ArchiveView zeigt "Eigene Patzer")
ipcMain.handle('db:get-games', async () => {
  return db.getGames(loadSettings().playerName);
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

// T17: Profil-Existenz-Check — 404 des Monatsarchivs ≠ "Nutzer existiert nicht"
ipcMain.handle('chesscom:fetch-profile', async (_, username: string) => {
  return fetchUserProfile(username);
});

// T16: persistierte Pipeline-Jobs — Discovery im Main-Prozess, Analyse im
// Renderer-Driver (analyzePgnGame nutzt die Renderer-Engine-IPC). Claim ist
// im Main atomar → keine Doppelanalyse paralleler Trigger.
ipcMain.handle('chesscom:jobs:list', () => readPipeline());
ipcMain.handle('chesscom:jobs:create', (_, username: string, daysWindow: number) => createJob(username, daysWindow));
ipcMain.handle('chesscom:jobs:claim', () => claimNextJob());
ipcMain.handle('chesscom:jobs:mark', (_, id: string, patch: Parameters<typeof markJob>[1]) => markJob(id, patch));
ipcMain.handle('chesscom:jobs:cancel', (_, id: string) => cancelJob(id));

// IPC Settings Handlers
ipcMain.handle('settings:get', async () => {
  return loadSettings();
});

ipcMain.handle('settings:save', async (_, newSettings: Partial<AppSettings>) => {
  // Rejected Promise erreicht den Renderer → UI kann echten Fehler zeigen (T05).
  return saveSettings(newSettings);
});
