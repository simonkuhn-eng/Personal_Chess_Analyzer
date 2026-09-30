// T16: persistierte chess.com-Pipeline (Main-Prozess).
// - Discovery: Monatsarchive serial laden, neue Standardpartien extrahieren
// - Jobs in userData/chesscom_jobs.json (atomar via jsonStore)
// - App-Neustart: resumeStaleJobs setzt 'analyzing' → 'queued' (Cursor bleibt)
// - Ablauf: createJob → claimNextJob (Renderer-Driver) → pro Partie Analyse +
//   Save + markJob → 'saved'. Ein Analysefehler markiert 'failed' OHNE die
//   bereits gespeicherten Partien zu verlieren (Cursor bleibt für Retry).
import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { writeJsonFileAtomic } from './jsonStore';
import { fetchMonthlyGames } from './chesscom';
import {
  applyJobPatch,
  emptyPipelineData,
  isSupportedGame,
  mergeDiscoveryIntoPipeline,
  monthsForWindow,
  nextQueuedJob,
  sourceIdOf,
  withinDiscoveryWindow,
  type JobPatch,
  type PipelineData,
  type PipelineJob,
  type PipelineJobGame,
} from './chesscomPipelineCore';

/** knownIds wachsen mit — hartes Limit gegen unbegrenzte Datei. */
const KNOWN_IDS_CAP = 5000;

function pipelineFilePath(): string {
  return path.join(app.getPath('userData'), 'chesscom_jobs.json');
}

export function readPipeline(): PipelineData {
  try {
    const raw = JSON.parse(fs.readFileSync(pipelineFilePath(), 'utf-8'));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.jobs)) return emptyPipelineData();
    return {
      version: 1,
      knownIds: Array.isArray(raw.knownIds)
        ? raw.knownIds.filter((id: unknown): id is string => typeof id === 'string')
        : [],
      lastSync: raw.lastSync,
      jobs: raw.jobs.filter((job: unknown): job is PipelineJob => !!job && typeof (job as PipelineJob).id === 'string'),
    };
  } catch {
    // Fehlende/kaputte Jobs-Datei: Pipeline leer — games_db.json bleibt unberührt.
    return emptyPipelineData();
  }
}

export function writePipeline(data: PipelineData): void {
  writeJsonFileAtomic(pipelineFilePath(), data);
}

export async function createJob(username: string, daysWindow: number): Promise<{ job: PipelineJob; created: boolean }> {
  const cleanName = username.trim();
  if (!cleanName) throw new Error('Kein chess.com-Benutzername angegeben.');
  const days = Math.max(1, Math.min(365, Math.floor(daysWindow) || 30));

  // R06: Discovery läuft OHNE Pipeline-Schreibzugriff (Netzwerk kann lange
  // dauern) — währenddessen bleiben Driver-Claims/Patches unangetastet.
  const months = monthsForWindow(Date.now(), days);
  const knownAtStart = new Set(readPipeline().knownIds);
  const discovered: PipelineJobGame[] = [];
  for (const { year, month } of months) {
    const summaries = await fetchMonthlyGames(cleanName, year, month);
    for (const summary of summaries) {
      if (!isSupportedGame(summary)) continue;
      if (!withinDiscoveryWindow(summary, Date.now(), days)) continue; // R06: Grenzmonate — keine zu-alten Partien
      const id = sourceIdOf(summary);
      if (knownAtStart.has(id)) continue; // eindeutige Quell-ID VOR der teuren Analyse
      knownAtStart.add(id);
      discovered.push({ sourceId: id, pgn: summary.pgn });
    }
  }

  // R05/R06: Merge mit FRISCHEM Stand — diese Sektion ist synchron und damit
  // event-loop-atomar (kein Lost-Update mehr gegen Driver-Claims/Patches,
  // die während der Discovery liefen). Fehlgeschlagene Jobs werden
  // wiederaufgenommen (Resume, cursor erhalten), nicht als Wrack stehen
  // gelassen und nicht durch eine Neuanlage ersetzt, die die verbliebenen
  // Partien wegen knownIds nie nachholen könnte.
  const data = readPipeline();
  const freshKnown = new Set(data.knownIds);
  const games = discovered.filter((g) => !freshKnown.has(g.sourceId));
  // Quell-IDs ab jetzt als bekannt markieren — auch wenn die Analyse später
  // abbricht (claimNextJob markierte bislang erst beim Claim).
  for (const g of games) {
    if (!data.knownIds.includes(g.sourceId)) data.knownIds.push(g.sourceId);
  }
  if (data.knownIds.length > KNOWN_IDS_CAP) {
    data.knownIds = data.knownIds.slice(data.knownIds.length - KNOWN_IDS_CAP);
  }
  const merged = mergeDiscoveryIntoPipeline(data, cleanName, games, Date.now());
  writePipeline(data);
  return { job: merged.job, created: merged.created };
}

/** Genau ein Job pro Claim — kein Doppel-Claim paralleler Driver-Läufe. */
export function claimNextJob(): PipelineJob | null {
  const data = readPipeline();
  const job = nextQueuedJob(data.jobs);
  if (!job) return null;
  job.status = 'analyzing';
  job.updatedAt = Date.now();
  // Quell-IDs ab Claim als bekannt markieren — selbst wenn die Analyse
  // später abbricht (Resume macht dort weiter, kein Doppel-Claim).
  for (const game of job.games) {
    if (!data.knownIds.includes(game.sourceId)) data.knownIds.push(game.sourceId);
  }
  if (data.knownIds.length > KNOWN_IDS_CAP) {
    data.knownIds = data.knownIds.slice(data.knownIds.length - KNOWN_IDS_CAP);
  }
  writePipeline(data);
  return job;
}

export function markJob(id: string, patch: JobPatch): PipelineJob | null {
  const data = readPipeline();
  const job = data.jobs.find((entry) => entry.id === id);
  if (!job) return null;
  applyJobPatch(job, patch, Date.now());
  if (job.status === 'saved') {
    data.lastSync = {
      username: job.username,
      at: job.updatedAt,
      savedCount: job.savedCount,
      failedCount: job.failedCount,
      newCount: job.savedCount,
    };
  }
  writePipeline(data);
  return job;
}

export function cancelJob(id: string): PipelineJob | null {
  const data = readPipeline();
  const job = data.jobs.find((entry) => entry.id === id);
  if (!job) return null;
  if (job.status === 'queued' || job.status === 'failed') {
    applyJobPatch(job, { status: 'cancelled' }, Date.now());
    writePipeline(data);
  }
  // 'analyzing' bricht der Renderer über shouldCancel ab und markiert selbst.
  return job;
}

/** App-Start: hängengebliebene Analysen fortsetzen. */
export function resumeStaleJobs(): void {
  const data = readPipeline();
  let changed = false;
  for (const job of data.jobs) {
    if (job.status === 'analyzing') {
      job.status = 'queued';
      job.updatedAt = Date.now();
      changed = true;
    }
  }
  if (changed) writePipeline(data);
}
