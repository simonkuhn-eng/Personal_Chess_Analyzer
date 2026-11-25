import React, { useEffect, useState } from 'react';
import { AppSettings, ReviewScheduleConfig } from '../types/chess';
import { loadReviews, recalculateDueAts, saveReviews, scheduleIntervalsMs } from '../utils/reviews';
import { X, FolderOpen, FileCode, CheckCircle, AlertTriangle, Save, CloudDownload, HardDrive, User, Cpu, SlidersHorizontal } from 'lucide-react';
import { snapshotLearningStorage, replaceLearningStorage } from '../utils/learningStorage';
import { LanSyncPanel } from './LanSyncPanel';

type SettingsSectionTab = 'profile' | 'engine' | 'training' | 'data';

const SETTINGS_TABS: Array<{ id: SettingsSectionTab; label: string; Icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'profile', label: 'Profil & Sync', Icon: User },
  { id: 'engine', label: 'Analyse & Engine', Icon: Cpu },
  { id: 'training', label: 'Brett & Training', Icon: SlidersHorizontal },
  { id: 'data', label: 'Daten & Backup', Icon: HardDrive },
];

interface SettingsModalProps {
  settings: AppSettings;
  engineStatus: { installed: boolean; path: string; engineName: string; ready?: boolean };
  onClose: () => void;
  onSave: (newSettings: Partial<AppSettings>) => void | Promise<void>;
  onOpenEngineFolder: () => void;
  onSelectStockfishFile: () => Promise<string | null>;
}

/** Phase 6: klarer Abschnitts-Wrapper — per Tastatur bedienbar (natives HTML). */
const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section aria-label={title}>
    <h3 style={{ fontSize: '0.78rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#7d7b74', margin: '0 0 10px', fontWeight: 700 }}>
      {title}
    </h3>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>{children}</div>
  </section>
);

