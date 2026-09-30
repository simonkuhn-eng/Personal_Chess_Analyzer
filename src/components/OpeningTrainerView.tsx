import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Crown, Lightbulb, RotateCcw, Sparkles, Swords, XCircle } from 'lucide-react';
import { Chess, Move, Square } from 'chess.js';
import { ReviewOutcome, ReviewStore, applyReview, formatDueIn, loadReviews, saveReviews } from '../utils/reviews';
import { Chessboard } from './Chessboard';
import { EvalBar } from './EvalBar';
import { Deviation, RepertoireLine, REPERTOIRE_LINES } from '../data/repertoire';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FREE_PLAY_DEPTH = 12;
/** Tiefe der Dauerbewertung für den Balken (schneller als die Partie-Analyse). */
const EVAL_BAR_DEPTH = 12;
const MASTERY_TARGET = 3;
const MASTERY_STORAGE_KEY = 'opening-mastery-v1';
/** Kleine Pause, damit Computerzüge nicht instant wirken. */
const OPPONENT_DELAY_MS = 550;
const FREE_PLAY_DELAY_MS = 450;
const FIRST_MOVE_DELAY_MS = 650;

type Mode = 'abweichungen' | 'frei';
type HintLevel = 0 | 1 | 2;

/**
 * chess.js 1.4.0 wirft bei illegalen Zügen eine Exception (statt null zu liefern).
 * Diese Hülle fängt jeden Fehler ab und liefert immer ein kontrollierbares Resultat.
 */
function applyUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({
      from: uci.substring(0, 2) as Square,
      to: uci.substring(2, 4) as Square,
      promotion: uci[4],
    });
  } catch {
    return null;
  }
}

function sanForUci(fen: string, uci: string) {
  try {
    const chess = new Chess(fen);
    return applyUci(chess, uci)?.san || uci;
  } catch {
    return uci;
  }
}

function safeFen(chess: Chess) {
  try {
    return chess.fen();
  } catch {
    return START_FEN;
  }
}

function loadMastery(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(MASTERY_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    // T11: Persistierte Zahlen validieren — kaputte Werte (z. B. negative oder
    // nicht-numerische Zähler) würden `'●'.repeat(count)` crashen lassen.
    const clean: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof key !== 'string' || key.length === 0) continue;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MASTERY_TARGET) continue;
      clean[key] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

function saveMastery(data: Record<string, number>) {
  try {
    localStorage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* Speicher nicht verfügbar — Training funktioniert trotzdem */
  }
}

function masteryKey(line: RepertoireLine, dev: Deviation) {
  return `${line.id}:${dev.atPly}:${dev.uci}`;
}

interface OpeningTrainerViewProps {
  /** T15: Reviews werden pro Profil gespeichert (gleicher Namespace wie Deck/Modal). */
  targetPlayer: string;
}

