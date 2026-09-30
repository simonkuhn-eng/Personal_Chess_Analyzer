// T16: reine Kernlogik der chess.com-Pipeline — bewusst OHNE Electron-Imports,
// damit die Regressionstests (tsx/Node) das Modul direkt laden können.
// Job-Zustände: discovered → queued → analyzing → saved | failed | cancelled.
import type { ChessComGameSummary } from './chesscom';

export type PipelineJobStatus = 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled';

export interface PipelineJobGame {
  /** Eindeutige Quell-ID (uuid/url/Fallback) — Dedup VOR der teuren Analyse. */
  sourceId: string;
  pgn: string;
}

export interface PipelineJob {
  id: string;
  username: string;
  status: PipelineJobStatus;
  games: PipelineJobGame[];
  /** Nächste zu analysierende Partie — Fortsetzung nach Fehler/Neustart. */
  cursor: number;
  savedCount: number;
  failedCount: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PipelineLastSync {
  username: string;
  at: number;
  savedCount: number;
  failedCount: number;
  newCount: number;
}

export interface PipelineData {
  version: 1;
  knownIds: string[];
  lastSync?: PipelineLastSync;
  jobs: PipelineJob[];
}

/** Renderer-Patch: Zähler als Deltas, Cursor absolut, Requeue guarded. */
export interface JobPatch {
  savedDelta?: number;
  failedDelta?: number;
  cursorSet?: number;
  status?: PipelineJobStatus;
  lastError?: string;
}

export function emptyPipelineData(): PipelineData {
  return { version: 1, knownIds: [], jobs: [] };
}

/**
 * Patch anwenden (pur). Requeue ('queued') ist NUR aus 'analyzing' erlaubt —
 * fertige/fehlgeschlagene/abgebrochene Jobs können vom Renderer nicht
 * versehentlich neu gestartet werden.
 */
export function applyJobPatch(job: PipelineJob, patch: JobPatch, nowMs: number): void {
  if (patch.savedDelta) job.savedCount += patch.savedDelta;
  if (patch.failedDelta) job.failedCount += patch.failedDelta;
  if (patch.cursorSet !== undefined) job.cursor = Math.max(0, Math.min(job.games.length, patch.cursorSet));
  if (patch.status) {
    // T22: unbekannte Status-Werte ignorieren — Renderer-Typen sind keine
    // Laufzeitvalidierung, die jobs-Datei bleibt schema-konform.
    const validStatuses: PipelineJobStatus[] = ['queued', 'analyzing', 'saved', 'failed', 'cancelled'];
    if (!validStatuses.includes(patch.status)) return;
    if (patch.status === 'queued' && job.status !== 'analyzing') {
      // Requeue abgelehnt — Status bleibt.
    } else {
      job.status = patch.status;
    }
  }
  if (patch.lastError !== undefined) job.lastError = patch.lastError;
  job.updatedAt = nowMs;
}

/**
 * Monate, die das Zeitfenster [now - days, now] schneidet — überlappend und
 * idempotent (T16): Monatsgrenzen werden doppelt geladen, Dedup passiert
 * über die Quell-ID.
 */
export function monthsForWindow(nowMs: number, daysWindow: number): { year: number; month: number }[] {
  const days = Math.max(1, Math.floor(daysWindow));
  const start = new Date(nowMs - days * 86_400_000);
  const end = new Date(nowMs);
  const months: { year: number; month: number }[] = [];
  let year = start.getFullYear();
  let month = start.getMonth() + 1;
  while (year < end.getFullYear() || (year === end.getFullYear() && month <= end.getMonth() + 1)) {
    months.push({ year, month });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** Nur abgeschlossene, unterstützte Standardpartien — Varianten/in-progress ausnehmen. */
export function isSupportedGame(summary: ChessComGameSummary): boolean {
  if (summary.rules !== undefined && summary.rules !== 'chess') return false;
  if (!summary.pgn) return false;
  if (!summary.endTime) return false; // in-progress hat keine end_time
  return true;
}

/** Eindeutige Quell-ID VOR der teuren Analyse: uuid → url → Fallback-Hash. */
export function sourceIdOf(summary: ChessComGameSummary): string {
  if (summary.uuid) return `uuid:${summary.uuid}`;
  if (summary.url) return `url:${summary.url}`;
  return `hash:${summary.white}|${summary.black}|${summary.endTime}|${summary.pgn.length}`;
}

/** Ältester queued-Job (atomar per Claim im Main-Prozess). */
export function nextQueuedJob(jobs: PipelineJob[]): PipelineJob | null {
  const queued = jobs.filter((job) => job.status === 'queued').sort((a, b) => a.createdAt - b.createdAt);
  return queued[0] || null;
}
