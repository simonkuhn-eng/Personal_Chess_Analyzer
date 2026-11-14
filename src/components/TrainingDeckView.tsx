import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { AlertCircle, CheckCircle2, Eye, Lightbulb, Play, RotateCcw, Shuffle, Target, Undo2, X } from 'lucide-react';
import { Chessboard } from './Chessboard';
import { CapturedPieces } from './CapturedPieces';
import { GameAnalysis, MissedIdea, MoveAnalysis } from '../types/chess';
import { formatEval } from '../utils/analysis';
import { capturedMaterial, capturedMaterialAfterLine } from '../utils/boardPresentation';
import { sounds } from '../utils/sound';
import { useLinePlayback } from '../hooks/useLinePlayback';
import { MISSED_IDEA_LABELS } from '../utils/moveInsights';
import { buildTrainingCards, filterTrainingCards, loadTrainingQualities, saveTrainingQualities, matchesTrainingQuality, TRAINING_QUALITY_OPTIONS, type TrainingCard, type TrainingQuality } from '../utils/trainingDeck';

import { explainWrongMove, MoveExplanation } from '../utils/moveExplanation';
import { judgeTrainingAttempt, TrainingJudgement } from '../utils/trainingJudge';
import {
  ReviewOutcome,
  ReviewStore,
  applyReview,
  formatDueIn,
  isDue,
  isMastered,
  loadReviews,
  migrateGameIdKeys,
  migrateLegacySolved,
  readLegacySolvedKeys,
  saveReviews,
} from '../utils/reviews';

interface TrainingDeckViewProps {
  games: GameAnalysis[];
  targetPlayer: string;
  /** T18: Diagnostik → Training — Motivfilter (classifyMissedIdea-Idee). */
  motifFilter?: MissedIdea | null;
  /** T18: Diagnostik → Training — Eröffnungsfilter (openingName || eco). */
  openingFilter?: string | null;
  onClearFilter?: () => void;
}

const SOLVED_STORAGE_KEY = 'personal-chess-analyzer-solved-training-cards';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// T15: Sitzungsgröße begrenzen — fällige + neue Karten, nicht das ganze Deck auf einmal.
const MAX_SESSION_CARDS = 25;

function shuffle<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function getPlayedSan(move: MoveAnalysis): string {
  try {
    const chess = new Chess(move.fenBefore);
    return chess.move({
      from: move.uci.substring(0, 2) as Square,
      to: move.uci.substring(2, 4) as Square,
      promotion: move.uci[4],
    }).san;
  } catch {
    return move.san;
  }
}

export const TrainingDeckView: React.FC<TrainingDeckViewProps> = props => (
  <FilteredTrainingDeck key={props.targetPlayer.trim().toLowerCase()} {...props} />
);

const FilteredTrainingDeck: React.FC<TrainingDeckViewProps> = ({ games, targetPlayer, motifFilter, openingFilter, onClearFilter }) => {
  const [qualities, setQualities] = useState<TrainingQuality[]>(() => loadTrainingQualities(targetPlayer));
  const availableCards = useMemo(
    () => buildTrainingCards(games, targetPlayer, { motif: motifFilter, opening: openingFilter }),
    [games, targetPlayer, motifFilter, openingFilter],
  );
  const cards = useMemo(() => filterTrainingCards(availableCards, qualities), [availableCards, qualities]);
  const toggleQuality = (quality: TrainingQuality) => {
    const next = TRAINING_QUALITY_OPTIONS.map(option => option.quality)
      .filter(value => value === quality ? !qualities.includes(value) : qualities.includes(value));
    saveTrainingQualities(targetPlayer, next);
    setQualities(next);
  };

  return (
    <div className="training-deck-view">
      {(motifFilter || openingFilter) && <div className="training-deck-diagnostic-filter">
        <Target size={14} />
        <span>Trainingsfilter: {[motifFilter ? MISSED_IDEA_LABELS[motifFilter] : null, openingFilter].filter(Boolean).join(' · ')}</span>
        <button className="btn-secondary" onClick={onClearFilter}><X size={12} /> Filter entfernen</button>
      </div>}
      <div className="training-deck-header">
        <div>
          <h2><Shuffle size={21} /> Fehlerkarten</h2>
          <p>Partieübergreifendes Training deiner eigenen schwierigen Züge</p>
        </div>
        <fieldset className="training-quality-filters">
          <legend>Welche Fehler möchtest du wiederholen?</legend>
          <div className="training-quality-options">
            {TRAINING_QUALITY_OPTIONS.map(option => <label key={option.quality}>
              <input type="checkbox" checked={qualities.includes(option.quality)} onChange={() => toggleQuality(option.quality)} />
              <span>{option.label}</span>
              <small>{availableCards.filter(card => matchesTrainingQuality(card.move, option.quality)).length}</small>
            </label>)}
          </div>
        </fieldset>
      </div>
      {/* Neuer Filter = neue Sitzung. Unmount beendet auch Timer, Playback und laufende Prüfungen. */}
      <TrainingDeckSession key={JSON.stringify([qualities, motifFilter, openingFilter])}
        cards={cards} targetPlayer={targetPlayer} motifFilter={motifFilter} openingFilter={openingFilter}
        onClearFilter={onClearFilter} hasSelection={qualities.length > 0} hasAvailableCards={availableCards.length > 0} />
    </div>
  );
};

