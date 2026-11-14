import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GameAnalysis, AppSettings, PlayerStats, ArchiveItem, MissedIdea, APP_SETTINGS_DEFAULTS } from './types/chess';
import { resolvePlayerColor } from './utils/moveInsights';
import { setReviewSchedule } from './utils/reviews';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Chessboard } from './components/Chessboard';
import { CapturedPieces } from './components/CapturedPieces';
import { EvalBar } from './components/EvalBar';
import { EvalChart } from './components/EvalChart';
import { ReviewPanel } from './components/ReviewPanel';
import { PgnImportModal } from './components/PgnImportModal';
import { ChessComImportModal } from './components/ChessComImportModal';
import { TrainingModal } from './components/TrainingModal';
import { TrainingDeckView } from './components/TrainingDeckView';
import { OpeningTrainerView } from './components/OpeningTrainerView';
import { ArchiveView } from './components/ArchiveView';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { SettingsModal } from './components/SettingsModal';
import { TopMovesPanel } from './components/TopMovesPanel';
import { sounds } from './utils/sound';
import { analyzePgnGame } from './utils/analyzeGame';
import { reviewBadgeQuality } from './utils/analysis';
import { legalReviewTopMoves, matchingLiveReview, reviewBestArrow, reviewPosition, type LiveReviewEvaluation } from './utils/reviewPresentation';
import { capturedMaterial, threatenedPieceArrows } from './utils/boardPresentation';
import {
  Sparkles,
  FolderKanban,
  Brain,
  Plus,
  Settings as SettingsIcon,
  Crown,
  Layers,
  BookOpen,
} from 'lucide-react';

const DEFAULT_SETTINGS: AppSettings = APP_SETTINGS_DEFAULTS;

