import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { ArrowRight, BookOpen, CheckCircle2, Lightbulb, RotateCcw, Search, Shuffle, Star, Swords } from 'lucide-react';
import { Chessboard } from './Chessboard';
import { EvalBar } from './EvalBar';
import { applyReview, formatDueIn, isMastered, loadReviews, saveReviews, type ReviewOutcome } from '../utils/reviews';
import {
  advanceOpeningOpponent, chooseOpeningBranch, getOpeningRepertoire, loadRepertoireFavorites,
  loadOpeningScope, openingOwnMoveCount, playOpeningMove, saveOpeningScope, saveRepertoireFavorites, searchOpeningRepertoires,
  type OpeningBranch, type OpeningRepertoire,
} from '../utils/openingTraining';

const START_FEN = new Chess().fen();
type Mode = 'lernen' | 'abfragen';

export const OpeningTrainerView: React.FC<{ targetPlayer: string }> = props => (
  <RepertoireView key={props.targetPlayer.trim().toLowerCase()} {...props} />
);

const RepertoireView: React.FC<{ targetPlayer: string }> = ({ targetPlayer }) => {
  const [favorites, setFavorites] = useState(() => loadRepertoireFavorites(targetPlayer));
  const [activeId, setActiveId] = useState(() => loadRepertoireFavorites(targetPlayer)[0] || '');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [reviews, setReviews] = useState(() => loadReviews(targetPlayer));
  const [mixed, setMixed] = useState(false);
  const seenByFamily = useRef<Record<string, string[]>>({});
  const active = getOpeningRepertoire(activeId);
  const discover = useMemo(() => searchOpeningRepertoires(query).filter(item => !favorites.includes(item.id)), [query, favorites]);
  const recordReview = (branch: OpeningBranch, outcome: ReviewOutcome) => {
    setReviews(previous => {
      const next = { version: 1 as const, reviews: { ...previous.reviews } };
      applyReview(next, branch.reviewKey, outcome);
      saveReviews(targetPlayer, next);
      return next;
    });
  };
  const toggleFavorite = (repertoire: OpeningRepertoire) => {
    const next = favorites.includes(repertoire.id) ? favorites.filter(id => id !== repertoire.id) : [...favorites, repertoire.id];
    if (!saveRepertoireFavorites(targetPlayer, next)) { setError('Die Auswahl konnte nicht gespeichert werden.'); return; }
    setFavorites(next);
    setError(null);
    if (!next.includes(activeId)) setActiveId(next[0] || '');
    if (next.includes(repertoire.id)) setActiveId(repertoire.id);
    setMixed(false);
  };
  const nextMixedFamily = () => {
    const pool = favorites.filter(id => {
      const item = getOpeningRepertoire(id);
      return id !== activeId && item && loadOpeningScope(targetPlayer, item).length > 0;
    });
    if (mixed && pool.length) { setActiveId(pool[Math.floor(Math.random() * pool.length)]); return true; }
    return false;
  };
  return <div className="opening-trainer-view">
    <div className="opening-trainer-header">
      <div><h2><BookOpen size={21} /> Eröffnungsrepertoire</h2><p>Deine Antworten festigen – gegen wechselnde gegnerische Varianten.</p></div>
      <span className="opening-trainer-note">Ein Stern speichert ein ganzes Repertoire.</span>
    </div>
    <div className="opening-trainer-main">
      <aside className="opening-trainer-sidebar">
        <div className="opening-trainer-selectors">
          {error && <p className="opening-selection-error" role="alert">{error}</p>}
          <section className="opening-favorites-section">
            <h3>Mein Repertoire</h3>
            <div className="opening-favorite-list">
              {favorites.length === 0 && <p>Markiere unten eine Eröffnung für dein Training.</p>}
              {favorites.map(id => {
                const item = getOpeningRepertoire(id);
                if (!item) return null;
                return <div className={'opening-favorite-item' + (activeId === id ? ' selected' : '')} key={id}>
                  <button className="opening-star-button active" aria-label={item.name + ' entfernen'} onClick={() => toggleFavorite(item)}><Star size={18} fill="currentColor" /></button>
                  <button className="opening-repertoire-choice" onClick={() => { setActiveId(id); setMixed(false); }} aria-pressed={activeId === id}>
                    <strong>{item.name}</strong><small>Mit {item.color === 'b' ? 'Schwarz' : 'Weiß'} · {item.branches.length} Varianten</small>
                  </button>
                </div>;
              })}
            </div>
            {favorites.length > 1 && <button className={'btn-secondary opening-mix-button' + (mixed ? ' active' : '')} aria-pressed={mixed} onClick={() => setMixed(value => !value)}><Shuffle size={14} /> {mixed ? 'Gemischtes Repertoire aktiv' : 'Repertoires gemischt üben'}</button>}
          </section>
          <section className="opening-discover">
            <h3>Eröffnungen hinzufügen</h3>
            <label className="opening-search"><Search size={17} /><input value={query} onChange={event => { setQuery(event.target.value); setVisibleCount(20); }} placeholder="Eröffnung oder ECO suchen" aria-label="Eröffnungen suchen" /></label>
            <p className="opening-browser-help">Variantenpakete mit fester Spielseite. Der Gegner übernimmt die andere Farbe.</p>
            <div className="opening-catalog-results">
              {discover.slice(0, visibleCount).map(item => <div className="opening-catalog-item" key={item.id}>
                <button className="opening-star-button" disabled={!item.branches.length} aria-label={item.name + ' zum Repertoire hinzufügen'} title={item.branches.length ? item.branches.length + ' Varianten mit ' + (item.color === 'b' ? 'Schwarz' : 'Weiß') : 'Hier ist noch kein zusammenhängendes Trainingspaket vorhanden.'} onClick={() => toggleFavorite(item)}><Star size={18} /></button>
                <div className="opening-catalog-info"><strong>{item.name}</strong><small>{item.branches.length ? 'Mit ' + (item.color === 'b' ? 'Schwarz' : 'Weiß') + ' · ' + item.branches.length + (item.branches.length === 1 ? ' Variante · ' : ' Varianten · ') + (item.curated ? 'Lernhinweise' : 'Katalogtraining') : 'Nur Eröffnungsstellung · kein Variantenpaket'}</small></div>
              </div>)}
              {!discover.length && <p>Keine weiteren passenden Eröffnungen gefunden.</p>}
            </div>
            {discover.length > visibleCount && <button className="btn-secondary opening-show-more" onClick={() => setVisibleCount(value => value + 20)}>Weitere Eröffnungen</button>}
          </section>
        </div>
      </aside>
      {active && favorites.includes(activeId) ? <OpeningSession key={active.id} repertoire={active} reviews={reviews} targetPlayer={targetPlayer}
        seenIds={seenByFamily.current[active.id] || []} onBranchStarted={ids => { seenByFamily.current[active.id] = ids; }}
        onReview={recordReview} onNextFamily={nextMixedFamily} mixed={mixed} />
        : <div className="opening-empty-training">Wähle links ein Repertoire. Der Gegner übernimmt seine Züge, du übst deine Antworten.</div>}
    </div>
  </div>;
};