export const OpeningTrainerView: React.FC<OpeningTrainerViewProps> = ({ targetPlayer }) => {
  const [line, setLine] = useState<RepertoireLine>(REPERTOIRE_LINES[0]);
  const [mode, setMode] = useState<Mode>('abweichungen');
  const [fen, setFen] = useState(START_FEN);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | 'complete' | 'gameover' | null>(null);
  const [hintLevel, setHintLevel] = useState<HintLevel>(0);
  // Skriptierte Rest-Folge (Abweichungen). queue[0] ist der erwartete nächste Zug.
  const [queue, setQueue] = useState<string[]>([]);
  const [devNote, setDevNote] = useState<Deviation | null>(null);
  const [madeMistake, setMadeMistake] = useState(false);
  const [mastery, setMastery] = useState<Record<string, number>>(() => loadMastery());
  // T15: Trainer-Zweige schreiben in dieselbe Review-Persistenz wie Deck/Modal
  // (eigene Key-Form lineId:ply:uci) — Lernfortschritt bleibt profilgebunden.
  const [reviews, setReviews] = useState<ReviewStore>(() => loadReviews(targetPlayer));
  const recordReview = useCallback((key: string, outcome: ReviewOutcome) => {
    setReviews((prev) => {
      const next: ReviewStore = { version: 1, reviews: { ...prev.reviews } };
      applyReview(next, key, outcome);
      saveReviews(targetPlayer, next);
      return next;
    });
  }, [targetPlayer]);

  useEffect(() => {
    setReviews(loadReviews(targetPlayer));
  }, [targetPlayer]);
  // Freies Spiel
  const [engineThinking, setEngineThinking] = useState(false);
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [evalMate, setEvalMate] = useState<number | undefined>(undefined);
  const [gameOverText, setGameOverText] = useState<string | null>(null);
  // T11: Länge des AKTUELLEN Plans (Hauptlinie oder nach Abweichung deren
  // Fortsetzung) — der Fortschrittsbalken vergleicht nicht mehr die variable
  // Zweiglänge mit der festen Hauptlinienlänge.
  const [planTotal, setPlanTotal] = useState(0);
  // T10: Neustart-Zähler fürs Freispiel — "Neue Partie starten" muss den
  // Auto-Start-Effekt erneut auslösen (der hängt nicht an Modus/Linie).
  const [freePlayRestartGen, setFreePlayRestartGen] = useState(0);
  // T11: Hinweise verhindern den unabhängigen Meisterschaftspunkt.
  const usedHintRef = useRef(false);

  const chessRef = useRef<Chess>(new Chess());
  const busyRef = useRef(false);
  const boardGenRef = useRef(0);
  const evalGenRef = useRef(0);
  const delayTimerRef = useRef<number | null>(null);

  /** Verzögerter Aufruf — wird bei Linienwechsel/Neustart zuverlässig abgebrochen. */
  const scheduleDelay = useCallback((fn: () => void, ms: number) => {
    if (delayTimerRef.current !== null) window.clearTimeout(delayTimerRef.current);
    const gen = boardGenRef.current;
    delayTimerRef.current = window.setTimeout(() => {
      delayTimerRef.current = null;
      if (gen !== boardGenRef.current) return; // Partie wurde inzwischen neu gestartet
      fn();
    }, ms);
  }, []);

  const clearDelay = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  }, []);

  // Aufräumen beim Verlassen der View: laufende Engine-Jobs invalidieren (T10).
  useEffect(() => {
    return () => {
      clearDelay();
      boardGenRef.current += 1;
    };
  }, [clearDelay]);

  const isUserTurn = useMemo(() => {
    try {
      return chessRef.current.turn() === line.color;
    } catch {
      return false;
    }
    // fen als Abhängigkeit: Zustand ändert sich nur mit dem FEN.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, line.color]);

  const expectedMove = isUserTurn && queue.length > 0 && mode !== 'frei' ? queue[0] : null;
  // T11: Fortschritt gegen den AKTUELLEN Plan (Hauptlinienlänge oder, nach
  // Injection, die Zweigfortsetzung) — monoton 0–100 pro Runde.
  const progress =
    mode === 'frei' || planTotal === 0
      ? 0
      : Math.max(0, Math.min(100, Math.round(((planTotal - queue.length) / planTotal) * 100)));

  // T11: Spoiler-freie Zugliste — NUR bereits gespielte Züge (chess.js
  // history() liefert SAN). Die zukünftigen Queue-Züge (die Lösung) stehen
  // nicht mehr sichtbar im DOM; nach Abschluss ist die Queue leer.
  const activeSequenceSans = useMemo(() => {
    try {
      return chessRef.current.history();
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, mode]);

  const deviationsAt = useCallback(
    (ply: number) => (mode === 'abweichungen' ? line.deviations.filter((d) => d.atPly === ply) : []),
    [line, mode],
  );

  const bumpMastery = useCallback((key: string) => {
    setMastery((prev) => {
      const next = { ...prev, [key]: Math.min(MASTERY_TARGET, (prev[key] || 0) + 1) };
      saveMastery(next);
      return next;
    });
    // T15: unabhängige richtige Antwort (ohne Hinweis) verlängert das Intervall.
    recordReview(key, 'correct');
  }, [recordReview]);

  const resetMastery = useCallback((key: string) => {
    setMastery((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev, [key]: 0 };
      saveMastery(next);
      return next;
    });
    // T15: unabhängiger Fehlversuch = Lapse — zurück auf kurze Wiederholung.
    recordReview(key, 'wrong');
  }, [recordReview]);

  /** Wählt die Abweichung mit der niedrigsten Meisterschaft (kleine Wiederholungslogik). */
  const pickDeviation = useCallback(
    (candidates: Deviation[]) => {
      const unmastered = candidates.filter((d) => (mastery[masteryKey(line, d)] || 0) < MASTERY_TARGET);
      const pool = unmastered.length > 0 ? unmastered : candidates;
      const best = Math.min(...pool.map((d) => mastery[masteryKey(line, d)] || 0));
      const tied = pool.filter((d) => (mastery[masteryKey(line, d)] || 0) === best);
      return tied[Math.floor(Math.random() * tied.length)];
    },
    [line, mastery],
  );

  /** Spielt alle skriptierten Gegner-Züge bis der Nutzer wieder am Zug ist. */
  const advanceScript = useCallback(
    (chess: Chess, remaining: string[]) => {
      let rest = [...remaining];
      let opponentMove: { from: string; to: string } | null = null;
      let injected: Deviation | null = null;

      // Prüft, ob ein skriptierter Zug in der AKTUELLEN Stellung legal ist.
      const isLegalHere = (uci: string): boolean => {
        try {
          const probe = new Chess(chess.fen());
          return applyUci(probe, uci) !== null;
        } catch {
          return false;
        }
      };

      while (rest.length > 0 && chess.turn() !== line.color) {
        const ply = chess.history().length;
        // Injection NUR in der unverfälschten Hauptlinie (depth-1-Design):
        // Jede Abweichung ist gegen die Hauptlinien-Stellung bei atPly definiert.
        // Nach einer früheren Abweichung wäre ein späterer Zweig ein illegaler/
        // unsinniger Transplantat (z. B. Sc3, obwohl der Springer schon dort steht).
        // Deshalb: Die gespielte Historie muss exakt dem Hauptlinien-Präfix entsprechen.
        const playedUci = chess
          .history({ verbose: true })
          .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`);
        const onMainLine =
          ply <= line.mainMoves.length &&
          line.mainMoves.slice(0, ply).every((u, i) => playedUci[i] === u);
        const candidates = onMainLine ? deviationsAt(ply).filter((d) => isLegalHere(d.uci)) : [];
        const allMastered = candidates.every((d) => (mastery[masteryKey(line, d)] || 0) >= MASTERY_TARGET);
        const shouldInject = candidates.length > 0 && (!allMastered || Math.random() < 0.3);

        let uci: string;
        if (shouldInject) {
          const dev = pickDeviation(candidates);
          uci = dev.uci;
          rest = [...dev.continuation];
          injected = dev;
        } else {
          uci = rest[0];
          rest = rest.slice(1);
        }

        const move = applyUci(chess, uci);
        if (!move) {
          // Sicherheitsnetz: skriptierter Zug trotzdem illegal -> Runde sauber
          // beenden statt das Brett einzufrieren.
          console.warn(`[Trainer] Skriptierter Zug nicht möglich: ${uci} (ply ${ply})`);
          return { rest: [], opponentMove, injected, complete: true };
        }
        opponentMove = { from: move.from, to: move.to };
      }

      const complete = rest.length === 0 && chess.turn() === line.color;
      return { rest, opponentMove, injected, complete };
    },
    [line.color, deviationsAt, mastery, pickDeviation],
  );

  const startLine = useCallback(
    (opening: RepertoireLine) => {
      clearDelay();
      const chess = new Chess();
      chessRef.current = chess;
      busyRef.current = false;
      boardGenRef.current += 1; // laufende Engine-Antworten der alten Partie verwerfen
      setEngineThinking(false);
      setGameOverText(null);
      setHintLevel(0);
      usedHintRef.current = false; // T11: neue Runde → Hinweise zurücksetzen

      if (mode === 'frei') {
        // T10: Freies Spiel startet AB DER REPERTOIRE-TABIYA, nicht bei Zug 1 —
        // "Slawisch gegen 1.d4" beginnt garantiert in einer slawischen Stellung
        // statt mit Stockfish-Wahlzug (der auch 1.e4 spielen dürfte).
        for (const uci of opening.mainMoves) {
          const move = applyUci(chess, uci);
          if (!move) break; // defekte Linie: bei der erreichten Stellung bleiben
        }
        const history = chess.history({ verbose: true });
        const last = history[history.length - 1];
        setQueue([]);
        setPlanTotal(0);
        setFen(safeFen(chess));
        setLastMove(last ? { from: last.from, to: last.to } : null);
        setDevNote(null);
        setFeedback(null);
        setMadeMistake(false);
        // T10: Neue-Partie-Button löst den Auto-Start-Effekt aus, der bei
        // Schwarz die weißen Startzüge der Engine plant.
        setFreePlayRestartGen((gen) => gen + 1);
        return;
      }

      let remaining = [...opening.mainMoves];
      // Wenn der Nutzer Schwarz ist, spielt der Gegner zuerst.
      const advanced = advanceScript(chess, remaining);
      remaining = advanced.rest;

      setPlanTotal(advanced.injected
        ? chess.history().length + remaining.length
        : opening.mainMoves.length);
      setQueue(remaining);
      setFen(safeFen(chess));
      setLastMove(advanced.opponentMove);
      setDevNote(advanced.injected);
      setFeedback(advanced.complete ? 'complete' : null);
      setMadeMistake(false);
    },
    [mode, advanceScript, clearDelay],
  );

  // Startet die Linie neu, wenn Linie oder Modus wechselt.
  useEffect(() => {
    startLine(line);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, mode]);

  // ---- Dauerbewertung für den Eval-Balken (beide Modi). ----
  useEffect(() => {
    const gen = ++evalGenRef.current;
    const timer = window.setTimeout(async () => {
      const api = window.electronAPI;
      if (!api) return;
      try {
        const ev = await api.engine.evaluateFen(fen, EVAL_BAR_DEPTH);
        if (gen === evalGenRef.current) {
          // T03: mate nicht verwerfen — EvalBar zeigt M-N bzw. '#' korrekt
          setEvalCp(ev.scoreCp);
          setEvalMate(ev.mate);
        }
      } catch {
        /* Engine nicht verfügbar — Balken bleibt neutral */
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [fen]);

  const checkGameOver = useCallback((chess: Chess): string | null => {
    if (!chess.isGameOver()) return null;
    if (chess.isCheckmate()) {
      const winner = chess.turn() === 'w' ? 'Schwarz' : 'Weiß';
      return `Schachmatt — ${winner} gewinnt!`;
    }
    if (chess.isStalemate()) return 'Patt — Remis.';
    if (chess.isInsufficientMaterial()) return 'Remis (unzureichendes Material).';
    if (chess.isThreefoldRepetition()) return 'Remis (dreifache Stellungswiederholung).';
    return 'Remis.';
  }, []);

  /** Ein Freispiel-Zug der Engine (Stockfish) — ein einzelner Versuch. */
  const engineMove = useCallback(async () => {
    const api = window.electronAPI;
    const chess = chessRef.current;
    const gen = boardGenRef.current;
    if (!api || busyRef.current || chess.isGameOver() || chess.turn() === line.color) return;

    busyRef.current = true;
    setEngineThinking(true);
    try {
      const evaluation = await api.engine.evaluateFen(safeFen(chess), FREE_PLAY_DEPTH);
      if (gen !== boardGenRef.current) return; // Partie wurde inzwischen neu gestartet
      setEvalCp(evaluation.scoreCp);
      setEvalMate(evaluation.mate);
      if (evaluation.bestMoveUci && evaluation.bestMoveUci.length >= 4) {
        const move = applyUci(chess, evaluation.bestMoveUci);
        if (move) {
          setLastMove({ from: move.from, to: move.to });
          setFen(safeFen(chess));
        }
      }
      setGameOverText(checkGameOver(chess));
    } catch {
      if (gen === boardGenRef.current) setGameOverText('Engine nicht verfügbar — Freies Spiel beendet.');
    } finally {
      // T10: Busyflags nur aufräumen, wenn diese Generation noch aktuell ist —
      // sonst löscht ein alter Job das "denkt..." der NEUEN Partie weg.
      if (gen === boardGenRef.current) {
        busyRef.current = false;
        setEngineThinking(false);
      }
    }
  }, [line.color, checkGameOver]);

  /**
   * Engine-Zug mit Wiederherstellung: Liefert die Engine keinen Zug (Crash,
   * Timeout, leerer Bestmove), wird max. 2× erneut versucht, danach wird die
   * Partie sauber beendet statt das Brett einzufrieren.
   * T10: `onDone` feuert EINMAL, wenn die Kette definitiv endet (Zug kam an,
   * Partie vorbei ODER endgültig gescheitert) — NICHT beim bloßen geplanten
   * Retry. So meldet das Finale den Zweigabschluss nicht zu früh.
   */
  const engineRetryRef = useRef(0);

  const runEngineTurn = useCallback(async (onDone?: (finished: boolean) => void): Promise<void> => {
    const gen = boardGenRef.current;
    await engineMove();
    if (gen !== boardGenRef.current) {
      onDone?.(false); // Partie neu gestartet — Finale verwerfen
      return;
    }
    const chess = chessRef.current;
    if (chess.isGameOver() || chess.turn() === line.color) {
      engineRetryRef.current = 0; // Zug kam an oder Partie vorbei
      onDone?.(true);
      return;
    }
    if (engineRetryRef.current < 2) {
      engineRetryRef.current += 1;
      scheduleDelay(() => void runEngineTurn(onDone), 800);
      return; // NOCH nicht fertig — onDone bleibt aus
    }
    engineRetryRef.current = 0;
    setGameOverText('Die Engine antwortet nicht mehr — Freies Spiel beendet.');
    setEngineThinking(false);
    busyRef.current = false;
    onDone?.(true);
  }, [engineMove, line.color, scheduleDelay]);

  /**
   * Abschluss-Antwort: Endet das Skript mit einem USER-Zug (Hauptlinie oder
   * Continuation), schuldet der Gegner noch eine natürliche Antwort — diese
   * übernimmt Stockfish, DANACH kommt "Zweig abgeschlossen". Liefert die
   * Engine nicht, wird der Abschluss trotzdem sauber erreicht (T10) — nur
   * eben ohne Gegenschlusszug.
   */
  const playEngineFinale = useCallback(() => {
    const gen = boardGenRef.current;
    runEngineTurn((finished) => {
      if (!finished || gen !== boardGenRef.current) return;
      // T11: auch hier gilt — Hinweise verhindern den Meisterschaftspunkt.
      if (devNote && !madeMistake) {
        // T15: mit Hinweis nur kurze Wiederholung, ohne Hinweis Intervall +1.
        if (usedHintRef.current) recordReview(masteryKey(line, devNote), 'help');
        else bumpMastery(masteryKey(line, devNote));
      }
      setFeedback('complete');
    });
  }, [runEngineTurn, devNote, madeMistake, line, bumpMastery, recordReview]);

  // Freies Spiel: Engine startet (bzw. zieht bei Schwarz zuerst) — mit Pause.
  // T10: freePlayRestartGen löst den Effekt auch beim "Neue Partie"-Button aus.
  useEffect(() => {
    if (mode === 'frei') {
      scheduleDelay(() => void runEngineTurn(), FIRST_MOVE_DELAY_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, line, freePlayRestartGen, runEngineTurn]);

  const handleMove = (move: { from: string; to: string; promotion?: string }) => {
    const chess = chessRef.current;

    // ---- Freies Spiel: jeder legale Zug ist erlaubt, Stockfish antwortet (mit Pause). ----
    if (mode === 'frei') {
      if (!isUserTurn || engineThinking || gameOverText) return;
      const played = applyUci(chess, move.from + move.to + (move.promotion || ''));
      if (!played) return;
      setLastMove({ from: played.from, to: played.to });
      setFen(safeFen(chess));
      setGameOverText(checkGameOver(chess));
      if (!chess.isGameOver()) {
        setEngineThinking(true); // blockiert sofort weiteren Input
        engineRetryRef.current = 0;
        scheduleDelay(() => void runEngineTurn(), FREE_PLAY_DELAY_MS);
      }
      return;
    }

    // ---- Abweichungsmodus: skriptierte Folge. ----
    if (!expectedMove || feedback === 'complete' || feedback === 'gameover') return;

    const playedUci = move.from + move.to + (move.promotion || '');
    // T07: vollständiger UCI-Vergleich inklusive Umwandlungsfigur — im
    // Repertoire heißt eine falsche Figur ebenfalls "nicht die vorbereitete
    // Fortsetzung" (kein Schachfehler-Urteil, aber auch kein Punkt).
    if (playedUci !== expectedMove) {
      setFeedback('wrong');
      setMadeMistake(true);
      if (devNote) resetMastery(masteryKey(line, devNote));
      return;
    }

    const played = applyUci(chess, expectedMove);
    if (!played) {
      // Sicherheitsnetz: erwarteter Zug in dieser Stellung nicht spielbar
      // (sollte durch den Injection-Legality-Filter praktisch ausgeschlossen sein).
      console.warn(`[Trainer] Erwarteter Zug nicht spielbar: ${expectedMove}`);
      setQueue([]);
      setFeedback('complete');
      return;
    }

    const remaining = queue.slice(1);
    setHintLevel(0);
    setLastMove({ from: played.from, to: played.to });
    setQueue(remaining);
    setFen(safeFen(chess));

    const opponentToMove = remaining.length > 0 && chess.turn() !== line.color;

    if (opponentToMove) {
      setFeedback('correct');
      scheduleDelay(() => {
        const advanced = advanceScript(chess, remaining);
        if (advanced.injected) {
          setDevNote(advanced.injected);
          setMadeMistake(false);
          // T11: Planlänge auf die Zweigfortsetzung umstellen — der Balken
          // misst ab jetzt gegen den aktiven Zweig.
          setPlanTotal(chess.history().length + advanced.rest.length);
        }
        setLastMove(advanced.opponentMove);
        setQueue(advanced.rest);
        setFen(safeFen(chess));
        // T11: Hinweis-Nutzung verhindert den unabhängigen Meisterschaftspunkt.
        if (advanced.complete && devNote && !madeMistake) {
          // T15: mit Hinweis nur kurze Wiederholung, ohne Hinweis Intervall +1.
          if (usedHintRef.current) recordReview(masteryKey(line, devNote), 'help');
          else bumpMastery(masteryKey(line, devNote));
        }
        setFeedback(advanced.complete ? 'complete' : 'correct');
      }, OPPONENT_DELAY_MS);
    } else {
      const queueEmpty = remaining.length === 0;
      if (queueEmpty && chess.turn() !== line.color) {
        // Skript zu Ende, aber der Gegner ist noch am Zug: Stockfish spielt die
        // natürliche Schlussantwort, dann "Zweig abgeschlossen" (T10: auch
        // ohne Engine sauber abgeschlossen, nur ohne Schlusszug).
        setQueue([]);
        setFeedback('correct');
        scheduleDelay(() => void playEngineFinale(), OPPONENT_DELAY_MS);
      } else {
        const complete = queueEmpty;
        if (complete && devNote && !madeMistake) {
          // T15: mit Hinweis nur kurze Wiederholung, ohne Hinweis Intervall +1.
          if (usedHintRef.current) recordReview(masteryKey(line, devNote), 'help');
          else bumpMastery(masteryKey(line, devNote));
        }
        setFeedback(complete ? 'complete' : 'correct');
      }
    }
  };

  const expectedSource = expectedMove?.substring(0, 2) || null;
  const expectedTarget = expectedMove?.substring(2, 4) || null;

  const lineMasterySummary = useMemo(() => {
    const total = line.deviations.length;
    const done = line.deviations.filter((d) => (mastery[masteryKey(line, d)] || 0) >= MASTERY_TARGET).length;
    return { total, done };
  }, [line, mastery]);

  const modeLabel: Record<Mode, string> = {
    abweichungen: 'Abweichungen',
    frei: 'Freies Spiel',
  };

  return (
    <div className="opening-trainer-view">
      <div className="opening-trainer-header">
        <div>
          <h2><BookOpen size={21} /> Repertoire-Trainer</h2>
          <p>Deine drei Aufbauten — mit echten gegnerischen Abweichungen und Freiem Spiel gegen Stockfish.</p>
        </div>
      </div>

      <div className="opening-trainer-selectors">
        <div className="opening-mode-toggle">
          {(Object.keys(modeLabel) as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
              {m === 'frei' ? <Swords size={14} /> : <Sparkles size={14} />}
              <span>{modeLabel[m]}</span>
            </button>
          ))}
        </div>
        <div className="opening-line-buttons">
          {REPERTOIRE_LINES.map((opening) => {
            const summary = {
              total: opening.deviations.length,
              done: opening.deviations.filter((d) => (mastery[masteryKey(opening, d)] || 0) >= MASTERY_TARGET).length,
            };
            return (
              <button key={opening.id} className={line.id === opening.id ? 'selected' : ''} onClick={() => setLine(opening)}>
                <strong>
                  {opening.name}{opening.color === 'w' ? ' (Weiß)' : ' (Schwarz)'}
                  {summary.done === summary.total && summary.total > 0 && <Crown size={13} style={{ marginLeft: 6, color: 'var(--chess-green)' }} />}
                </strong>
                <span>{opening.description}</span>
                {summary.total > 0 && (
                  <span className="opening-mastery-chip">
                    {summary.done}/{summary.total} Abweichungen gemeistert
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="opening-trainer-layout">
        <div className="opening-board-column">
          <div className="opening-trainer-playerbar">
            <strong>{line.name}</strong>
            <span>{mode === 'frei' ? `Freies Spiel ab ${line.name}-Stellung · Stockfish spielt den Gegner` : `${modeLabel[mode]} · ${line.color === 'w' ? 'Du spielst Weiß' : 'Du spielst Schwarz'}`}</span>
          </div>
          <div className="opening-board-stage">
            <EvalBar scoreCp={evalCp ?? 0} mate={evalMate} isFlipped={line.color === 'b'} />
            <Chessboard
              fen={fen}
              isFlipped={line.color === 'b'}
              lastMove={lastMove}
              hintSquare={hintLevel >= 1 ? expectedSource : null}
              hintTargetSquare={hintLevel >= 2 ? expectedTarget : null}
              onMove={handleMove}
              interactive={isUserTurn && feedback !== 'complete' && feedback !== 'gameover' && !engineThinking && !gameOverText}
            />
          </div>
          <div className="opening-progress"><span style={{ width: `${progress}%` }} /></div>
        </div>

        <aside className="opening-trainer-panel">
          <div className="opening-trainer-status">
            <span>Variante · Modus</span>
            <strong>{line.name} · {modeLabel[mode]}</strong>
          </div>

          {mode === 'frei' && engineThinking && (
            <div className="opening-eval-line">Stockfish denkt...</div>
          )}
          {mode === 'frei' && gameOverText && (
            <div className="opening-feedback correct"><CheckCircle2 size={18} /> {gameOverText}</div>
          )}

          {mode === 'abweichungen' && (
            <div className="opening-mastery-list">
              <span>Abweichungs-Training ({lineMasterySummary.done}/{lineMasterySummary.total} gemeistert, {MASTERY_TARGET}× fehlerfrei je Zweig)</span>
              {line.deviations.map((dev) => {
                const count = mastery[masteryKey(line, dev)] || 0;
                const review = reviews.reviews[masteryKey(line, dev)];
                return (
                  <div key={`${dev.atPly}-${dev.uci}`} className={count >= MASTERY_TARGET ? 'mastered' : ''}>
                    <span className="opening-mastery-name">{dev.eco}</span>
                    <span className="opening-mastery-dots">{'●'.repeat(count)}{'○'.repeat(MASTERY_TARGET - count)}</span>
                    {/* T15: nächste Wiederholung sichtbar machen. */}
                    <span style={{ color: '#a8a6a0', fontSize: 11, marginLeft: 'auto' }}>{review ? formatDueIn(review) : 'neu'}</span>
                  </div>
                );
              })}
            </div>
          )}

          {devNote && mode !== 'frei' && (
            <div className="opening-dev-note">
              <span className="opening-dev-note-eco">{devNote.eco}</span>
              {devNote.note}
            </div>
          )}

          {feedback === 'wrong' && mode !== 'frei' && (
            <div className="opening-feedback wrong"><XCircle size={18} /> Nicht die vorbereitete Fortsetzung. Versuche es erneut.</div>
          )}
          {feedback === 'correct' && mode !== 'frei' && (
            <div className="opening-feedback correct"><CheckCircle2 size={18} /> Richtig. Der Gegner antwortet, dann bist du wieder dran.</div>
          )}
          {feedback === 'complete' && mode !== 'frei' && (
            <div className="opening-feedback correct">
              {/* T11: Der Abschluss zeigt die TATSÄCHLICH erreichte Stellung:
                  bei Abweichung deren ECO-Name, sonst die Hauptlinien-Tabiya. */}
              <CheckCircle2 size={18} /> Zweig abgeschlossen{devNote ? `: ${devNote.eco}` : ''}. {devNote ? '' : line.tabiya}
            </div>
          )}

          {isUserTurn && expectedMove && feedback !== 'complete' && (
            <div className="opening-next-move">
              <span>
                {hintLevel >= 2 ? 'Korrekter Zug' : hintLevel === 1 ? 'Figur ist markiert' : 'Dein Zug'}
              </span>
              <strong>
                {hintLevel >= 2 ? sanForUci(fen, expectedMove) : hintLevel === 1 ? 'Zieh die markierte Figur richtig' : 'Finde ihn selbst oder nutze die Hinweise'}
              </strong>
            </div>
          )}
          {mode !== 'frei' && (
            <div className="opening-hint-buttons">
              {/* T11: Hinweise verhindern den unabhängigen Meisterschaftspunkt. */}
              <button
                className="btn-secondary"
                onClick={() => { usedHintRef.current = true; setHintLevel((lvl) => (lvl >= 1 ? lvl : 1)); }}
                disabled={!isUserTurn || hintLevel >= 1 || feedback === 'complete' || !expectedMove}
              >
                <Lightbulb size={16} /> {hintLevel >= 1 ? `Figur ${expectedSource} markiert` : 'Hinweis: Figur markieren'}
              </button>
              <button
                className="btn-secondary"
                onClick={() => { usedHintRef.current = true; setHintLevel(2); }}
                disabled={!isUserTurn || hintLevel >= 2 || feedback === 'complete' || !expectedMove}
              >
                <Lightbulb size={16} /> Korrekten Zug zeigen
              </button>
            </div>
          )}
          <button className="btn-secondary" onClick={() => startLine(line)}>
            <RotateCcw size={16} /> {mode === 'frei' ? 'Neue Partie starten' : 'Neue Runde starten'}
          </button>

          <div className="opening-move-list">
            {/* T11: nur gespielte Züge — alle Einträge sind "played". */}
            {activeSequenceSans.map((san, index) => (
              <span key={`${san}-${index}`} className="played">
                {index % 2 === 0 ? `${Math.floor(index / 2) + 1}.` : ''} {san}
              </span>
            ))}
          </div>

          {mode !== 'frei' && (
            <div className="opening-move-list">
              <span style={{ color: 'var(--text-secondary)' }}>Dein Plan</span>
              {line.plan.map((step) => <span key={step}>• {step}</span>)}
            </div>
          )}
          {mode === 'abweichungen' && (
            <div className="opening-trainer-note">
              Der Gegner weicht an Verzweigungspunkten zufällig ab — bevorzugt die Zweige, die du noch nicht gemeistert hast.
              „Neue Runde starten" zieht eine neue Zufallsabweichung. {MASTERY_TARGET}× fehlerfrei OHNE Hinweise zählt zur Meisterschaft.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