const fieldLabelStyle: React.CSSProperties = { display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#ffffff', marginBottom: '6px' };
const inputStyle: React.CSSProperties = {
  width: '100%',
  backgroundColor: '#161512',
  border: '1px solid #2e2b24',
  borderRadius: '8px',
  padding: '10px 14px',
  color: '#ffffff',
  fontSize: '0.9rem',
};
const hintStyle: React.CSSProperties = { fontSize: '0.78rem', color: '#a8a6a0', marginTop: '4px', display: 'block', lineHeight: 1.4 };

interface SyncInfo {
  username: string;
  at: number;
  savedCount: number;
  failedCount: number;
  newCount: number;
}

const accountCardStyle: React.CSSProperties = { background: '#24231e', border: '1px solid #2e2b24', borderRadius: '10px', padding: '14px' };

/** Phase 6: getrenntes Konto je Plattform (Brief-Punkt 3) — Eingabe + Sync-Status. */
const AccountSyncBlock: React.FC<{
  platformLabel: string;
  username: string;
  onUsernameChange: (value: string) => void;
  placeholder: string;
  lastSync: SyncInfo | null;
  busy: boolean;
  message: string | null;
  onSync: () => void;
}> = ({ platformLabel, username, onUsernameChange, placeholder, lastSync, busy, message, onSync }) => (
  <div style={accountCardStyle}>
    <label style={fieldLabelStyle}>{platformLabel}-Benutzername</label>
    <input
      type="text"
      value={username}
      onChange={(e) => onUsernameChange(e.target.value)}
      placeholder={placeholder}
      style={inputStyle}
    />
    <div style={{ fontSize: '0.78rem', color: '#a8a6a0', marginTop: '8px', marginBottom: '10px', lineHeight: '1.4' }}>
      {lastSync
        ? `Letzter erfolgreicher Sync: ${new Date(lastSync.at).toLocaleString('de-DE')} — ${lastSync.newCount} neu gespeichert, ${lastSync.failedCount} fehlgeschlagen (${lastSync.username}).`
        : 'Noch kein Sync durchgeführt. Neue Partien werden als Hintergrund-Job analysiert.'}
    </div>
    <button className="btn-secondary" onClick={onSync} disabled={busy || !username.trim()} style={{ width: '100%' }}>
      <CloudDownload size={16} />
      <span>{busy ? 'Startet …' : lastSync ? 'Erneut synchronisieren' : 'Jetzt synchronisieren'}</span>
    </button>
    {message && <div style={hintStyle}>{message}</div>}
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  engineStatus,
  onClose,
  onSave,
  onOpenEngineFolder,
  onSelectStockfishFile,
}) => {
  // Phase 6: Änderungen zunächst lokal im Formular halten, dann gesammelt persistieren.
  const [playerName, setPlayerName] = useState(settings.playerName);
  // Phase 6: getrennte Plattform-Konten (Brief-Punkt 3) — keine Auto-Migration
  // aus dem Spielerprofil, weil die Quelle nicht eindeutig ermittelbar ist.
  const [chessComUsername, setChessComUsername] = useState(settings.chessComUsername);
  const [lichessUsername, setLichessUsername] = useState(settings.lichessUsername);
  // Phase 6 W3: Wiederholungsabstände (Brief-Punkt 6) — Draft + explizite
  // Neuberechnung; Preset-Wechsel ändert bestehende dueAt-Werte NICHT.
  const [scheduleDraft, setScheduleDraft] = useState<ReviewScheduleConfig>(settings.trainingSchedule);
  const [customDaysInput, setCustomDaysInput] = useState<string>(() =>
    settings.trainingSchedule.mode === 'custom' ? (settings.trainingSchedule.intervalsDays ?? []).join(', ') : ''
  );
  const [recalcMsg, setRecalcMsg] = useState<string | null>(null);
  const [recalcBusy, setRecalcBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const formatIntervalMs = (ms: number): string =>
    ms < 24 * 60 * 60 * 1000 ? `${Math.round(ms / 60000)} min` : `${Math.round(ms / (24 * 60 * 60 * 1000))} d`;
  const [depth, setDepth] = useState(settings.engineDepth);
  const [openingWindow, setOpeningWindow] = useState(settings.openingWindowMoves || 12);
  const [threads, setThreads] = useState(settings.engineThreads);
  const [hashMb, setHashMb] = useState(settings.engineHashMb);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [bestArrows, setBestArrows] = useState(settings.showBestMoveArrows);
  const [threatArrows, setThreatArrows] = useState(settings.showThreatArrows);
  const [autoSyncOnStartup, setAutoSyncOnStartup] = useState(settings.autoSyncOnStartup);
  const [autoAnalyzeNewGames, setAutoAnalyzeNewGames] = useState(settings.autoAnalyzeNewGames);
  useEffect(() => {
    setAutoSyncOnStartup(settings.autoSyncOnStartup);
    setAutoAnalyzeNewGames(settings.autoAnalyzeNewGames);
  }, [settings.autoSyncOnStartup, settings.autoAnalyzeNewGames]);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState<SettingsSectionTab>('profile');
  const [dataPath, setDataPath] = useState<string | null>(null);

  // T16: Pipeline-Status je Plattform — letzter erfolgreicher Sync
  const [lastSyncBy, setLastSyncBy] = useState<{ chesscom: SyncInfo | null; lichess: SyncInfo | null }>({ chesscom: null, lichess: null });
  const [syncBusyBy, setSyncBusyBy] = useState<'chesscom' | 'lichess' | null>(null);
  const [syncMsgBy, setSyncMsgBy] = useState<{ chesscom: string | null; lichess: string | null }>({ chesscom: null, lichess: null });
  useEffect(() => {
    const api = window.electronAPI;
    api?.chesscom?.listJobs().then((data) => setLastSyncBy((prev) => ({ ...prev, chesscom: data.lastSync || null }))).catch(() => undefined);
    api?.lichess?.listJobs().then((data) => setLastSyncBy((prev) => ({ ...prev, lichess: data.lastSync || null }))).catch(() => undefined);
    api?.data?.getPath().then(setDataPath).catch(() => undefined);
  }, []);
  // T21: Escape schließt den Dialog (konsistent mit dem X-Button)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const handleSync = async (platform: 'chesscom' | 'lichess') => {
    const api = window.electronAPI;
    if (!api || syncBusyBy) return;
    const username = (platform === 'chesscom' ? chessComUsername : lichessUsername).trim();
    if (!username) return;
    setSyncBusyBy(platform);
    setSyncMsgBy((s) => ({ ...s, [platform]: null }));
    try {
      await onSave({ playerName: playerName.trim() || 'Mein Profil', chessComUsername: chessComUsername.trim(), lichessUsername: lichessUsername.trim() });
      if (platform === 'chesscom') {
        // T17: Profil-Check zuerst — 404 des Archivs ≠ „Nutzer existiert nicht“
        const profile = await api.chesscom.fetchUserProfile(username);
        if (!profile.exists) throw new Error(`chess.com-Account "${username}" wurde nicht gefunden.`);
        await api.chesscom.createJob(username, 30);
      } else {
        // Lichess: Discovery meldet 404 für unbekannte Accounts selbst.
        await api.lichess.createJob(username, 30);
      }
      window.dispatchEvent(new Event('pca-pipeline-kick'));
      setSyncMsgBy((s) => ({ ...s, [platform]: 'Hintergrund-Sync gestartet — neue Partien erscheinen automatisch im Archiv.' }));
    } catch (err) {
      setSyncMsgBy((s) => ({ ...s, [platform]: `Fehler: ${err instanceof Error ? err.message : String(err)}` }));
    } finally {
      setSyncBusyBy(null);
    }
  };

  // ── Phase 6 W3: Training (Brief-Punkt 6) ──
  // Eigene Intervall-Tage parsen: nur vollständige gültige Listen (≥2 Stufen)
  // schalten auf custom um, sonst bleibt der gewählte Preset aktiv.
  const handleCustomDaysChange = (value: string) => {
    setCustomDaysInput(value);
    const days = value
      .split(',')
      .map((part) => parseFloat(part.trim()))
      .filter((n) => Number.isFinite(n) && n >= 10 / 1440 && n <= 365)
      .slice(0, 8);
    if (days.length >= 2) {
      setScheduleDraft({ mode: 'custom', preset: scheduleDraft.preset, intervalsDays: days });
    } else if (scheduleDraft.mode === 'custom') {
      setScheduleDraft({ mode: 'preset', preset: scheduleDraft.preset });
    }
  };

  // Explizite Neuberechnung: lastReviewedAt + aktive Stufe — als bewusste
  // Aktion (nicht beim bloßen Preset-Wechsel), damit Fälligkeiten nicht
  // heimlich springen. R08-Kontrakt: fehlgeschlagenes Speichern → echte
  // Fehlermeldung, Store bleibt unverändert.
  const handleRecalculate = () => {
    if (recalcBusy) return;
    setRecalcBusy(true);
    setRecalcMsg(null);
    try {
      const name = settings.playerName;
      const store = loadReviews(name);
      const changed = recalculateDueAts(store, scheduleDraft, Date.now());
      if (!saveReviews(name, store)) {
        throw new Error('Speichern fehlgeschlagen (Speicher voll?) — Fälligkeiten unverändert.');
      }
      setRecalcMsg(changed > 0 ? `Fälligkeiten neu berechnet (${changed} Karten).` : 'Fälligkeiten waren bereits passend.');
    } catch (err) {
      setRecalcMsg(err instanceof Error ? err.message : 'Neuberechnung fehlgeschlagen.');
    } finally {
      setRecalcBusy(false);
    }
  };

  // Backup (Brief-Punkt 7): Kopie aller JSON-Datendateien in backups/<Zeitstempel>/
  // im Datenordner, einschliesslich Lernspeicher und portablem Restore-Paket.
  const handleBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const api = window.electronAPI;
      if (!api?.data.createBackup) throw new Error('Backup nicht verfügbar (Electron-API fehlt).');
      const res = await api.data.createBackup(snapshotLearningStorage());
      setBackupMsg(`Backup erstellt: ${res.files} Datei(en) in ${res.path}`);
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Backup fehlgeschlagen.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExport = async () => {
    setBackupBusy(true); setBackupMsg(null);
    try {
      const path = await window.electronAPI?.data.exportData(snapshotLearningStorage());
      if (path) setBackupMsg(`Vollständiges Backup exportiert: ${path}`);
    } catch (error) { setBackupMsg(error instanceof Error ? error.message : 'Export fehlgeschlagen.'); }
    finally { setBackupBusy(false); }
  };

  const handleRestore = async () => {
    const api = window.electronAPI;
    if (!api || backupBusy) return;
    setBackupBusy(true); setBackupMsg(null);
    let previous: Record<string, string> | undefined;
    try {
      const bundle = await api.data.inspectData();
      if (!bundle) return;
      if (!window.confirm(`Backup vom ${new Date(bundle.createdAt).toLocaleString('de-DE')}: ${bundle.games.length} Partien, Profil ${bundle.settings.playerName}, ${Object.keys(bundle.learningStorage).length} Lerneinträge.\n\nAktuelles Archiv, Einstellungen und Lernstände durch dieses Backup ersetzen? Eine Sicherung des aktuellen Zustands wird vorher erstellt.`)) return;
      window.dispatchEvent(new Event('pca-pause-pipelines'));
      await new Promise(resolve => window.setTimeout(resolve, 0));
      previous = snapshotLearningStorage();
      await api.data.createBackup(previous);
      replaceLearningStorage(bundle.learningStorage);
      await api.data.restoreData(bundle);
      window.location.reload();
    } catch (error) {
      if (previous) { try { replaceLearningStorage(previous); } catch { /* Recoverable from the full safety backup. */ } }
      setBackupMsg(error instanceof Error ? error.message : 'Wiederherstellung fehlgeschlagen.');
    } finally { setBackupBusy(false); window.dispatchEvent(new Event('pca-resume-pipelines')); }
  };

  /**
   * T05: Erfolg wird erst gemeldet, wenn die Persistenz ERFOLGREICH war —
   * ein abgelehntes Save (Schreibfehler, gesperrte Datei) zeigt jetzt einen
   * echten Fehler statt der alten Schein-Bestätigung.
   */
  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        playerName: playerName.trim() || 'Mein Profil',
        chessComUsername: chessComUsername.trim(),
        lichessUsername: lichessUsername.trim(),
        trainingSchedule: scheduleDraft,
        engineDepth: depth,
        openingWindowMoves: openingWindow,
        engineThreads: threads,
        engineHashMb: hashMb,
        soundEnabled,
        showBestMoveArrows: bestArrows,
        showThreatArrows: threatArrows,
        autoSyncOnStartup,
        autoAnalyzeNewGames,
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDataFolder = async () => {
    const api = window.electronAPI;
    if (!api?.data?.openFolder) return;
    try {
      await api.data.openFolder();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Datenordner konnte nicht geöffnet werden.');
    }
  };

  return (
    <div className="modal-backdrop">
      <div role="dialog" aria-modal="true" aria-label="Einstellungen" className="modal-content settings-modal">
        <div className="modal-header">
          <h2 className="modal-title">Einstellungen</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        {/* Gegliederte Unterbereiche für Desktop & Mobile */}
        <div className="settings-tabs" role="tablist" aria-label="Einstellungsbereiche">
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const selected = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`settings-tab-btn ${selected ? 'active' : ''}`}
                onClick={() => setActiveSection(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="settings-modal-body" role="tabpanel">
          {activeSection === 'profile' && (
            <Section title="Konten & Synchronisierung">
              <div>
                <label style={fieldLabelStyle}>Dein Spielername (lokales Profil)</label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Dein Anzeigename oder PGN-Spielername"
                  style={inputStyle}
                />
                <span style={hintStyle}>
                  Beide Plattformkonten gehören zu diesem Profil, auch mit unterschiedlichen Namen.
                  Für manuelle PGNs wird zusätzlich dieser Spielername erkannt. Umbenennen erhält den Lernstand.
                </span>
              </div>

              <AccountSyncBlock
                platformLabel="chess.com"
                username={chessComUsername}
                onUsernameChange={setChessComUsername}
                placeholder="z. B. hikaru"
                lastSync={lastSyncBy.chesscom}
                busy={syncBusyBy === 'chesscom'}
                message={syncMsgBy.chesscom}
                onSync={() => void handleSync('chesscom')}
              />
              <AccountSyncBlock
                platformLabel="Lichess"
                username={lichessUsername}
                onUsernameChange={setLichessUsername}
                placeholder="z. B. drnykterstein"
                lastSync={lastSyncBy.lichess}
                busy={syncBusyBy === 'lichess'}
                message={syncMsgBy.lichess}
                onSync={() => void handleSync('lichess')}
              />
              <div style={{ ...accountCardStyle, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                  <span>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.88rem', color: '#ffffff' }}>
                      Beim App-Start automatisch nach neuen Partien suchen
                    </span>
                    <span style={{ display: 'block', fontSize: '0.78rem', color: '#a8a6a0', marginTop: '2px' }}>
                      Prüft beim Programmstart einmalig alle hinterlegten Plattformkonten auf neue Partien.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoSyncOnStartup}
                    onChange={(e) => setAutoSyncOnStartup(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#81b64c', cursor: 'pointer', flexShrink: 0 }}
                  />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                  <span>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.88rem', color: '#ffffff' }}>
                      Neu gefundene Partien automatisch analysieren
                    </span>
                    <span style={{ display: 'block', fontSize: '0.78rem', color: '#a8a6a0', marginTop: '2px' }}>
                      Startet für beim Auto-Sync neu geladene Partien direkt die Stockfish-Analyse.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoAnalyzeNewGames}
                    onChange={(e) => setAutoAnalyzeNewGames(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#81b64c', cursor: 'pointer', flexShrink: 0 }}
                  />
                </label>
              </div>
              <LanSyncPanel />
            </Section>
          )}

          {activeSection === 'engine' && (
            <Section title="Analyse & Stockfish Engine">
              <div>
                <label style={fieldLabelStyle}>Standard-Analysetiefe</label>
                <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} style={inputStyle}>
                  <option value={12}>Tiefe 12 (Sehr schnell)</option>
                  <option value={14}>Tiefe 14 (Ausgewogen & genau - Empfohlen)</option>
                  <option value={18}>Tiefe 18 (Tiefgründige Meister-Analyse)</option>
                </select>
                <span style={hintStyle}>
                  Kosten pro Stufe: Tiefe 12 ≈ wenige Sekunden pro Zug, Tiefe 14 ≈ rund doppelt so lang (Empfehlung für
                  Partieanalysen), Tiefe 18 ≈ deutlich mehr Rechenzeit — bei Hintergrund-Jobs entsprechend langsamer.
                  Die Tiefe wird beim Job-Start festgehalten; ein späterer Wechsel ändert laufende Jobs nicht.
                </span>
              </div>

              <div className="settings-two-col">
                <div style={{ flex: 1 }}>
                  <label style={fieldLabelStyle}>Engine-Threads</label>
                  <select value={threads} onChange={(e) => setThreads(Number(e.target.value))} style={inputStyle}>
                    <option value={1}>1 Thread (Standard)</option>
                    <option value={2}>2 Threads</option>
                    <option value={4}>4 Threads</option>
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label style={fieldLabelStyle}>Engine-Hash (MB)</label>
                  <select value={hashMb} onChange={(e) => setHashMb(Number(e.target.value))} style={inputStyle}>
                    <option value={64}>64 MB</option>
                    <option value={128}>128 MB</option>
                    <option value={256}>256 MB</option>
                    <option value={512}>512 MB</option>
                  </select>
                </div>
              </div>

              <div style={{ background: '#24231e', border: '1px solid #2e2b24', borderRadius: '10px', padding: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#ffffff' }}>Stockfish UCI Engine</span>
                  {engineStatus.installed ? (
                    <span style={{ color: '#81b64c', fontSize: '0.82rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle size={15} />
                      {engineStatus.engineName}
                      {engineStatus.ready ? ' aktiv' : ' bereit (startet bei Bedarf)'}
                    </span>
                  ) : (
                    <span style={{ color: '#e69d00', fontSize: '0.82rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <AlertTriangle size={15} />
                      Nicht gefunden (Fallback aktiv)
                    </span>
                  )}
                </div>

                <div style={{ fontSize: '0.82rem', color: '#a8a6a0', marginBottom: '12px', lineHeight: '1.4', wordBreak: 'break-all' }}>
                  Pfad: <code style={{ color: '#ffffff', background: '#161512', padding: '2px 6px', borderRadius: '4px' }}>{engineStatus.path}</code>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button className="btn-secondary" onClick={onOpenEngineFolder} style={{ flex: 1, minWidth: '160px' }}>
                    <FolderOpen size={16} />
                    <span>Engine-Ordner öffnen</span>
                  </button>
                  <button className="btn-secondary" onClick={onSelectStockfishFile} style={{ flex: 1, minWidth: '160px' }}>
                    <FileCode size={16} />
                    <span>stockfish.exe auswählen...</span>
                  </button>
                </div>

                <div style={{ marginTop: '10px', fontSize: '0.78rem', color: '#7d7b74' }}>
                  Desktop: Windows x86-64-avx2 von{' '}
                  <span style={{ color: '#81b64c' }}>stockfishchess.org</span> als <code>engine/stockfish.exe</code>. Auf Android läuft Stockfish 10 WebAssembly direkt lokal im Hintergrund.
                </div>
              </div>
              <span style={hintStyle}>
                Eine automatische Reanalyse läuft nur auf ausdrückliche Aktion — gespeicherte Partien werden nie im
                Hintergrund überschrieben.
              </span>
            </Section>
          )}

          {activeSection === 'training' && (
            <>
              <Section title="Brett & Darstellung">
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                  <span>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Beste Züge (grüne Pfeile)</span>
                    <span style={{ display: 'block', fontSize: '0.78rem', color: '#a8a6a0', marginTop: '2px' }}>
                      Grün zeigt im Partie-Review die beste Möglichkeit für den zuletzt gespielten Zug.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={bestArrows}
                    onChange={(e) => setBestArrows(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#81b64c', cursor: 'pointer', flexShrink: 0 }}
                  />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                  <span>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Angriffshinweise (orange Pfeile)</span>
                    <span style={{ display: 'block', fontSize: '0.78rem', color: '#a8a6a0', marginTop: '2px' }}>
                      Markiert Angriffe auf König oder wertvolle Figuren der am Zug befindlichen Seite — kein Garant
                      für Materialverlust. Zugfehler erscheinen als Badge, nicht als oranger Pfeil.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={threatArrows}
                    onChange={(e) => setThreatArrows(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#e69d00', cursor: 'pointer', flexShrink: 0 }}
                  />
                </label>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Schach-Sounds</div>
                    <div style={{ fontSize: '0.78rem', color: '#a8a6a0' }}>Zug-, Schlag- und Blunder-Töne abspielen</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#81b64c', cursor: 'pointer' }}
                  />
                </div>
              </Section>

              <Section title="Training & Wiederholung">
                <label style={fieldLabelStyle}>Eröffnungsqualität auswerten bis Zug
                  <select aria-label="Eröffnungsphase bis Zug" style={inputStyle} value={openingWindow} onChange={event => setOpeningWindow(Number(event.target.value))}>
                    {[8, 10, 12, 15, 20].map(value => <option key={value} value={value}>{value}</option>)}
                  </select>
                  <span style={hintStyle}>Nur eigene Entscheidungen in diesem Zugfenster zählen für Eröffnungsgenauigkeit und Eröffnungsfehler. Spätere Partiefehler bleiben getrennt.</span>
                </label>
                <div>
                  <span style={fieldLabelStyle}>Wiederholungsabstände (Preset)</span>
                  <select
                    value={scheduleDraft.preset}
                    onChange={(e) => {
                      const preset = e.target.value as ReviewScheduleConfig['preset'];
                      setScheduleDraft({ mode: 'preset', preset });
                      setCustomDaysInput('');
                    }}
                    style={inputStyle}
                  >
                    <option value="frequent">Häufig — 10 min · 1 · 2 · 4 · 7 · 14 Tage</option>
                    <option value="normal">Normal — 10 min · 1 · 3 · 7 · 14 · 30 Tage (Standard)</option>
                    <option value="relaxed">Entspannt — 10 min · 2 · 5 · 10 · 21 · 45 Tage</option>
                  </select>
                  <span style={hintStyle}>
                    Aktive Leiter: {scheduleIntervalsMs(scheduleDraft).map(formatIntervalMs).join(' · ')}
                  </span>
                </div>
                <div>
                  <span style={fieldLabelStyle}>Eigene Intervalle (Tage, kommagetrennt)</span>
                  <input
                    type="text"
                    value={customDaysInput}
                    onChange={(e) => handleCustomDaysChange(e.target.value)}
                    placeholder="z. B. 1, 3, 7, 14, 30"
                    style={inputStyle}
                  />
                  <span style={hintStyle}>
                    Mindestens 2 Stufen; kürzeste 10 min, längste 365 Tage; max. 8 Stufen. Leer = Preset.
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', color: '#a8a6a0', lineHeight: 1.5, flex: '1 1 220px' }}>
                    Preset-Wechsel ändert bestehende Fälligkeiten nicht — „Neu berechnen“ wendet die angezeigte
                    Leiter an (jede Karte bleibt in ihrer Stufe, nur dueAt wandert).
                  </span>
                  <button className="btn-secondary" onClick={handleRecalculate} disabled={recalcBusy} style={{ flexShrink: 0 }}>
                    <Save size={16} />
                    <span>{recalcBusy ? 'Berechne …' : 'Neu berechnen'}</span>
                  </button>
                </div>
                {recalcMsg && <div style={hintStyle}>{recalcMsg}</div>}
              </Section>
            </>
          )}

          {activeSection === 'data' && (
            <Section title="Daten & Datenschutz">
              <div className="settings-data-card">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Datenpfad</div>
                  <div style={{ fontSize: '0.78rem', color: '#a8a6a0', wordBreak: 'break-all', lineHeight: 1.4, marginTop: '4px' }}>
                    {dataPath || 'Datenpfad wird geladen …'}
                  </div>
                </div>
                <div className="settings-data-actions">
                  <button className="btn-secondary" onClick={handleOpenDataFolder}>
                    <HardDrive size={16} />
                    <span>Ordner öffnen</span>
                  </button>
                  <button className="btn-secondary" onClick={() => void handleBackup()} disabled={backupBusy}>
                    <Save size={16} />
                    <span>{backupBusy ? 'Erstellt Backup …' : 'Backup erstellen'}</span>
                  </button>
                  <button className="btn-secondary" onClick={() => void handleExport()} disabled={backupBusy}>Vollständig exportieren</button>
                  <button className="btn-secondary" onClick={() => void handleRestore()} disabled={backupBusy}>Backup wiederherstellen</button>
                </div>
              </div>
              <span style={hintStyle}>
                Alle Daten liegen lokal auf diesem Gerät (Partien, Lernfortschritte, Einstellungen). Kein Passwort
                und keine Zugangsdaten werden gespeichert, geloggt oder exportiert. Partien importieren über
                Archiv → PGN-Import. „Backup erstellen“ sichert Datendateien und Lernspeicher im Datenordner.
                „Vollständig exportieren“ enthält Partien, Profil, Einstellungen, Kartenhistorie und Eröffnungsfortschritt
                in einer portablen Datei mit Prüfsumme. Beim Wiederherstellen werden die bisherigen Daten ersetzt;
                vorher entsteht eine Sicherung. Der lokale Engine-Dateipfad bleibt erhalten.
                Laufende Importaufträge werden nicht aus dem Export gestartet.
              </span>
              {backupMsg && <div style={hintStyle}>{backupMsg}</div>}
            </Section>
          )}
        </div>

        {/* Sticky Footer Save Action */}
        <div className="settings-modal-footer">
          {saveError ? (
            <span style={{ color: '#e06c5a', fontSize: '0.86rem', fontWeight: 600 }}>
              {saveError}
            </span>
          ) : savedSuccess ? (
            <span style={{ color: '#81b64c', fontSize: '0.86rem', fontWeight: 600 }}>
              Einstellungen erfolgreich gespeichert!
            </span>
          ) : <span />}

          <button className="btn-primary" onClick={handleSave} disabled={saving} style={{ padding: '10px 24px' }}>
            <Save size={16} />
            <span>{saving ? 'Speichert…' : 'Speichern'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