/** Phase 6: markJob-Signatur — identisch für chess.com- und Lichess-Pipeline. */
type PipelineMark = (
  id: string,
  patch: { savedDelta?: number; failedDelta?: number; cursorSet?: number; status?: 'queued' | 'analyzing' | 'saved' | 'failed' | 'cancelled'; lastError?: string },
) => Promise<unknown>;

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'review' | 'archive' | 'analytics' | 'training' | 'openings'>('review');
  const [currentGame, setCurrentGame] = useState<GameAnalysis | null>(null);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [liveReview, setLiveReview] = useState<LiveReviewEvaluation | null>(null);
  const [topMovesPending, setTopMovesPending] = useState(false);

  // Modals
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [reanalyzePgn, setReanalyzePgn] = useState<string | undefined>(undefined);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isTrainingOpen, setIsTrainingOpen] = useState<boolean>(false);
  const [isChessComOpen, setIsChessComOpen] = useState<boolean>(false);

  // Stored state
  const [gamesList, setGamesList] = useState<ArchiveItem[]>([]);
  const [trainingGames, setTrainingGames] = useState<GameAnalysis[]>([]);
  const [playerStats, setPlayerStats] = useState<PlayerStats | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [engineStatus, setEngineStatus] = useState<{ installed: boolean; path: string; engineName: string; ready?: boolean }>({
    installed: false,
    path: 'engine/stockfish.exe',
    engineName: 'Stockfish',
    ready: false,
  });

  const getElectron = () => {
    return window.electronAPI;
  };

  // Wurde die neueste Partie schon einmal automatisch geladen? (verhindert Reload-Schleifen)
  const autoLoadedRef = useRef(false);

  // Refresh DB and stats
  // Phase 6: Auto-Sync beim Start (Brief-Punkt 4) — einmalig nach dem ersten
  // Settings-Load; autoAnalyzeNewGames=false → keine analysierenden Jobs (nur
  // manuell), autoSyncOnStartup=false (Default) → gar nichts. knownIds-Dedup
  // verhindert Doppel-Partien, der Driver verarbeitet seriell (kein Sturm).
  const autoSyncStartedRef = useRef(false);
  const startAutoSyncIfConfigured = (appSettings: AppSettings): void => {
    if (!appSettings.autoSyncOnStartup || !appSettings.autoAnalyzeNewGames) return;
    const api = getElectron();
    const tasks: Promise<unknown>[] = [];
    const chessCom = appSettings.chessComUsername.trim();
    const lichessName = appSettings.lichessUsername.trim();
    if (chessCom && api?.chesscom.createJob) tasks.push(api.chesscom.createJob(chessCom, 30));
    if (lichessName && api?.lichess.createJob) tasks.push(api.lichess.createJob(lichessName, 30));
    if (!tasks.length) return;
    void Promise.allSettled(tasks).then(() => window.dispatchEvent(new Event('pca-pipeline-kick')));
  };

  // Phase 6: aktive Review-Leiter an die reviews-Utils binden — dieselbe
  // Konfiguration für alle Trainingsformate (Brief-Punkt 6).
  useEffect(() => {
    setReviewSchedule(settings.trainingSchedule);
  }, [settings.trainingSchedule]);

  const refreshData = useCallback(async () => {
    const api = getElectron();
    if (api) {
      try {
        const games = await api.db.getGames();
        setGamesList(games || []);

        const appSettings = await api.settings.get();
        if (appSettings) {
          setSettings(appSettings);
          sounds.enabled = appSettings.soundEnabled ?? true;
          // Phase 6: Auto-Sync einmalig nach dem ersten Settings-Load
          if (!autoSyncStartedRef.current) {
            autoSyncStartedRef.current = true;
            startAutoSyncIfConfigured(appSettings);
          }
        }

        const playerName = appSettings?.playerName || 'PlayerA';
        const stats = await api.db.getPlayerStats(playerName);
        setPlayerStats(stats);

        const status = await api.engine.getStatus();
        if (status) {
          setEngineStatus(status);
        }

        // Auto-load the latest game exactly once on startup
        if (!autoLoadedRef.current && games && games.length > 0) {
          autoLoadedRef.current = true;
          const latest = await api.db.getGame(games[0].id);
          if (latest) {
            setCurrentGame(latest);
            setCurrentPly(0);
            setIsFlipped(resolvePlayerColor(latest.white, latest.black, playerName) === 'b');
          }
        }
      } catch (err) {
        console.error('Failed to load initial data:', err);
      }
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (!currentGame) return;
    const playerName = settings.playerName.trim().toLowerCase();
    const isUserBlack = currentGame.black.trim().toLowerCase() === playerName;
    const isUserWhite = currentGame.white.trim().toLowerCase() === playerName;
    if (isUserBlack || isUserWhite) setIsFlipped(isUserBlack);
  }, [currentGame, settings.playerName]);

  useEffect(() => {
    if (activeTab !== 'training') return;
    const api = getElectron();
    if (!api) return;
    Promise.all((gamesList || []).map((game) => api.db.getGame(game.id)))
      .then((games: Array<GameAnalysis | null>) => setTrainingGames(games.filter((game): game is GameAnalysis => Boolean(game))))
      .catch(() => setTrainingGames([]));
  }, [activeTab, gamesList]);

  // Autoplay moves loop
  useEffect(() => {
    if (!isPlaying || !currentGame) return;

    const interval = setInterval(() => {
      setCurrentPly((prev) => {
        if (prev >= currentGame.moves.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1200);

    return () => clearInterval(interval);
  }, [isPlaying, currentGame]);

  // T20/T21: Autoplay stoppen bei Tab-/Modalwechsel — läuft sonst hinter
  // anderem Kontext weiter und erzeugt weitere Engine-Suchen.
  useEffect(() => {
    if (activeTab !== 'review' || isImportOpen || isChessComOpen || isSettingsOpen || isTrainingOpen) {
      if (isPlaying) setIsPlaying(false);
    }
  }, [activeTab, isImportOpen, isChessComOpen, isSettingsOpen, isTrainingOpen, isPlaying]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // T21: Shortcuts nur im richtigen Kontext — alle Modals blockieren,
      // fokussierte Eingabefelder/Selects ausnehmen, Space nicht mit
      // Button-Aktion kollidieren lassen.
      if (isImportOpen || isChessComOpen || isSettingsOpen || isTrainingOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (target?.tagName === 'BUTTON' && e.key === ' ') return;
      if (activeTab !== 'review' || !currentGame) return;

      if (e.key === 'ArrowLeft') {
        setCurrentPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentPly((p) => Math.min(currentGame.moves.length, p + 1));
      } else if (e.key === 'ArrowUp' || e.key === 'Home') {
        setCurrentPly(0);
      } else if (e.key === 'ArrowDown' || e.key === 'End') {
        setCurrentPly(currentGame.moves.length);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'f') {
        setIsFlipped((f) => !f);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, currentGame, isImportOpen, isChessComOpen, isSettingsOpen, isTrainingOpen]);

  // T20: Refresh bündeln — Batch-Import triggert nicht pro Partie ein volles Re-Read
  const refreshTimerRef = useRef<number | null>(null);
  const refreshSoon = () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshData();
    }, 700);
  };

  // Handle Game completion from PgnImportModal
  // R11: asynchroner Vertrag — der Save-Erfolg wird abgewartet, BEVOR Dialog
  // und Status umgestellt werden; bei Save-Fehlern wird geworfen, damit der
  // Importdialog den Fehler sichtbar macht, keinen Erfolg zählt und der
  // Archivstand unverändert bleibt (erneuter Save bleibt möglich).
  const handleAnalysisComplete = async (analyzedGame: GameAnalysis, closeAfter = true) => {
    // Save to local database — kanonisches Ergebnis nutzen: bei Reanalyse
    // ersetzt die neue Analyse den bestehenden Eintrag (stabile ID, T06);
    // das zurückgegebene Objekt enthält den konsolidierten createdAt-Zeitpunkt.
    const api = getElectron();
    let savedGame = analyzedGame;
    if (api) {
      savedGame = await api.db.saveGame(analyzedGame); // Fehler propagieren (R11)
      refreshSoon();
    }
    setCurrentGame(savedGame);
    setCurrentPly(0);
    if (closeAfter) {
      setIsImportOpen(false);
      setReanalyzePgn(undefined);
    }
    setActiveTab('review');

    // Automatically orient board to user's perspective
    // Phase 6: exakte Namenszuordnung (resolvePlayerColor) statt Substring —
    // fremde Partien mit ähnlichen Namen werden nicht falsch zugewiesen.
    setIsFlipped(resolvePlayerColor(analyzedGame.white, analyzedGame.black, settings.playerName.trim()) === 'b');
  };

  // T16 + Phase 6: Pipeline-Driver — persistierte Jobs (chess.com UND Lichess,
  // je eigene jobs.json, geteilte Status-Maschine) seriell abarbeiten:
  // claim → je Partie Analyse + Save + markJob → 'saved'. Abbruch (Settings-
  // Wechsel/Unmount) requeued 'analyzing' (Guard in markJob) → Fortsetzung
  // beim nächsten Driver-Lauf bzw. App-Neustart (resumeStaleJobs). Ein
  // Analysefehler markiert 'failed', OHNE bereits gespeicherte Partien zu
  // verlieren (Cursor bleibt für den Retry in den Einstellungen).
  const [pipelineTick, setPipelineTick] = useState(0);
  // Phase 6: aktiver Job je Driver-Lauf — die mark-Referenz wird mitgespeichert,
  // damit der Cleanup-Requeue auf der RICHTIGEN Plattform landet (chess.com/Lichess).
  const pipelineJobRef = useRef<{ id: string; mark: PipelineMark } | null>(null);
  const refreshDataRef = useRef(refreshData);
  useEffect(() => {
    refreshDataRef.current = refreshData;
  });

  useEffect(() => {
    const kick = () => setPipelineTick((tick) => tick + 1);
    window.addEventListener('pca-pipeline-kick', kick);
    return () => window.removeEventListener('pca-pipeline-kick', kick);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const drive = async () => {
      const api = getElectron();
      if (!api) return;
      // Phase 6: beide Plattformen bedienen sich derselben Status-Maschine —
      // jeder claim/mark-Aufruf arbeitet auf seiner eigenen jobs.json (kein
      // geteilter Zustand). claimNextJob liefert null, wenn keine queued-Jobs
      // existieren → Plattform übersprungen, Weiter zur nächsten.
      const pipelineApis = [api.chesscom, api.lichess].filter((p) => !!p?.claimNextJob && !!p.markJob);
      for (const pipelineApi of pipelineApis) {
        for (;;) {
          if (cancelled) return;
          let job: Awaited<ReturnType<typeof pipelineApi.claimNextJob>> = null;
          try {
            job = await pipelineApi.claimNextJob();
          } catch {
            break; // IPC-Fehler — diese Plattform stilllegen, nächstes Event
          }
          if (!job) break;
          if (cancelled) return;
          pipelineJobRef.current = { id: job.id, mark: pipelineApi.markJob as PipelineMark };
          try {
            for (let index = job.cursor; index < job.games.length; index++) {
              if (cancelled) return; // Cleanup requeued den Job
              const entry = job.games[index];
              const analysis = await analyzePgnGame(entry.pgn, settings.engineDepth, undefined, () => cancelled);
              await api.db.saveGame(analysis);
              await pipelineApi.markJob(job.id, { savedDelta: 1, cursorSet: index + 1 });
            }
            await pipelineApi.markJob(job.id, { status: 'saved' });
            void refreshDataRef.current();
          } catch (err) {
            if (cancelled) return;
            void pipelineApi
              .markJob(job.id, { status: 'failed', lastError: err instanceof Error ? err.message : String(err) })
              .catch(() => undefined);
            break; // kein Endlos-Retry — Retry-Aktion in den Einstellungen
          } finally {
            pipelineJobRef.current = null;
          }
        }
      }
    };
    void drive();
    return () => {
      cancelled = true;
      const active = pipelineJobRef.current;
      if (active) {
        // Requeue nur aus 'analyzing' erlaubt (markJob-Guard) — fertige/failed Jobs unberührt.
        void active.mark(active.id, { status: 'queued' })?.catch(() => undefined);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineTick, settings.engineDepth]);

  const handleReanalyze = () => {
    if (!currentGame) return;
    setReanalyzePgn(currentGame.pgn);
    setIsImportOpen(true);
  };

  // T18: Diagnostik → gefiltertes Training (Motiv/Eröffnung)
  const [trainingFilter, setTrainingFilter] = useState<{ motif?: MissedIdea; opening?: string } | null>(null);
  const handleTrainMotif = (idea: MissedIdea) => {
    setTrainingFilter({ motif: idea });
    setActiveTab('training');
  };
  const handleTrainOpening = (name: string) => {
    setTrainingFilter({ opening: name });
    setActiveTab('training');
  };

  // Open game from archive (T18: startPly — Diagnose öffnet die Position VOR dem Fehler)
  const handleOpenGame = async (id: string, startPly = 0) => {
    const api = getElectron();
    if (api) {
      const fullGame = await api.db.getGame(id);
      if (fullGame) {
        setCurrentGame(fullGame);
        setCurrentPly(startPly);
        setIsFlipped(resolvePlayerColor(fullGame.white, fullGame.black, settings.playerName.trim()) === 'b');
        setActiveTab('review');
      }
    }
  };

  // Delete game from archive
  const handleDeleteGame = async (id: string) => {
    const api = getElectron();
    if (api) {
      await api.db.deleteGame(id);
      if (currentGame?.id === id) {
        setCurrentGame(null);
      }
      refreshData();
    }
  };

  // Settings Save
  const handleSaveSettings = async (newSettings: Partial<AppSettings>) => {
    const api = getElectron();
    if (api) {
      const updated = await api.settings.save(newSettings);
      setSettings(updated);
      sounds.enabled = updated.soundEnabled ?? true;
      refreshData();
    }
  };

  // Current position on board
  const position = reviewPosition(currentGame, currentPly);
  const currentFen = position.fen;

  useEffect(() => {
    const api = getElectron();
    if (!api || !currentGame) {
      setLiveReview(null);
      setTopMovesPending(false);
      return;
    }

    // T20: 50 schnelle Zugwechsel → keine 50 nutzlosen Suchen: Anfrage erst
    // 250ms nach dem letzten Positionswechsel stellen (Coalescing), veraltete
    // Antworten verwerfen (cancelled).
    let cancelled = false;
    setLiveReview(null);
    setTopMovesPending(true);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      api.engine.evaluateFenMultiPv(currentGame.moves[0]?.fenBefore || currentFen, settings.engineDepth, 3,
        currentGame.moves.slice(0, position.ply).map(move => move.uci), currentFen)
        .then(result => {
          if (!cancelled) setLiveReview({ ...result, moves: result.moves || [], gameId: currentGame.id, fen: currentFen, requestedDepth: settings.engineDepth });
        })
        .catch(() => {
          if (!cancelled) setLiveReview(null);
        })
        .finally(() => {
          if (!cancelled) setTopMovesPending(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentFen, currentGame, settings.engineDepth]);

  const currentMove = position.move;
  const currentLive = matchingLiveReview(liveReview, currentGame?.id, currentFen, settings.engineDepth);
  const topMoves = legalReviewTopMoves(currentFen, currentLive);
  // Gate by position synchronously: no old list during the 250ms debounce window.
  const topMovesLoading = topMovesPending || Boolean(liveReview && !currentLive && liveReview.fen !== currentFen);

  const lastMoveHighlight = currentMove
    ? {
        from: currentMove.from,
        to: currentMove.to,
        quality: reviewBadgeQuality(currentMove),
        engineQuality: currentMove.quality,
      }
    : null;

  const currentPositionEval = currentLive || position.evaluation;
  // Das Brett zeigt fenAfter. Der grüne Pfeil muss deshalb aus genau dieser
  // Stellung stammen (nächster Zug), nicht aus evalBefore des letzten Zugs.
  const bestMoveArrow = currentGame && settings.showBestMoveArrows !== false
    ? reviewBestArrow(currentFen, position.evaluation, currentLive)
    : null;
  const threatArrows = currentGame && settings.showThreatArrows !== false
    ? threatenedPieceArrows(currentFen)
    : [];
  const captures = currentGame ? capturedMaterial(currentGame.moves, currentPly) : null;
  const currentScoreCp = currentPositionEval?.scoreCp || 0;
  const currentMate = currentPositionEval?.mate;

  return (
    <div className="app-container">
      {/* Top Navigation */}
      <header className="top-nav">
        <div className="brand-section">
          <div className="brand-title">
            <Crown size={22} color="#81b64c" />
            <span>Chess Analyzer</span>
          </div>
          <span className="brand-badge">{settings.playerName}</span>
        </div>

        {/* Navigation Tabs */}
        <nav className="nav-links">
          <button
            className={`nav-btn ${activeTab === 'review' ? 'active' : ''}`}
            onClick={() => setActiveTab('review')}
          >
            <Sparkles size={16} />
            <span>Partie Review</span>
          </button>
          <button
            className={`nav-btn ${activeTab === 'archive' ? 'active' : ''}`}
            onClick={() => setActiveTab('archive')}
          >
            <FolderKanban size={16} />
            <span>Archiv ({gamesList.length})</span>
          </button>
          <button
            className={`nav-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => setActiveTab('analytics')}
          >
            <Brain size={16} />
            <span>Fehler-Diagnostik</span>
          </button>
          <button
            className={`nav-btn ${activeTab === 'training' ? 'active' : ''}`}
            onClick={() => setActiveTab('training')}
          >
            <Layers size={16} />
            <span>Fehlerkarten</span>
          </button>
          <button
            className={`nav-btn ${activeTab === 'openings' ? 'active' : ''}`}
            onClick={() => setActiveTab('openings')}
          >
            <BookOpen size={16} />
            <span>Eröffnungen</span>
          </button>
        </nav>

        {/* Right Tools */}
        <div className="nav-right">
          {/* Stockfish Status Pill */}
          <div className="engine-status-pill" title={`Stockfish UCI Pfad: ${engineStatus.path}`}>
            {/* T01: installed (Binary vorhanden) und ready (Prozess handshake ok) getrennt */}
            <span className={`engine-status-dot ${engineStatus.ready ? 'ready' : engineStatus.installed ? 'warning' : 'error'}`} />
            <span>
              {engineStatus.ready
                ? engineStatus.engineName
                : engineStatus.installed
                  ? `${engineStatus.engineName} (startet bei Bedarf)`
                  : 'Keine Engine installiert'}
            </span>
          </div>

          <button className="btn-primary" onClick={() => setIsImportOpen(true)} style={{ padding: '7px 14px' }}>
            <Plus size={16} />
            <span>PGN analysieren</span>
          </button>

          <button className="btn-icon" onClick={() => setIsSettingsOpen(true)} title="Einstellungen">
            <SettingsIcon size={18} />
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="workspace">
        <ErrorBoundary key={activeTab}>
        {activeTab === 'review' && (
          currentGame ? (
            <div className="review-layout">
              {/* Left Board Column */}
              <div className="board-column">
                <EvalBar
                  scoreCp={currentScoreCp}
                  mate={currentMate}
                  isFlipped={isFlipped}
                />
                <div className="board-stage">
                  <div className="board-player-label board-player-top">
                    <strong>{isFlipped ? currentGame.white : currentGame.black}</strong>
                    <span>{isFlipped ? 'Weiß' : 'Schwarz'}</span>
                  </div>
                  {captures && <CapturedPieces color={isFlipped ? 'w' : 'b'} pieces={isFlipped ? captures.byWhite : captures.byBlack} lead={isFlipped ? captures.whiteLead : captures.blackLead} />}
                  <Chessboard
                    fen={currentFen}
                    isFlipped={isFlipped}
                    lastMove={lastMoveHighlight}
                    bestMoveArrow={bestMoveArrow}
                    threatArrows={threatArrows}
                    interactive={false}
                  />
                  <div className="board-player-label board-player-bottom">
                    <strong>{isFlipped ? currentGame.black : currentGame.white}</strong>
                    <span>{isFlipped ? 'Schwarz' : 'Weiß'}</span>
                  </div>
                  {captures && <CapturedPieces color={isFlipped ? 'b' : 'w'} pieces={isFlipped ? captures.byBlack : captures.byWhite} lead={isFlipped ? captures.blackLead : captures.whiteLead} />}
                  {(bestMoveArrow || threatArrows.length > 0) && (
                    <div className="board-arrow-legend" aria-label="Bedeutung der Pfeile">
                      {bestMoveArrow && <span><i className="board-arrow-legend-green" aria-hidden="true" /> Bester nächster Zug für {position.turn === 'w' ? 'Weiß' : 'Schwarz'}</span>}
                      {threatArrows.length > 0 && <span title="Legale mögliche Schläge des Gegners und Schachgebote; keine Behauptung einer erzwungenen Variante."><i className="board-arrow-legend-orange" aria-hidden="true" /> Mögliche gegnerische Bedrohung</span>}
                    </div>
                  )}
                </div>
              </div>

              <div className="right-side-column">
                <div className="review-tools-column">
                  <TopMovesPanel
                    fen={currentFen}
                    topMoves={topMoves}
                    isLoading={topMovesLoading}
                    depth={currentLive?.actualDepth || settings.engineDepth}
                    currentEvalCp={currentScoreCp}
                    currentEvalMate={currentMate}
                  />
                  <EvalChart
                    moves={currentGame.moves}
                    currentPly={currentPly}
                    onSelectPly={(ply) => setCurrentPly(ply)}
                  />
                </div>
                <ReviewPanel
                  game={currentGame}
                  targetPlayer={settings.playerName}
                  currentPly={currentPly}
                  onSelectPly={(ply) => setCurrentPly(ply)}
                  onFlipBoard={() => setIsFlipped((f) => !f)}
                  onStartTraining={() => setIsTrainingOpen(true)}
                  isPlaying={isPlaying}
                  onTogglePlay={() => setIsPlaying((p) => !p)}
                  onReanalyze={handleReanalyze}
                />
              </div>
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#a8a6a0',
              }}
            >
              <Crown size={64} color="#81b64c" style={{ marginBottom: '16px' }} />
              <h2 style={{ color: '#ffffff', marginBottom: '8px' }}>Willkommen beim Personal Chess Analyzer</h2>
              <p style={{ maxWidth: '440px', textAlign: 'center', lineHeight: '1.5', marginBottom: '20px' }}>
                Füge dein PGN aus einer Partie von chess.com oder Lichess ein, um die Partie vollautomatisch mit Stockfish im chess.com-Stil auswerten zu lassen.
              </p>
              <button className="btn-primary" onClick={() => setIsImportOpen(true)} style={{ padding: '12px 24px' }}>
                <Plus size={18} />
                <span>Erste Partie importieren</span>
              </button>
            </div>
          )
        )}

        {activeTab === 'archive' && (
          <ArchiveView
            games={gamesList}
            onOpenGame={handleOpenGame}
            onDeleteGame={handleDeleteGame}
            onNewImport={() => setIsImportOpen(true)}
            onChessComImport={() => setIsChessComOpen(true)}
            targetPlayer={settings.playerName}
            engineDepth={settings.engineDepth}
            onArchiveUpdated={() => void refreshData()}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsDashboard
            stats={playerStats}
            targetPlayer={settings.playerName}
            onOpenGameAt={(gameId, ply) => void handleOpenGame(gameId, ply)}
            onTrainMotif={handleTrainMotif}
            onTrainOpening={handleTrainOpening}
          />
        )}

        {activeTab === 'training' && (
          <TrainingDeckView
            games={trainingGames}
            targetPlayer={settings.playerName}
            motifFilter={trainingFilter?.motif ?? null}
            openingFilter={trainingFilter?.opening ?? null}
            onClearFilter={() => setTrainingFilter(null)}
          />
        )}

        {activeTab === 'openings' && <OpeningTrainerView targetPlayer={settings.playerName} />}
        </ErrorBoundary>
      </main>

      {/* Modals */}
      {isImportOpen && (
        <PgnImportModal
          initialPgn={reanalyzePgn}
          onClose={() => { setIsImportOpen(false); setReanalyzePgn(undefined); }}
          onAnalysisComplete={handleAnalysisComplete}
          defaultPlayerName={settings.playerName}
          defaultDepth={settings.engineDepth}
        />
      )}

      {isTrainingOpen && currentGame && (
        <TrainingModal
          game={currentGame}
          targetPlayer={settings.playerName}
          onClose={() => setIsTrainingOpen(false)}
        />
      )}

      {isChessComOpen && (
        <ChessComImportModal
          playerName={settings.playerName}
          depth={settings.engineDepth}
          onClose={() => setIsChessComOpen(false)}
          onGamesSaved={(lastGame) => {
            if (lastGame) {
              setCurrentGame(lastGame);
              setCurrentPly(0);
            }
            refreshData();
          }}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          settings={settings}
          engineStatus={engineStatus}
          onClose={() => setIsSettingsOpen(false)}
          onSave={handleSaveSettings}
          onOpenEngineFolder={() => getElectron()?.engine.openEngineFolder()}
          onSelectStockfishFile={async () => {
            const chosen = (await getElectron()?.engine.selectStockfishFile()) ?? null;
            if (chosen) refreshData();
            return chosen;
          }}
        />
      )}
    </div>
  );
};
