import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { StockfishEngine } from './stockfish';
import { ChessDatabase } from './db';
import { fetchMonthlyGames, fetchUserProfile } from './chesscom';
import { cancelJob, claimNextJob, createJob, markJob, readPipeline, resumeStaleJobs } from './chesscomPipeline';
import { cancelLichessJob, claimNextLichessJob, createLichessJob, markLichessJob, readLichessPipeline, resumeStaleLichessJobs } from './lichessPipeline';
import { writeJsonFileAtomic } from './jsonStore';
import { AppSettings, GameAnalysis, APP_SETTINGS_DEFAULTS, normalizeAppSettings } from '../src/types/chess';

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
  try {
    const sPath = getSettingsPath();
    if (fs.existsSync(sPath)) {
      // Phase 6: Normalisierung (Typ-Guards + Klampen) — alte settings.json lädt
      // unverändert, fehlende/ungültige Felder erhalten die zentralen Defaults.
      const parsed = JSON.parse(fs.readFileSync(sPath, 'utf-8'));
      return normalizeAppSettings(parsed, engine.getPath());
    }
  } catch (e) {
    console.error('Failed to load settings:', e);
  }
  return normalizeAppSettings(undefined, engine.getPath());
}

/**
 * Settings-Persistenz: Fehler werden NICHT verschluckt, sondern an den Renderer
 * propagiert (T05) — sonst meldet die UI Erfolg, obwohl nichts gespeichert wurde.
 */
function saveSettings(settings: Partial<AppSettings>): AppSettings {
  const current = loadSettings();
  const updated = normalizeAppSettings({ ...current, ...settings }, engine.getPath());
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

const RENDERER_CSP =
  // T22: Renderer nur eigene Ressourcen; React-style-Props brauchen
  // 'unsafe-inline' bei style-src; Dev (Vite-HMR) über ws/localhost; die
  // chess.com-API läuft im Main-Prozess — der Renderer braucht kein externes Netz.
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: http://localhost:* http://127.0.0.1:*";

app.on('web-contents-created', (_event, contents) => {
  contents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [RENDERER_CSP] },
    });
  });
  // T22: Navigation auf eigene Inhalte begrenzen; externe Links bewusst im
  // Standardbrowser öffnen statt im Electron-Fenster.
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost:') && !url.startsWith('http://127.0.0.1:')) {
      event.preventDefault();
    }
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
});

