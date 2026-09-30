/**
 * T15: Gemeinsame, lokale Review-Persistenz für ALLE Trainingsformate
 * (Fehlerkarten-Deck, Partie-Training, Repertoire-Abweichungen).
 *
 * Deterministisches, einfaches Wiederholungsmodell:
 * - unabhängige richtige Antwort  → nächstes Intervall (1/3/7/14/30 Tage)
 * - verpasste/unterstützte Antwort (Hinweis, Lösung gezeigt) → kurze
 *   Wiederholung (10 Minuten), ohne das Intervall zu verlängern
 * - unabhängiger Fehlversuch       → zurück auf kurze Wiederholung, Lapse
 * - Engine-/Technikfehler          → zählt NICHT (Aufrufer ruft applyReview
 *   dafür schlicht nicht auf)
 *
 * Die Zeit ist injizierbar (nowMs), damit Tests reproduzierbar sind.
 * Persistenz pro Profil (localStorage-Namespace mit Spielername) — niemals
 * global, damit Profilwechsel den Fortschritt nicht mischen.
 */

export type ReviewOutcome = 'correct' | 'help' | 'wrong';

export interface ReviewEntry {
  /** Stabile Karten-ID — z. B. `${stableGameId}:${ply}` oder Repertoire-Zweig-Key. */
  key: string;
  /** Nächste Fälligkeit (ms epoch). */
  dueAt: number;
  /** Index in INTERVALS_MS (0 = kurze Wiederholung). */
  intervalIdx: number;
  lapses: number;
  /** Nutzungen von Hinweis/Lösung (unterstützte Antworten). */
  helps: number;
  /** Unabhängige Antworten (ohne Reveal/Hilfe). */
  attempts: number;
  /** Unabhängige richtige Antworten. */
  correct: number;
  lastResult?: ReviewOutcome;
  lastReviewedAt?: number;
  lastDurationMs?: number;
  /** Aus Legacy-Storage (solvedKeys / Meisterschaftszähler) migriert — ohne erfundene Historie. */
  legacy?: boolean;
}

export interface ReviewStore {
  version: 1;
  reviews: Record<string, ReviewEntry>;
}

/** Kurze Wiederholung + Intervalltreppe (deterministisch, wie im Audit vorgegeben). */
export const INTERVALS_MS = [
  10 * 60 * 1000, // 10 Minuten — kurze Wiederholung
  1 * 24 * 60 * 60 * 1000,
  3 * 24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
  14 * 24 * 60 * 60 * 1000,
  30 * 24 * 60 * 60 * 1000,
];

export function reviewsStorageKey(playerName: string): string {
  return `personal-chess-analyzer-reviews-v1:${(playerName || '').trim().toLowerCase()}`;
}

function emptyStore(): ReviewStore {
  return { version: 1, reviews: {} };
}

export function loadReviews(playerName: string): ReviewStore {
  try {
    const raw = JSON.parse(localStorage.getItem(reviewsStorageKey(playerName)) || '');
    if (!raw || typeof raw !== 'object' || !raw.reviews || typeof raw.reviews !== 'object') return emptyStore();
    const reviews: Record<string, ReviewEntry> = {};
    for (const [key, value] of Object.entries(raw.reviews as Record<string, unknown>)) {
      const entry = value as Partial<ReviewEntry>;
      if (typeof entry?.dueAt !== 'number' || typeof entry?.intervalIdx !== 'number') continue;
      reviews[key] = {
        key,
        dueAt: entry.dueAt,
        intervalIdx: Math.max(0, Math.min(INTERVALS_MS.length - 1, entry.intervalIdx)),
        lapses: entry.lapses || 0,
        helps: entry.helps || 0,
        attempts: entry.attempts || 0,
        correct: entry.correct || 0,
        lastResult: entry.lastResult,
        lastReviewedAt: entry.lastReviewedAt,
        lastDurationMs: entry.lastDurationMs,
        legacy: entry.legacy,
      };
    }
    return { version: 1, reviews };
  } catch {
    return emptyStore();
  }
}

export function saveReviews(playerName: string, store: ReviewStore): boolean {
  try {
    localStorage.setItem(reviewsStorageKey(playerName), JSON.stringify(store));
    return true;
  } catch {
    // R08: Speicherfehler (z.B. QuotaExceededError) NICHT verschlucken —
    // Rückgabe false, damit Aufrufer (Legacy-Migration!) keine Daten löschen,
    // deren Migration möglicherweise fehlgeschlagen ist. In-Memory-Stand bleibt.
    return false;
  }
}

export function getReview(store: ReviewStore, key: string): ReviewEntry | undefined {
  return store.reviews[key];
}