interface TrainingDeckSessionProps extends Omit<TrainingDeckViewProps, 'games'> {
  cards: TrainingCard[];
  hasSelection: boolean;
  hasAvailableCards: boolean;
}

const TrainingDeckSession: React.FC<TrainingDeckSessionProps> = ({ cards, targetPlayer, motifFilter, openingFilter, onClearFilter, hasSelection, hasAvailableCards }) => {

  // T15: gemeinsame Review-Persistenz (pro Profil) statt "dauerhaft gelöst" —
  // deterministisches SRS: fällige/neue Karten bilden die Sitzung, richtige
  // Antworten verlängern das Intervall, Hilfe führt zur kurzen Wiederholung.
  const [store, setStore] = useState<ReviewStore>(() => loadReviews(targetPlayer));
  const [voluntary, setVoluntary] = useState(false);
  const helpedRef = useRef(false);
  const [queue, setQueue] = useState<string[]>([]);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  // R03: 'uncertain' = Technikproblem — Karte bleibt ungewertet im Stapel.
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | 'uncertain' | null>(null);
  const [acceptedReason, setAcceptedReason] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<{ from: string; to: string } | null>(null);
  const [lastAttemptUci, setLastAttemptUci] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<MoveExplanation | null>(null);
  const [explanationLoading, setExplanationLoading] = useState(false);
  const [lastWrongUci, setLastWrongUci] = useState<string | null>(null);
  const [boardFen, setBoardFen] = useState(START_FEN);
  const [contextMove, setContextMove] = useState<{ from: string; to: string } | null>(null);
  // T09: checking = Judge/Erklärung läuft; introLock = 1s-Einblendung des
  // Gegnerzugs — in beiden Phasen ist das Brett NICHT bedienbar.
  const [checking, setChecking] = useState(false);
  const [introLock, setIntroLock] = useState(true);

  // T09: Generationszähler gegen späte Promises — Kartewechsel/Advance/Unmount
  // erhöhen ihn; asynchrone Ergebnisse werden nur bei passender Generation
  // übernommen.
  const attemptGenRef = useRef(0);
  // T09: Auto-Playback höchstens EINMAL pro Versuch — "Zurück zur Stellung"
  // (playback.reset) darf den Auto-Effekt nicht erneut auslösen.
  const autoPlaybackGenRef = useRef(-1);

  // Nach Loesung: 1s Erfolgsmarkierung halten, bevor die naechste Karte kommt.
  // solvedHoldRef blockiert den Queue-Effekt, der geloeste Karten sonst sofort
  // weiterschaltet; advanceTimerRef loest den Wechsel nach der Pause aus.
  const solvedHoldRef = useRef(false);
  const advanceTimerRef = useRef<number | undefined>(undefined);
  // R04: wartende Fehlversuche — der Lapse-Eintrag entsteht erst beim
  // expliziten Weitergehen (advance), damit die Karte während der
  // Erklärungsladung nicht aus der Sitzung verschwindet.
  const pendingWrongKeyRef = useRef<string | null>(null);
  // R04: initiale Sitzungsquote (sessionCards schrumpft durch Konsum — die
  // Abschluss-Bedingung vergleicht gegen die URSPRÜNGLICHE Größe).
  const sessionQuoteRef = useRef(0);

  // R04: Sitzung = EINMAL berechnete feste Auswahl (fällige zuerst + neue,
  // begrenzt auf MAX_SESSION_CARDS). store-Änderungen während der Sitzung
  // rücken KEINE neuen Karten nach — die Quote wird konsumiert.
  const [sessionCards, setSessionCards] = useState<TrainingCard[]>(() => {
    const now = Date.now();
    const due: TrainingCard[] = [];
    const fresh: TrainingCard[] = [];
    for (const card of cards) {
      const entry = store.reviews[card.key];
      if (!entry) fresh.push(card);
      else if (isDue(entry, now)) due.push(card);
    }
    due.sort((a, b) => (store.reviews[a.key]?.dueAt || 0) - (store.reviews[b.key]?.dueAt || 0));
    sessionQuoteRef.current = Math.min(cards.length, MAX_SESSION_CARDS);
    return [...due, ...shuffle(fresh)].slice(0, MAX_SESSION_CARDS);
  });
  const [answeredCount, setAnsweredCount] = useState(0);
  const [dueTick, setDueTick] = useState(0);

  // R04: Neuaufbau der Sitzung nur bei Karten-/Filter-/Freiwillig-Wechsel oder
  // Fälligkeits-Tick — niemals mitten in einer laufenden Karte (currentKey)
  // und nicht nach konsumierter Sitzung (answeredCount > 0 → Abschluss).
  useEffect(() => {
    if (currentKey !== null || answeredCount > 0) return;
    const now = Date.now();
    let selection: TrainingCard[];
    if (voluntary) {
      selection = shuffle(cards).slice(0, MAX_SESSION_CARDS);
    } else {
      const due: TrainingCard[] = [];
      const fresh: TrainingCard[] = [];
      for (const card of cards) {
        const entry = store.reviews[card.key];
        if (!entry) fresh.push(card);
        else if (isDue(entry, now)) due.push(card);
      }
      due.sort((a, b) => (store.reviews[a.key]?.dueAt || 0) - (store.reviews[b.key]?.dueAt || 0));
      selection = [...due, ...shuffle(fresh)].slice(0, MAX_SESSION_CARDS);
    }
    setSessionCards(selection);
    sessionQuoteRef.current = selection.length;
    pendingWrongKeyRef.current = null; // kein Stale-Pending über Sitzungsgrenzen
    setAnsweredCount(0);
    // store/answeredCount absichtlich NICHT in den Deps: die Sitzung bleibt
    // fix, während recordReview die Persistenz aktualisiert (kein Nachrücken).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, voluntary, dueTick]);

  // R04: Fälligkeit bei Zeit-/Fokusereignissen aktualisieren — eine offen
  // gelassene "Nichts fällig"-Ansicht erkennt das Verstreichen der Intervalle.
  useEffect(() => {
    const bump = () => {
      if (document.visibilityState !== 'hidden') setDueTick((tick) => tick + 1);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') bump();
    };
    const timer = window.setInterval(bump, 30_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // T15: Progresszahlen beziehen sich IMMER auf die Karten des aktuellen Decks
  // (nicht auf die globale Set-Größe — früher konnte "20/4" angezeigt werden).
  const deckStats = useMemo(() => {
    const now = Date.now();
    let mastered = 0;
    let due = 0;
    let fresh = 0;
    let nextDueAt = Infinity;
    for (const card of cards) {
      const entry = store.reviews[card.key];
      if (!entry) fresh++;
      else if (entry.dueAt <= now) due++;
      else nextDueAt = Math.min(nextDueAt, entry.dueAt);
      if (isMastered(entry)) mastered++;
    }
    return { mastered, due, fresh, nextDueAt };
  }, [cards, store]);
  const currentCard = cards.find((card) => card.key === currentKey) || null;

  // Wiedergabe des Fehlversuchs + Widerlegung auf dem Brett
  const playbackFenStart = currentCard ? currentCard.move.fenBefore : START_FEN;
  const playbackLine = useMemo(
    () => (explanation && lastWrongUci ? [lastWrongUci, ...explanation.refutationLineUci] : []),
    [explanation, lastWrongUci]
  );
  const playback = useLinePlayback(playbackFenStart, playbackLine, 1000);

  // Automatisch abspielen, sobald die Erklärung (mit Widerlegungslinie) da ist —
  // aber höchstens EINMAL pro Versuch (T09): playback.reset() darf nicht
  // dieselbe Widerlegung erneut starten.
  useEffect(() => {
    if (!explanation || explanation.refutationLineUci.length === 0 || !lastWrongUci) return;
    if (playback.playing || playback.finished) return;
    if (autoPlaybackGenRef.current === attemptGenRef.current) return;
    autoPlaybackGenRef.current = attemptGenRef.current;
    const timer = window.setTimeout(() => playback.start(), 900);
    return () => window.clearTimeout(timer);
  }, [explanation, lastWrongUci, playback.playing, playback.finished, playback.start]);

  useEffect(() => {
    if (!currentCard) return;
    const moveIndex = currentCard.game.moves.findIndex((gameMove) => gameMove.ply === currentCard.move.ply);
    const previousMove = moveIndex > 0 ? currentCard.game.moves[moveIndex - 1] : undefined;
    let timer: number | undefined;

    // T09: neuer Versuch → neue Generation; laufende Judge-/Erklär-Promises
    // werden damit ungültig. Playback explizit zurücksetzen (auch bei
    // identischer Ausgangs-FEN zweier Karten).
    attemptGenRef.current += 1;
    autoPlaybackGenRef.current = -1;
    playback.reset();

    setLastAttempt(null);
    setLastAttemptUci(null);
    setContextMove(null);
    setExplanation(null);
    setExplanationLoading(false);
    setLastWrongUci(null);
    setChecking(false);
    helpedRef.current = false; // T15: neue Karte → Hilfsflag zurücksetzen
    setBoardFen(previousMove?.fenBefore || currentCard.move.fenBefore);

    if (previousMove) {
      // 1s-Einblendung des vorigen Gegnerzugs: Brett in dieser Zeit gesperrt (T09).
      setIntroLock(true);
      timer = window.setTimeout(() => {
        setBoardFen(currentCard.move.fenBefore);
        setContextMove({ from: previousMove.from, to: previousMove.to });
        setIntroLock(false);
      }, 1000);
    } else {
      setIntroLock(false);
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, currentCard?.key]);

  useEffect(() => {
    // R04: Quelle ist die FESTE Sitzungsauswahl — kein Nachrücken aus dem
    // Store; falsche Karten bleiben in der Liste und kommen wieder.
    const availableKeys = sessionCards.map((card) => card.key);
    setQueue((oldQueue) => {
      const validQueue = oldQueue.filter((key) => availableKeys.includes(key) && key !== currentKey);
      const missing = availableKeys.filter((key) => key !== currentKey && !validQueue.includes(key));
      return [...validQueue, ...shuffle(missing)];
    });
    if (!currentKey || !availableKeys.includes(currentKey)) {
      // Haltephase nach richtiger Loesung: Karte bleibt 1s gruen stehen
      if (!solvedHoldRef.current) setCurrentKey(null);
    }
  }, [sessionCards, currentKey]);

  useEffect(() => {
    if (!currentKey && queue.length > 0) {
      setCurrentKey(queue[0]);
      setQueue((oldQueue) => oldQueue.slice(1));
      setFeedback(null);
      setRevealed(false);
      setHintVisible(false);
      setLastAttempt(null);
    }
  }, [currentKey, queue]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== undefined) window.clearTimeout(advanceTimerRef.current);
      // T09: Unmount invalidiert in-flight Judge-/Erklär-Promises.
      attemptGenRef.current += 1;
    };
  }, []);

  // T15: Profilwechsel/Mount — Reviews des Profils laden; einmalig bestehende
  // "gelöste" Karten als Legacy-Reviews übernehmen (7-Tage-Intervall, OHNE
  // Wiederholungshistorie zu erfinden). Migration ist idempotent.
  useEffect(() => {
    const next = loadReviews(targetPlayer);
    const legacy = readLegacySolvedKeys(SOLVED_STORAGE_KEY);
    if (legacy.length > 0) {
      migrateLegacySolved(next, legacy);
      // R08: Legacy-Key erst löschen, wenn die Migration NACHWEISLICH
      // persistiert ist — sonst drohen bei Quota-Fehlern beide Stände
      // zu verschwinden (neuer Store ungespeichert, alter gelöscht).
      if (saveReviews(targetPlayer, next)) {
        try {
          localStorage.removeItem(SOLVED_STORAGE_KEY);
        } catch {
          // Nicht kritisch — migrateLegacySolved überspringt existierende Keys.
        }
      }
    }
    setStore(next);
  }, [targetPlayer]);

  // R07: Review-Schlüssel an migrierte Partie-IDs anpassen (Legacy-UUID →
  // stabile ID, Zuordnung über previousIds). Legacy-Keys bleiben bestehen —
  // nichts wird gelöscht, also nichts zu verlieren; idempotent.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let idMap: Record<string, string> = {};
      try {
        idMap = (await window.electronAPI?.db.getReviewIdMap()) || {};
      } catch {
        return; // IPC nicht verfügbar — Migration überspringen
      }
      if (cancelled || Object.keys(idMap).length === 0) return;
      const next = loadReviews(targetPlayer);
      if (migrateGameIdKeys(next, idMap) > 0) {
        // false (z. B. Quota) → In-Memory-Stand bleibt; nächster Mount wiederholt
        saveReviews(targetPlayer, next);
        setStore(next);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [targetPlayer]);

  // T15: Review persistieren (Profil-Namespace) — korrekt ohne Hilfe verlängert
  // das Intervall, mit Hinweis/Lösung nur kurze Wiederholung, falsch setzt zurück.
  // Engine-/Technikfehler (Judge-Catch) rufen das bewusst NICHT auf.
  const recordReview = (key: string, outcome: ReviewOutcome) => {
    setStore((prev) => {
      const next: ReviewStore = { version: 1, reviews: { ...prev.reviews } };
      applyReview(next, key, outcome);
      saveReviews(targetPlayer, next);
      return next;
    });
  };

  // Weiter zur naechsten Karte. Fehlgeschlagene Karten bleiben ungelöst und
  // landen automatisch am Ende des Stapels (Rebuild-Effekt) — kommen also
  // zuletzt wieder. Gelöste Karten scheiden aus.
  const advance = (requeue: boolean) => {
    if (!currentCard) return;
    solvedHoldRef.current = false;
    helpedRef.current = false;
    // R04: wartende Fehlversuche JETZT verbuchen — die Karte blieb während
    // der Erklärung sichtbar und bleibt in der Sitzung (requeue=true).
    // Bei requeue=false (gelöst) konsumiert die Karte die Sitzungsquote.
    if (requeue) {
      const wrongKey = pendingWrongKeyRef.current;
      pendingWrongKeyRef.current = null;
      if (wrongKey) recordReview(wrongKey, 'wrong');
    } else {
      setSessionCards((prev) => prev.filter((card) => card.key !== currentCard.key));
      // Nur KONSUMIERTE Karten zählen zur Quota (requeues zählen nicht —
      // sonst täuscht der Zähler einen vorzeitigen Sitzungsabschluss).
      setAnsweredCount((count) => count + 1);
    }
    if (advanceTimerRef.current !== undefined) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = undefined;
    }
    attemptGenRef.current += 1;
    setCurrentKey(null);
    setFeedback(null);
    setAcceptedReason(null);
    setRevealed(false);
    setHintVisible(false);
    setLastAttempt(null);
    setLastAttemptUci(null);
  };

  const evaluateAfter = (fen: string) =>
    (window.electronAPI?.engine?.evaluateFen
      ? window.electronAPI.engine.evaluateFen(fen, 12)
      : Promise.resolve(null));

  // T07: Schachliche Bewertung statt reiner UCI-Vergleichs — gleichwertige
  // Alternativen (Matts, Retter-Remis, Toleranzzüge) werden akzeptiert.
  const applyJudgement = (judgement: TrainingJudgement, playedUci: string) => {
    if (!currentCard) return;
    setChecking(false);
    if (judgement.verdict.kind === 'uncertain') {
      // R03: Technikproblem — weder Erfolg noch Lapse verbuchen; Mastery und
      // Scheduler bleiben unverändert, die Karte bleibt fällig.
      setFeedback('uncertain');
      setAcceptedReason(judgement.verdict.reason);
      return;
    }
    if (judgement.verdict.kind === 'best' || judgement.verdict.kind === 'accepted') {
      // Zug real auf dem Brett ausfuehren: Figur zieht/schlaegt mit der
      // gewoehnlichen Slide-Animation (lastAttempt + neues FEN), statt nur
      // einen Pfeil zu zeigen. WICHTIG: vollständige UCI inkl. gewählter
      // Umwandlungsfigur (T07/T08).
      if (judgement.fenAfter) setBoardFen(judgement.fenAfter);
      // T15: unabhängige richtige Antwort verlängert das Intervall; mit
      // Hinweis/Lösung gilt sie als unterstützt (nur kurze Wiederholung).
      recordReview(currentCard.key, helpedRef.current ? 'help' : 'correct');
      helpedRef.current = false;
      setFeedback('correct');
      setAcceptedReason(judgement.verdict.kind === 'accepted' ? judgement.verdict.reason : null);
      sounds.playSuccess();
      solvedHoldRef.current = true;
      // 1s gruen halten, dann automatisch zur naechsten Karte
      if (advanceTimerRef.current !== undefined) window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = window.setTimeout(() => {
        advanceTimerRef.current = undefined;
        advance(false);
      }, 1000);
    } else {
      // T15: unabhängiger Fehlversuch = Lapse — zurück auf kurze Wiederholung.
      // R04: Der Eintrag entsteht erst beim expliziten Weitergehen (advance),
      // damit die Karte während der Erklärungsladung sichtbar bleibt.
      pendingWrongKeyRef.current = currentCard.key;
      helpedRef.current = false;
      setFeedback('wrong');
      setRevealed(true); // Automatically show solution on wrong move
      sounds.playBlunder();
      setLastWrongUci(playedUci);
      // Erklärung per Stockfish nachschieben: warum ist der Versuch schlecht,
      // warum ist der Erwartungszug besser? (generationsgebunden + .catch, T09)
      const gen = attemptGenRef.current;
      setExplanation(null);
      setExplanationLoading(true);
      void explainWrongMove(
        currentCard.move.fenBefore,
        playedUci,
        currentCard.move.evalBefore.bestMoveUci,
        currentCard.move.evalBefore
      )
        .then((result) => {
          if (attemptGenRef.current !== gen) return;
          setExplanation(result);
        })
        .catch(() => {
          if (attemptGenRef.current !== gen) return;
          setExplanation(null);
        })
        .finally(() => {
          if (attemptGenRef.current !== gen) return;
          setExplanationLoading(false);
        });
    }
  };

  const handleMove = (move: { from: string; to: string; promotion?: string }) => {
    // T09: während Prüfung, Intro-Einblendung, Feedback oder Playback keine
    // weiteren Versuche.
    if (!currentCard || feedback !== null || checking || introLock || playback.active) return;
    const playedUci = (move.from + move.to + (move.promotion || '')).toLowerCase();
    setLastAttempt({ from: move.from, to: move.to });
    setLastAttemptUci(playedUci);
    setChecking(true);
    const gen = attemptGenRef.current;
    judgeTrainingAttempt(
      currentCard.move.fenBefore,
      playedUci,
      currentCard.move.evalBefore.bestMoveUci,
      currentCard.move.evalBefore,
      { evaluateAfter }
    )
      .then((judgement) => {
        if (attemptGenRef.current !== gen) return; // Karte gewechselt — verwerfen
        applyJudgement(judgement, playedUci);
      })
      .catch(() => {
        // T09: kein unhandled rejection — ehrlich ohne Urteil weitermachen.
        if (attemptGenRef.current !== gen) return;
        setChecking(false);
      });
  };

  // T15: Fortschritt nur für die Karten DES aktuellen Decks entfernen —
  // andere Partien/Profile bleiben unberührt.
  const resetDeckProgress = () => {
    setStore((prev) => {
      const next: ReviewStore = { version: 1, reviews: { ...prev.reviews } };
      for (const card of cards) delete next.reviews[card.key];
      saveReviews(targetPlayer, next);
      return next;
    });
    setVoluntary(false);
    setCurrentKey(null);
    setAnsweredCount(0);
    pendingWrongKeyRef.current = null;
    setDueTick((tick) => tick + 1); // R04: Sitzung nach Reset neu aufbauen
  };

  if (cards.length === 0) {
    if (!hasSelection || hasAvailableCards) {
      return (
        <div className="training-deck-empty">
          <Target size={56} color="#81b64c" />
          <h2>{hasSelection ? 'Keine Karten für diese Fehlerarten' : 'Wähle mindestens eine Fehlerart'}</h2>
          <p>{hasSelection ? 'Aktiviere oben weitere Fehlerarten, um passende Karten zu trainieren.' : 'Setze oben einen oder mehrere Haken, um deine Trainingsrunde zusammenzustellen.'}</p>
        </div>
      );
    }
    // T18: gefiltertes Deck leer → klar benennen statt "keine Karten"
    if (motifFilter || openingFilter) {
      const filterText = [motifFilter ? MISSED_IDEA_LABELS[motifFilter] : null, openingFilter].filter(Boolean).join(' · ');
      return (
        <div className="training-deck-empty">
          <Target size={56} color="#81b64c" />
          <h2>Keine Karten für diesen Filter</h2>
          <p>Für {filterText || 'den gewählten Filter'} existiert keine eigene Trainingskarte.</p>
          <button className="btn-secondary" onClick={onClearFilter} style={{ marginTop: '10px' }}>
            <X size={14} />
            <span>Filter entfernen</span>
          </button>
        </div>
      );
    }
    return (
      <div className="training-deck-empty">
        <Target size={56} color="#81b64c" />
        <h2>Noch keine Trainingskarten</h2>
        <p>Importiere und analysiere eigene Partien mit Ungenauigkeiten, Fehlern oder Patzern, damit hier dein persönliches Fehlerdeck entsteht.</p>
      </div>
    );
  }

  if (!currentCard && sessionCards.length === 0 && sessionQuoteRef.current > 0) {
    // R04: feste Sitzungsquote konsumiert — Abschluss ist sichtbar; weiteres
    // Üben ist eine bewusste Aktion.
    return (
      <div className="training-deck-empty">
        <CheckCircle2 size={56} color="#81b64c" />
        <h2>Sitzung abgeschlossen</h2>
        <p>
          {answeredCount} von {sessionQuoteRef.current} Karten in dieser Sitzung bearbeitet. Weitere Übung startest du bewusst.
        </p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={() => { setAnsweredCount(0); setVoluntary(true); setDueTick((tick) => tick + 1); }}>
            <Play size={16} />
            Nochmal üben
          </button>
        </div>
      </div>
    );
  }

  if (!currentCard) {
    // T15: Fälligkeitslogik — "nichts fällig" ≠ fertig; nächste Wiederholung
    // benennen und freiwillige Übung anbieten.
    const nextDueText = Number.isFinite(deckStats.nextDueAt)
      ? new Date(deckStats.nextDueAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
      : null;
    return (
      <div className="training-deck-empty">
        <CheckCircle2 size={56} color="#81b64c" />
        <h2>Nichts fällig</h2>
        <p>
          {cards.length} Situationen im ausgewählten Deck — {deckStats.mastered} gemeistert.
          {nextDueText ? ` Nächste Wiederholung: ${nextDueText}.` : ' Alle Karten im 30-Tage-Rhythmus.'}
        </p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={() => { setAnsweredCount(0); setVoluntary(true); setDueTick((tick) => tick + 1); }}>
            <Play size={16} />
            Trotzdem üben
          </button>
          <button className="btn-secondary" onClick={resetDeckProgress}>
            <RotateCcw size={16} />
            Karten zurücksetzen
          </button>
        </div>
      </div>
    );
  }

  const move = currentCard.move;
  const bestMoveFrom = move.evalBefore.bestMoveUci.substring(0, 2);
  const bestArrow = revealed || feedback === 'correct' ? { from: bestMoveFrom, to: move.evalBefore.bestMoveUci.substring(2, 4) } : null;
  const playedArrow = revealed ? { from: move.from, to: move.to } : null;
  const moveNumber = move.moveNumber;

  // Während der Wiedergabe zeigt das Brett die Widerlegungslinie statt der Ausgangsstellung
  const showPlayback = feedback === 'wrong' && playback.active;
  const displayFen = showPlayback ? playback.fen : boardFen;
  const displayLastBase = showPlayback ? playback.lastMove : (lastAttempt || contextMove);
  // Gruene Erfolgsmarkierung (Badge + grüner Pfeil) auf dem geloesten Zug
  const displayLastMove = feedback === 'correct' && lastAttempt
    ? { ...lastAttempt, quality: 'best' as const }
    : displayLastBase;
  const moveIndex = currentCard.game.moves.findIndex((gameMove) => gameMove.ply === move.ply);
  const previousMove = moveIndex > 0 ? currentCard.game.moves[moveIndex - 1] : null;
  const captures = previousMove && !showPlayback && displayFen === previousMove.fenBefore
    ? capturedMaterial(currentCard.game.moves, moveIndex - 1)
    : showPlayback
      ? capturedMaterialAfterLine(currentCard.game.moves, moveIndex, move.fenBefore, playbackLine.slice(0, playback.ply))
      : feedback === 'correct' && lastAttemptUci && displayFen !== move.fenBefore
        ? capturedMaterialAfterLine(currentCard.game.moves, moveIndex, move.fenBefore, [lastAttemptUci])
        : capturedMaterial(currentCard.game.moves, moveIndex);
  const topColor = move.color === 'b' ? 'w' : 'b';
  const bottomColor = move.color;

  return (
      <div className="training-deck-layout">
        <div className="training-deck-board-column">
          <div className="training-deck-playerbar">
            <strong>{currentCard.game.openingName || currentCard.game.eco || 'Unbekannte Eröffnung'}</strong>
            <span>{currentCard.game.white} vs. {currentCard.game.black}</span>
          </div>
          <CapturedPieces color={topColor} pieces={topColor === 'w' ? captures.byWhite : captures.byBlack} lead={topColor === 'w' ? captures.whiteLead : captures.blackLead} />
          <Chessboard
            fen={displayFen}
            isFlipped={move.color === 'b'}
            onMove={handleMove}
            interactive={feedback === null && !checking && !introLock && !showPlayback}
            hintSquare={!showPlayback && hintVisible ? bestMoveFrom : null}
            bestMoveArrow={showPlayback ? null : bestArrow}
            mistakeMoveArrow={showPlayback ? null : playedArrow}
            lastMove={displayLastMove}
          />
          <CapturedPieces color={bottomColor} pieces={bottomColor === 'w' ? captures.byWhite : captures.byBlack} lead={bottomColor === 'w' ? captures.whiteLead : captures.blackLead} />
        </div>

        <aside className="training-deck-panel">
          <div className="training-deck-count">
            {deckStats.mastered}/{cards.length} gemeistert · {deckStats.due + deckStats.fresh} fällig
          </div>
          <div className="training-deck-meta">
            <span>Zug {moveNumber} • {move.color === 'w' ? 'Weiß' : 'Schwarz'}</span>
            <strong>{getPlayedSan(move)} · {TRAINING_QUALITY_OPTIONS.find(option => option.quality === move.quality)?.singular || 'Fehler'}</strong>
          </div>
          {move.missedOpportunity && <p className="training-missed-opportunity">Verpasste Chance · {move.missedOpportunity.kind === 'mate' ? 'Matt' : 'Materialgewinn'}</p>}
          <div className="training-deck-stats">
            <div><span>Vorher</span><strong>{formatEval(move.evalBefore.scoreCp, move.evalBefore.mate)}</strong></div>
            <div><span>Nachher</span><strong>{formatEval(move.evalAfter.scoreCp, move.evalAfter.mate)}</strong></div>
            <div><span>Verlust</span><strong>{move.winChanceDrop.toFixed(1)}%</strong></div>
          </div>

          {feedback === 'correct' && (
            <div className="training-feedback success"><CheckCircle2 size={20} /> {acceptedReason || 'Richtig.'} Nächste Wiederholung: {formatDueIn(store.reviews[currentCard.key])}.</div>
          )}
          {feedback === 'wrong' && <div className="training-feedback failure"><AlertCircle size={20} /> Noch nicht. Die Karte bleibt im Stapel und kommt später wieder.</div>}
          {feedback === 'uncertain' && <div className="training-feedback uncertain"><AlertCircle size={20} /> {acceptedReason || 'Engine-Bewertung gerade nicht verfügbar.'} Der Versuch wird nicht gewertet.</div>}

          {feedback === 'wrong' && (
            <div className="training-explanation">
              {explanationLoading && !explanation && <div className="te-loading"><Shuffle size={14} className="te-spinner" /> Engine analysiert deinen Versuch …</div>}
              {explanation && (
                <>
                  <div className="te-title">Warum ist {explanation.playedSan} ein Fehler?</div>
                  <ul className="te-list te-wrong">
                    {explanation.wrongReasons.map((reason, i) => <li key={i}>{reason}</li>)}
                  </ul>
                  <div className="te-title te-best-title">Warum ist {explanation.bestSan} besser?</div>
                  <ul className="te-list te-best">
                    {explanation.bestReasons.map((reason, i) => <li key={i}>{reason}</li>)}
                  </ul>
                  {explanation.bestLineSan.length > 0 && (
                    <div className="te-line"><span>Beste Fortsetzung</span> {explanation.bestLineSan.join(' ')}</div>
                  )}
                  {explanation.refutationLineUci.length > 0 && (
                    <div className="te-playback-row">
                      {!playback.playing && (
                        <button className="btn-secondary te-playback-btn" onClick={playback.start}>
                          {playback.finished ? <RotateCcw size={14} /> : <Play size={14} />}
                          <span>{playback.finished ? 'Ablauf erneut zeigen' : `Ablauf zeigen (${1 + explanation.refutationLineUci.length} Halbzüge)`}</span>
                        </button>
                      )}
                      {playback.active && (
                        <button className="btn-secondary te-playback-btn" onClick={playback.reset}>
                          <Undo2 size={14} />
                          <span>Zurück zur Stellung</span>
                        </button>
                      )}
                      <span className="te-playback-note">
                        {playback.playing ? 'Ablauf läuft …' : playback.finished ? 'Endstellung nach deinem Versuch' : 'Dein Versuch + Widerlegung'}
                      </span>
                    </div>
                  )}
                </>
              )}
              {!explanationLoading && !explanation && (
                <div className="te-loading">Erklärung nicht verfügbar — Engine im Hintergrund nicht erreichbar.</div>
              )}
            </div>
          )}

          <div className="training-deck-actions">
            <button className="btn-secondary" onClick={() => {
              // R04: Hilfsflag in derselben zugänglichen Aktion wie die Anzeige —
              // Tastatur-Aktivierung (Enter/Space) feuert nur click.
              helpedRef.current = true; // T15: Hinweis = unterstützte Antwort
              setHintVisible(true);
            }} disabled={hintVisible || feedback !== null}>
              <Lightbulb size={16} /> Beste Figur markieren
            </button>
            <button className="btn-secondary" onClick={() => {
              setRevealed((visible) => !visible);
              helpedRef.current = true; // T15: Lösung zeigen = unterstützte Antwort
            }} disabled={feedback !== null}>
              <Eye size={16} /> {revealed ? 'Lösung ausblenden' : 'Lösung zeigen'}
            </button>
            {(feedback === 'wrong' || feedback === 'uncertain') && <button className="btn-primary" onClick={() => advance(true)}>Nächste Karte</button>}
            {feedback === 'correct' && <button className="btn-primary" onClick={() => advance(false)}>Nächste Karte</button>}
          </div>
        </aside>
      </div>
  );
};