app.whenReady().then(() => {
  // T16: hängengebliebene Pipeline-Analysen beim Start fortsetzen (analyzing → queued)
  resumeStaleJobs();
  resumeStaleLichessJobs();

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
ipcMain.handle('engine:evaluate-fen', async (_, fen: unknown, depth?: unknown, historyUci?: unknown, currentFen?: unknown) => {
  const d = typeof depth === 'number' && Number.isFinite(depth) ? Math.round(depth) : 14;
  const history = Array.isArray(historyUci) ? (historyUci as string[]) : undefined;
  const curFen = typeof currentFen === 'string' && currentFen.length > 0 ? currentFen : undefined;
  return await engine.evaluateFen(fen as string, Math.min(30, Math.max(1, d)), history, curFen);
});

ipcMain.handle('engine:evaluate-fen-multipv', async (_, fen: unknown, depth?: unknown, multiPv?: unknown, historyUci?: unknown, currentFen?: unknown) => {
  const d = typeof depth === 'number' && Number.isFinite(depth) ? Math.round(depth) : 14;
  const pv = typeof multiPv === 'number' && Number.isFinite(multiPv) ? Math.round(multiPv) : 3;
  const history = Array.isArray(historyUci) ? (historyUci as string[]) : undefined;
  const curFen = typeof currentFen === 'string' && currentFen.length > 0 ? currentFen : undefined;
  return await engine.evaluateFenMultiPv(fen as string, Math.min(30, Math.max(1, d)), Math.min(5, Math.max(1, pv)), history, curFen);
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

ipcMain.handle('db:get-stable-game-ids', async () => {
  return db.getStableGameIds();
});

ipcMain.handle('db:get-review-id-map', async () => {
  return db.getReviewIdMap();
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
// T22: Eingabevalidierung vor Verarbeitung — Renderer-Typen ersetzen keine
// Laufzeitprüfung: Benutzernamen hart begrenzen, Job-IDs als kurze Strings.
const CHESSCOM_USERNAME_RE = /^[A-Za-z0-9_-]{1,30}$/;
const isValidJobId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64;

ipcMain.handle('chesscom:jobs:create', (_, username: string, daysWindow: number) => {
  if (typeof username !== 'string' || !CHESSCOM_USERNAME_RE.test(username.trim())) {
    throw new Error('Ungültiger chess.com-Benutzername (max. 30 Zeichen, Buchstaben/Zahlen/-/_).');
  }
  return createJob(username, daysWindow);
});
ipcMain.handle('chesscom:jobs:claim', () => claimNextJob());
ipcMain.handle('chesscom:jobs:mark', (_, id: string, patch: Parameters<typeof markJob>[1]) => {
  if (!isValidJobId(id)) throw new Error('Ungültige Job-ID.');
  return markJob(id, patch);
});
ipcMain.handle('chesscom:jobs:cancel', (_, id: string) => {
  if (!isValidJobId(id)) throw new Error('Ungültige Job-ID.');
  return cancelJob(id);
});

// Phase 6: Lichess-Pipeline — Spiegel der chess.com-Pipeline (eigene Datei
// lichess_jobs.json, eigene Quell-IDs lichess:<id>, geteilte Status-Maschine).
const LICHESS_USERNAME_RE = /^[A-Za-z0-9_-]{1,25}$/;
ipcMain.handle('lichess:jobs:list', () => readLichessPipeline());
ipcMain.handle('lichess:jobs:create', (_, username: string, daysWindow: number) => {
  if (typeof username !== 'string' || !LICHESS_USERNAME_RE.test(username.trim())) {
    throw new Error('Ungültiger Lichess-Benutzername (max. 25 Zeichen, Buchstaben/Zahlen/-/_).');
  }
  return createLichessJob(username, daysWindow);
});
ipcMain.handle('lichess:jobs:claim', () => claimNextLichessJob());
ipcMain.handle('lichess:jobs:mark', (_, id: string, patch: Parameters<typeof markLichessJob>[1]) => {
  if (!isValidJobId(id)) throw new Error('Ungültige Job-ID.');
  return markLichessJob(id, patch);
});
ipcMain.handle('lichess:jobs:cancel', (_, id: string) => {
  if (!isValidJobId(id)) throw new Error('Ungültige Job-ID.');
  return cancelLichessJob(id);
});

// IPC Settings Handlers
ipcMain.handle('settings:get', async () => {
  const settings = loadSettings();
  engine.setEngineOptions(settings.engineThreads, settings.engineHashMb);
  return settings;
});

ipcMain.handle('settings:save', async (_, newSettings: Partial<AppSettings>) => {
  // Rejected Promise erreicht den Renderer → UI kann echten Fehler zeigen (T05).
  const updated = saveSettings(newSettings);
  engine.setEngineOptions(updated.engineThreads, updated.engineHashMb);
  return updated;
});

// Phase 6: Datenpfad + Ordner-Öffnung (Daten & Datenschutz)
ipcMain.handle('app:get-data-path', () => app.getPath('userData'));
ipcMain.handle('app:open-data-folder', async () => {
  const err = await shell.openPath(app.getPath('userData'));
  if (err) throw new Error(err);
});

// Phase 6 W3: Backup — Kopie aller JSON-Datendateien in backups/<Zeitstempel>/.
// Keine Token beteiligt: Es werden nur lokale Dateien kopiert, nichts verlässt
// das Gerät. Lernfortschritte (localStorage) sind bewusst nicht Teil davon.
ipcMain.handle('app:create-backup', () => {
  const base = app.getPath('userData');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(base, 'backups', stamp);
  fs.mkdirSync(dir, { recursive: true });
  let files = 0;
  for (const name of fs.readdirSync(base)) {
    if (!name.endsWith('.json')) continue;
    fs.copyFileSync(path.join(base, name), path.join(dir, name));
    files++;
  }
  if (files === 0) throw new Error('Keine JSON-Datendateien gefunden.');
  return { path: dir, files };
});