/**
 * Deterministisch: Review-Ergebnis anwenden und zurückgeben.
 * - correct: Intervall +1 (max. 30 Tage), attempts/correct++
 * - help:    keine Intervallverlängerung, kurze Wiederholung, helps++
 * - wrong:   zurück auf kurze Wiederholung, Lapse, attempts++
 */
export function applyReview(
  store: ReviewStore,
  key: string,
  outcome: ReviewOutcome,
  nowMs: number = Date.now(),
  durationMs?: number
): ReviewEntry {
  const existing = store.reviews[key];
  const entry: ReviewEntry = existing
    ? { ...existing }
    : { key, dueAt: nowMs, intervalIdx: 0, lapses: 0, helps: 0, attempts: 0, correct: 0 };

  entry.lastResult = outcome;
  entry.lastReviewedAt = nowMs;
  if (durationMs !== undefined) entry.lastDurationMs = durationMs;

  if (outcome === 'correct') {
    entry.attempts += 1;
    entry.correct += 1;
    entry.intervalIdx = Math.min(INTERVALS_MS.length - 1, entry.intervalIdx + 1);
    entry.dueAt = nowMs + INTERVALS_MS[entry.intervalIdx];
  } else if (outcome === 'help') {
    entry.helps += 1;
    entry.dueAt = nowMs + INTERVALS_MS[0];
    // Intervall bleibt: Reveal/Hilfe steigert Beherrschung nicht.
  } else {
    entry.attempts += 1;
    entry.lapses += 1;
    entry.intervalIdx = 0;
    entry.dueAt = nowMs + INTERVALS_MS[0];
  }

  store.reviews[key] = entry;
  return entry;
}

/**
 * Migration: bestehende "gelöst"-Keys werden als Legacy-Reviews mit dem
 * Intervall "7 Tage" übernommen — bewusst OHNE drei beherrschte Wiederholungen
 * zu erfinden (attempts/correct bleiben 0, Historie leer). Rückgabe: Anzahl.
 */
export function migrateLegacySolved(store: ReviewStore, keys: readonly string[], nowMs: number = Date.now()): number {
  let migrated = 0;
  for (const key of keys) {
    if (!key || store.reviews[key]) continue;
    store.reviews[key] = {
      key,
      dueAt: nowMs + INTERVALS_MS[3],
      intervalIdx: 3,
      lapses: 0,
      helps: 0,
      attempts: 0,
      correct: 0,
      legacy: true,
    };
    migrated++;
  }
  return migrated;
}

/**
 * R07: Review-Keys an migrierte Partie-IDs anpassen. Ein Schlüssel
 * `${legacyId}:${ply}` wird über die explizite ID-Zuordnung (previousIds)
 * unter der aktuellen Partie-ID gespeichert — Werte bleiben unverändert.
 * Legacy-Keys bleiben bestehen (nichts wird gelöscht → nichts zu verlieren);
 * idempotent, Rückgabe: Anzahl übernommener Einträge.
 */
export function migrateGameIdKeys(store: ReviewStore, idMap: Record<string, string>): number {
  let migrated = 0;
  for (const entry of Object.values(store.reviews)) {
    const sep = entry.key.lastIndexOf(':');
    if (sep <= 0) continue;
    const gameId = entry.key.slice(0, sep);
    const currentId = idMap[gameId];
    if (!currentId || currentId === gameId) continue;
    const newKey = `${currentId}${entry.key.slice(sep)}`;
    if (!store.reviews[newKey]) {
      store.reviews[newKey] = { ...entry, key: newKey };
      migrated++;
    }
  }
  return migrated;
}

/** Fällig (inkl. überfällig)? Neue Karten (ohne Eintrag) sind immer fällig. */
export function isDue(entry: ReviewEntry | undefined, nowMs: number = Date.now()): boolean {
  if (!entry) return true;
  return entry.dueAt <= nowMs;
}

/** Höchstes Intervall erreicht (30 Tage) = gemeistert. */
export function isMastered(entry: ReviewEntry | undefined): boolean {
  return !!entry && entry.intervalIdx >= INTERVALS_MS.length - 1;
}

/** Menschenlesbare Fälligkeit ("in 3 Tagen", "heute", "überfällig"). */
export function formatDueIn(entry: ReviewEntry | undefined, nowMs: number = Date.now()): string {
  if (!entry) return 'neu';
  const diff = entry.dueAt - nowMs;
  if (diff <= 0) return 'jetzt fällig';
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `in ${minutes} Min.`;
  const days = Math.round(diff / 86400000);
  if (days < 1) return `in ${Math.round(diff / 3600000)} Std.`;
  return `in ${days} Tag${days === 1 ? '' : 'en'}`;
}

/** Legacy-Storage (gelöste Karten des Decks) lesen — für die Migration. */
export function readLegacySolvedKeys(storageKey: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(stored) ? stored.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}