interface SessionProps {
  targetPlayer: string;
  repertoire: OpeningRepertoire;
  reviews: ReturnType<typeof loadReviews>;
  seenIds: string[];
  onBranchStarted: (ids: string[]) => void;
  onReview: (branch: OpeningBranch, outcome: ReviewOutcome) => void;
  onNextFamily: () => boolean;
  mixed: boolean;
}

const OpeningSession: React.FC<SessionProps> = ({ repertoire, reviews, targetPlayer, seenIds, onBranchStarted, onReview, onNextFamily, mixed }) => {
  const [mode, setMode] = useState<Mode>('abfragen');
  const [enabledIds, setEnabledIds] = useState(() => loadOpeningScope(targetPlayer, repertoire));
  const [roundVersion, setRoundVersion] = useState(0);
  const [branch, setBranch] = useState<OpeningBranch | null>(null);
  const [fen, setFen] = useState(START_FEN);
  const [ply, setPly] = useState(0);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [hint, setHint] = useState(0);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [freePlay, setFreePlay] = useState(false);
  const [engineMessage, setEngineMessage] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<{ scoreCp: number; mate?: number }>({ scoreCp: 0 });
  const chessRef = useRef(new Chess());
  const timerRef = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const seen = useRef(seenIds);
  const usedHint = useRef(false);
  const madeMistake = useRef(false);
  const recorded = useRef(false);
  const enabledBranches = repertoire.branches.filter(item => enabledIds.includes(item.id));
  const complete = Boolean(branch && ply >= branch.moves.length);
  const ownTurn = chessRef.current.turn() === repertoire.color;
  const expected = branch?.moves[ply];
  const showAnswer = mode === 'lernen' || hint >= 2;
  const branchVisible = Boolean(branch && (ply >= branch.revealPly || complete));
  const mastered = repertoire.branches.filter(item => isMastered(reviews.reviews[item.reviewKey])).length;
  const clearTimer = () => { if (timerRef.current !== undefined) window.clearTimeout(timerRef.current); };
  const beginRound = (candidates = enabledBranches, explicit?: OpeningBranch) => {
    clearTimer();
    generation.current++;
    if (branch && madeMistake.current && !recorded.current) onReview(branch, 'wrong');
    if (candidates.length && candidates.every(item => seen.current.includes(item.id))) seen.current = seen.current.slice(-1);
    const next = explicit || chooseOpeningBranch(candidates, reviews, seen.current);
    const chess = new Chess();
    chessRef.current = chess;
    recorded.current = false;
    madeMistake.current = false;
    usedHint.current = mode === 'lernen';
    setFreePlay(false);
    setBusy(false);
    setWrong(false);
    setHint(0);
    setEvaluation({ scoreCp: 0 });
    setRoundVersion(value => value + 1);
    setEngineMessage(null);
    setBranch(next || null);
    const nextPly = next ? advanceOpeningOpponent(chess, next.moves, repertoire.color, 0) : 0;
    setPly(nextPly);
    setFen(chess.fen());
    const last = chess.history({ verbose: true }).at(-1);
    setLastMove(last ? { from: last.from, to: last.to } : null);
    if (next) { seen.current = [...seen.current, next.id]; onBranchStarted(seen.current); }
  };
  useEffect(() => {
    beginRound();
    return () => { clearTimer(); generation.current++; };
    // Review updates must not restart a running round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const finish = (current: OpeningBranch) => {
    if (recorded.current) return;
    recorded.current = true;
    onReview(current, madeMistake.current ? 'wrong' : usedHint.current ? 'help' : 'correct');
  };
  const publish = (chess: Chess, nextPly: number) => {
    setPly(nextPly);
    setFen(chess.fen());
    const last = chess.history({ verbose: true }).at(-1);
    setLastMove(last ? { from: last.from, to: last.to } : null);
  };
  const handleMove = (move: { from: string; to: string; promotion?: string }) => {
    if (!ownTurn || busy || !branch || (!freePlay && complete)) return;
    const uci = move.from + move.to + (move.promotion || '');
    if (!freePlay && uci !== expected) { setWrong(true); madeMistake.current = true; return; }
    const chess = chessRef.current;
    try { playOpeningMove(chess, uci); } catch { return; }
    setWrong(false);
    setHint(0);
    const nextPly = ply + 1;
    publish(chess, nextPly);
    if (freePlay) return;
    if (nextPly >= branch.moves.length) { finish(branch); return; }
    setBusy(true);
    const gen = generation.current;
    timerRef.current = window.setTimeout(() => {
      if (generation.current !== gen) return;
      const reached = advanceOpeningOpponent(chess, branch.moves, repertoire.color, nextPly);
      publish(chess, reached);
      setBusy(false);
      if (reached >= branch.moves.length) finish(branch);
    }, 550);
  };
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let cancelled = false;
    const gen = generation.current;
    const opponent = freePlay && chessRef.current.turn() !== repertoire.color && !chessRef.current.isGameOver();
    if (opponent) setBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.engine.evaluateFen(fen, 12);
        if (cancelled || generation.current !== gen) return;
        setEvaluation(result);
        if (opponent) {
          if (result.status === 'unavailable' || !result.bestMoveUci) throw new Error('Keine Engine-Antwort.');
          playOpeningMove(chessRef.current, result.bestMoveUci);
          publish(chessRef.current, ply + 1);
        }
      } catch {
        if (!cancelled && opponent) setEngineMessage('Die Engine ist gerade nicht verfügbar. Du kannst eine neue Trainingsvariante starten.');
      } finally {
        if (!cancelled && opponent) setBusy(false);
      }
    }, opponent ? 450 : 180);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, freePlay, repertoire.color, roundVersion]);
  const expectedSan = (() => {
    if (!expected || !ownTurn || freePlay || complete) return '';
    try { return playOpeningMove(new Chess(fen), expected).san; } catch { return ''; }
  })();
  const history = chessRef.current.history();
  const showNotes = mode === 'lernen' || hint > 0 || wrong || complete;
  const changeScope = (id: string) => {
    const next = enabledIds.includes(id) ? enabledIds.filter(value => value !== id) : [...enabledIds, id];
    setEnabledIds(next);
    saveOpeningScope(targetPlayer, repertoire.id, next);
    beginRound(repertoire.branches.filter(item => next.includes(item.id)));
  };
  return <div className="opening-trainer-layout">
    <div className="opening-board-column">
      <div className="opening-trainer-playerbar"><strong>{repertoire.name}</strong><span>Du spielst {repertoire.color === 'b' ? 'Schwarz' : 'Weiß'}</span></div>
      <div className="opening-board-stage">
        <EvalBar scoreCp={evaluation.scoreCp} mate={evaluation.mate} isFlipped={repertoire.color === 'b'} />
        <Chessboard fen={fen} isFlipped={repertoire.color === 'b'} lastMove={lastMove} onMove={handleMove}
          interactive={Boolean(branch && ownTurn && !busy && (freePlay || !complete) && !chessRef.current.isGameOver())}
          hintSquare={ownTurn && !complete && hint >= 1 ? expected?.slice(0, 2) : null}
          bestMoveArrow={showAnswer && ownTurn && expected && !complete && !freePlay ? { from: expected.slice(0, 2), to: expected.slice(2, 4) } : null} />
      </div>
      <div className="opening-progress"><span style={{ width: (branch ? Math.min(100, ply / branch.moves.length * 100) : 0) + '%' }} /></div>
    </div>
    <aside className="opening-trainer-panel">
      <div className="opening-mode-toggle" aria-label="Trainingsmodus">
        <button className={mode === 'lernen' ? 'active' : ''} aria-pressed={mode === 'lernen'} onClick={() => { setMode('lernen'); usedHint.current = true; }}><BookOpen size={14} /> Lernen</button>
        <button className={mode === 'abfragen' ? 'active' : ''} aria-pressed={mode === 'abfragen'} onClick={() => setMode('abfragen')}><Lightbulb size={14} /> Abfragen</button>
      </div>
      <div className="opening-trainer-status"><span>{freePlay ? 'Freies Spiel ab deiner Trainingsstellung' : 'Gegnerantworten wechseln pro Runde'}</span>
        <strong>{branchVisible ? branch?.name : 'Erkenne den Aufbau deines Gegners'}</strong></div>
      <div className="opening-trainer-note">{mastered}/{repertoire.branches.length} Varianten gefestigt · {enabledBranches.length} im Training</div>
      {!branch && <div className="opening-trainer-note">Wähle unten mindestens eine Variante aus.</div>}
      {busy && <p className="opening-trainer-note">Der Gegner zieht …</p>}
      {wrong && <div className="opening-feedback wrong">Anderer Repertoirezug. Gesucht ist deine vorbereitete Antwort; ein anderer Zug kann ebenfalls schachlich gut sein.</div>}
      {complete && !freePlay && <div className="opening-feedback correct"><CheckCircle2 size={18} /><span>Variante abgeschlossen. Nächste Wiederholung: {formatDueIn(reviews.reviews[branch!.reviewKey])}.</span></div>}
      {freePlay && chessRef.current.isGameOver() && <p className="opening-trainer-note">Partie beendet. Starte eine neue Trainingsvariante.</p>}
      {engineMessage && <p className="opening-trainer-note" role="status">{engineMessage}</p>}
      {!complete && branch && !freePlay && <div className="opening-next-move"><span>{busy ? 'Gegner am Zug' : 'Deine Antwort'}</span>
        <strong>{showAnswer ? expectedSan : 'Finde deinen Repertoirezug'}</strong></div>}
      {!complete && !freePlay && <div className="opening-hint-buttons">
        <button className="btn-secondary" disabled={!expected || !ownTurn || busy} onClick={() => { usedHint.current = true; setHint(1); }}>Figur zeigen</button>
        <button className="btn-secondary" disabled={!expected || !ownTurn || busy} onClick={() => { usedHint.current = true; setHint(2); }}>Zug zeigen</button>
      </div>}
      {showNotes && branchVisible && branch?.note && <div className="opening-dev-note">{branch.note}</div>}
      {showNotes && repertoire.plan.length > 0 && <div className="opening-learning-plan"><strong>Worauf du achten solltest</strong><ul>{repertoire.plan.map(step => <li key={step}>{step}</li>)}</ul></div>}
      {complete ? <button className="btn-primary" disabled={!enabledBranches.length} onClick={() => { if (!onNextFamily()) beginRound(); }}><ArrowRight size={15} /> {mixed ? 'Nächste Eröffnung' : 'Nächste Zufallsvariante'}</button>
        : <button className="btn-secondary" disabled={!enabledBranches.length} onClick={() => beginRound()}><Shuffle size={15} /> Neue Zufallsvariante</button>}
      {branch && <button className="btn-secondary" onClick={() => beginRound(enabledBranches, branch)}><RotateCcw size={14} /> Diese Variante wiederholen</button>}
      {complete && !freePlay && <button className="btn-secondary" disabled={!window.electronAPI} onClick={() => setFreePlay(true)}><Swords size={14} /> Stellung gegen Stockfish weiterspielen</button>}
      <details className="opening-branch-scope"><summary>Trainingsumfang · {enabledBranches.length} Varianten</summary>
        <p>Der Gegner wählt daraus zufällig. Bis zur ersten vollständigen Runde kommt jede gewählte Variante einmal dran.</p>
        {repertoire.branches.map(item => <label key={item.id}><input type="checkbox" checked={enabledIds.includes(item.id)} onChange={() => changeScope(item.id)} /><span>{item.name}<small>{openingOwnMoveCount(item.moves, repertoire.color)} eigene Züge · {formatDueIn(reviews.reviews[item.reviewKey])}</small></span></label>)}
      </details>
      <details className="opening-played-moves"><summary>Gespielte Züge ({history.length})</summary><div className="opening-move-list">{history.map((san, i) => <span key={i} className="played">{i % 2 === 0 ? Math.floor(i / 2) + 1 + '.' : ''}{san}</span>)}</div></details>
      <p className="opening-trainer-note">{repertoire.curated ? 'Lernen und Hilfen zählen als unterstützte Wiederholung. Selbst gelöste Abfragen verlängern den Wiederholungsabstand.' : 'Dieses Paket übt Katalog-Zugfolgen. Ausführliche Erklärungen und Spielpläne sind dafür noch nicht verfügbar.'}</p>
    </aside>
  </div>;
};
