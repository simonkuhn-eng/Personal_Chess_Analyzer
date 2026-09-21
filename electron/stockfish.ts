import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';

export interface EvalOptions {
  depth?: number;
  multiPv?: number;
}

export interface EngineResult {
  scoreCp: number;
  mate?: number;
  bestMoveUci: string;
  pv: string[];
  depth: number;
}

export interface MultiPvResult {
  moves: { uci: string; scoreCp: number; mate?: number; pv: string[] }[];
  bestMoveUci: string;
  scoreCp: number;
  mate?: number;
  pv: string[];
  depth: number;
}

export class StockfishEngine {
  /** Max. Zeit ohne jegliche Engine-Ausgabe, bevor eine Suche als tot gilt. */
  private static readonly OUTPUT_TIMEOUT_MS = 15000;

  private process: ChildProcess | null = null;
  private currentPath: string = '';
  private isReady: boolean = false;
  private engineName: string = 'Stockfish';
  // Serialisiert alle UCI-Suchen: ein einzelner Engine-Prozess darf nie zwei
  // gleichzeitig laufende `go depth ...` Suchen mit gemischten info-Zeilen haben.
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    this.currentPath = this.getDefaultPath();
  }

  getDefaultPath(): string {
    const appPath = app.getAppPath();
    const cwd = process.cwd();
    const possiblePaths = [
      path.join(appPath, 'engine', 'stockfish.exe'),
      path.join(cwd, 'engine', 'stockfish.exe'),
      // Handle case where user placed the zip-extracted folder as "engine/stockfish.exe/"
      path.join(appPath, 'engine', 'stockfish.exe', 'stockfish.exe'),
      path.join(cwd, 'engine', 'stockfish.exe', 'stockfish.exe'),
      path.join(appPath, 'engine', 'stockfish.exe', 'stockfish', 'stockfish-windows-x86-64-universal.exe'),
      path.join(cwd, 'engine', 'stockfish.exe', 'stockfish', 'stockfish-windows-x86-64-universal.exe'),
      path.join(app.getPath('userData'), 'stockfish.exe'),
    ];

    for (const p of possiblePaths) {
      if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) {
        return p;
      }
    }
    return possiblePaths[0];
  }

  isInstalled(): boolean {
    return fs.existsSync(this.currentPath) && !fs.statSync(this.currentPath).isDirectory();
  }

  getPath(): string {
    return this.currentPath;
  }

  setPath(newPath: string): boolean {
    if (fs.existsSync(newPath) && !fs.statSync(newPath).isDirectory()) {
      this.currentPath = newPath;
      this.restart();
      return true;
    }
    return false;
  }

  private restart() {
    if (this.process) {
      try { this.process.kill(); } catch (e) {}
      this.process = null;
    }
    this.isReady = false;
  }

  async init(): Promise<{ success: boolean; name: string; path: string }> {
    if (!this.isInstalled()) {
      return { success: false, name: 'None (stockfish.exe missing)', path: this.currentPath };
    }

    return new Promise((resolve) => {
      try {
        this.process = spawn(this.currentPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });

        let detectedName = 'Stockfish';
        let resolved = false;

        // Prozess kann während des Handshakes sterben -> Promise sonst tot.
        this.process.on('exit', () => {
          this.isReady = false;
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            resolve({ success: false, name: 'Engine process exited', path: this.currentPath });
          }
        });

        const timer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            // Halbtoten Prozess aufräumen, sonst leakt er und stört künftige Inits.
            try { this.process?.kill(); } catch (e) {}
            this.process = null;
            this.isReady = false;
            resolve({ success: false, name: 'Timeout on init', path: this.currentPath });
          }
        }, 8000);

        this.process.stdout?.on('data', (data: Buffer) => {
          const lines = data.toString().split('\n');
          for (const line of lines) {
            if (line.startsWith('id name ')) {
              detectedName = line.replace('id name ', '').trim();
            }
            if (line.trim() === 'uciok') {
              this.process?.stdin?.write('isready\n');
            }
            if (line.trim() === 'readyok') {
              this.isReady = true;
              this.engineName = detectedName;
              if (!resolved) {
                resolved = true;
                clearTimeout(timer);
                resolve({ success: true, name: detectedName, path: this.currentPath });
              }
            }
          }
        });

        this.process.on('error', (err) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            resolve({ success: false, name: err.message, path: this.currentPath });
          }
        });

        this.process.stdin?.write('uci\n');
      } catch (err: unknown) {
        resolve({ success: false, name: (err as Error).message, path: this.currentPath });
      }
    });
  }

  async evaluateFen(fen: string, depth: number = 14): Promise<EngineResult> {
    const task = () => this.evaluateFenInternal(fen, depth);
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async evaluateFenInternal(fen: string, depth: number = 14): Promise<EngineResult> {
    if (!this.isInstalled()) {
      return this.fallbackHeuristicEval(fen, depth);
    }

    if (!this.process || !this.isReady) {
      const status = await this.init();
      if (!status.success) {
        return this.fallbackHeuristicEval(fen, depth);
      }
    }

    return new Promise((resolve) => {
      let scoreCp = 0;
      let mate: number | undefined = undefined;
      let bestMoveUci = '';
      let pv: string[] = [];

      const isWhiteToMove = fen.includes(' w ');

      // Watchdog: Ohne Output-Aktivität gilt die Suche als tot (Crash/Kill),
      // sonst würde die Queue für IMMER blockiert und die App "zieht nie".
      // Wird bei jeder info-Zeile zurückgesetzt — legitime Suchen senden
      // kontinuierlich Output.
      let settled = false;
      let watchdog: NodeJS.Timeout;
      const resetWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (settled) return;
          settled = true;
          console.warn('[Stockfish] Suche ohne Output — Notauslösung nach Inaktivität.');
          try { this.process?.stdin?.write('stop\n'); } catch (e) {}
          this.process?.stdout?.removeListener('data', onData);
          this.process?.removeListener('exit', onExit);
          resolve({ scoreCp, mate, bestMoveUci: '', pv, depth });
        }, StockfishEngine.OUTPUT_TIMEOUT_MS);
      };

      const onExit = () => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        this.process?.stdout?.removeListener('data', onData);
        resolve({ scoreCp, mate, bestMoveUci: '', pv, depth });
      };

      const onData = (data: Buffer) => {
        resetWatchdog();
        const lines = data.toString().split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          // Single-PV Stockfish output may still contain `multipv 1`.
          const multiPvMatch = line.match(/multipv (\d+)/);
          const isPrimaryVariation = !multiPvMatch || multiPvMatch[1] === '1';
          if (line.startsWith('info') && line.includes('score') && isPrimaryVariation) {
            const cpMatch = line.match(/score cp (-?\d+)/);
            if (cpMatch) {
              scoreCp = isWhiteToMove ? parseInt(cpMatch[1], 10) : -parseInt(cpMatch[1], 10);
              mate = undefined;
            }
            const mateMatch = line.match(/score mate (-?\d+)/);
            if (mateMatch) {
              const raw = parseInt(mateMatch[1], 10);
              mate = isWhiteToMove ? raw : -raw;
            }
            const pvMatch = line.match(/ pv (.+)$/);
            if (pvMatch) pv = pvMatch[1].trim().split(/\s+/);
          }

          if (line.startsWith('bestmove')) {
            const bm = line.split(/\s+/)[1] || '';
            bestMoveUci = bm === '(none)' ? '' : bm;
            settled = true;
            clearTimeout(watchdog);
            this.process?.stdout?.removeListener('data', onData);
            this.process?.removeListener('exit', onExit);
            // Reset MultiPV to 1
            this.process?.stdin?.write('setoption name MultiPV value 1\n');
            resolve({ scoreCp, mate, bestMoveUci, pv, depth });
            return;
          }
        }
      };

      this.process?.once('exit', onExit);
      this.process?.stdout?.on('data', onData);
      resetWatchdog();
      this.process?.stdin?.write('setoption name MultiPV value 1\n');
      this.process?.stdin?.write(`position fen ${fen}\n`);
      this.process?.stdin?.write(`go depth ${depth}\n`);
    });
  }

  // Evaluate with MultiPV - returns top N candidate moves with evals
  async evaluateFenMultiPv(fen: string, depth: number = 14, multiPv: number = 3): Promise<MultiPvResult> {
    const task = () => this.evaluateFenMultiPvInternal(fen, depth, multiPv);
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async evaluateFenMultiPvInternal(fen: string, depth: number = 14, multiPv: number = 3): Promise<MultiPvResult> {
    if (!this.isInstalled()) {
      const fallback = this.fallbackHeuristicEval(fen, depth);
      return { moves: [{ uci: fallback.bestMoveUci, scoreCp: fallback.scoreCp, pv: fallback.pv }], ...fallback };
    }

    if (!this.process || !this.isReady) {
      const status = await this.init();
      if (!status.success) {
        const fallback = this.fallbackHeuristicEval(fen, depth);
        return { moves: [{ uci: fallback.bestMoveUci, scoreCp: fallback.scoreCp, pv: fallback.pv }], ...fallback };
      }
    }

    const isWhiteToMove = fen.includes(' w ');
    const pvMap = new Map<number, { uci: string; scoreCp: number; mate?: number; pv: string[] }>();

    return new Promise((resolve) => {
      let bestMoveUci = '';
      let resolved = false;

      // Watchdog wie bei evaluateFenInternal — ohne ihn blockiert eine
      // gestorbene Engine die Queue für immer.
      let watchdog: NodeJS.Timeout;
      const settle = (result: MultiPvResult) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(watchdog);
        this.process?.stdout?.removeListener('data', onData);
        this.process?.removeListener('exit', onExit);
        resolve(result);
      };
      const resetWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          console.warn('[Stockfish] MultiPV-Suche ohne Output — Notauslösung nach Inaktivität.');
          try { this.process?.stdin?.write('stop\n'); } catch (e) {}
          const best = pvMap.get(1) || { uci: '', scoreCp: 0, pv: [] };
          settle({
            moves: Array.from(pvMap.values()),
            bestMoveUci: best.uci,
            scoreCp: best.scoreCp,
            mate: best.mate,
            pv: best.pv,
            depth,
          });
        }, StockfishEngine.OUTPUT_TIMEOUT_MS);
      };

      const onExit = () => {
        const best = pvMap.get(1) || { uci: '', scoreCp: 0, pv: [] };
        settle({
          moves: Array.from(pvMap.values()),
          bestMoveUci: best.uci,
          scoreCp: best.scoreCp,
          mate: best.mate,
          pv: best.pv,
          depth,
        });
      };

      const onData = (data: Buffer) => {
        resetWatchdog();
        const lines = data.toString().split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith('info') && line.includes('multipv')) {
            const pvIdxMatch = line.match(/multipv (\d+)/);
            if (!pvIdxMatch) continue;
            const pvIdx = parseInt(pvIdxMatch[1], 10);

            let cpRaw = 0;
            let mateRaw: number | undefined = undefined;
            let pvArr: string[] = [];

            const cpMatch = line.match(/score cp (-?\d+)/);
            if (cpMatch) cpRaw = parseInt(cpMatch[1], 10);
            const mateMatch = line.match(/score mate (-?\d+)/);
            if (mateMatch) mateRaw = parseInt(mateMatch[1], 10);
            const pvMatch = line.match(/ pv (.+)$/);
            if (pvMatch) pvArr = pvMatch[1].trim().split(/\s+/);

            pvMap.set(pvIdx, {
              uci: pvArr[0] || '',
              scoreCp: isWhiteToMove ? cpRaw : -cpRaw,
              mate: mateRaw !== undefined ? (isWhiteToMove ? mateRaw : -mateRaw) : undefined,
              pv: pvArr,
            });
          }

          if (line.startsWith('bestmove')) {
            const bm = line.split(/\s+/)[1] || '';
            bestMoveUci = bm === '(none)' ? '' : bm;
            if (!resolved) {
              const moves = Array.from({ length: multiPv }, (_, i) => pvMap.get(i + 1) || { uci: '', scoreCp: 0, pv: [] }).filter(m => m.uci);
              const best = pvMap.get(1) || { uci: bestMoveUci, scoreCp: 0, pv: [] };
              // Reset MultiPV
              this.process?.stdin?.write('setoption name MultiPV value 1\n');
              settle({
                moves,
                bestMoveUci: best.uci || bestMoveUci,
                scoreCp: best.scoreCp,
                mate: best.mate,
                pv: best.pv,
                depth,
              });
            }
          }
        }
      };

      this.process?.once('exit', onExit);
      this.process?.stdout?.on('data', onData);
      resetWatchdog();
      this.process?.stdin?.write(`setoption name MultiPV value ${multiPv}\n`);
      this.process?.stdin?.write(`position fen ${fen}\n`);
      this.process?.stdin?.write(`go depth ${depth}\n`);
    });
  }

  private fallbackHeuristicEval(fen: string, depth: number): EngineResult {
    const pieceValues: Record<string, number> = {
      p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000,
      P: -100, N: -320, B: -330, R: -500, Q: -900, K: -20000,
    };

    const boardPart = fen.split(' ')[0];
    let score = 0;
    for (const char of boardPart) {
      if (char >= 'a' && char <= 'z' && pieceValues[char]) score -= pieceValues[char];
      else if (char >= 'A' && char <= 'Z' && pieceValues[char.toLowerCase()]) score += pieceValues[char.toLowerCase()];
    }

    return { scoreCp: score, bestMoveUci: '', pv: [], depth: 1 };
  }

  dispose() {
    this.restart();
  }
}
