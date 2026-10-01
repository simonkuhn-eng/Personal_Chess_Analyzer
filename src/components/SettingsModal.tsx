import React, { useEffect, useState } from 'react';
import { AppSettings } from '../types/chess';
import { X, FolderOpen, FileCode, CheckCircle, AlertTriangle, Save, CloudDownload, HardDrive } from 'lucide-react';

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
  const [depth, setDepth] = useState(settings.engineDepth);
  const [threads, setThreads] = useState(settings.engineThreads);
  const [hashMb, setHashMb] = useState(settings.engineHashMb);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [bestArrows, setBestArrows] = useState(settings.showBestMoveArrows);
  const [threatArrows, setThreatArrows] = useState(settings.showThreatArrows);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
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
        playerName: playerName.trim() || 'PlayerA',
        chessComUsername: chessComUsername.trim(),
        lichessUsername: lichessUsername.trim(),
        engineDepth: depth,
        engineThreads: threads,
        engineHashMb: hashMb,
        soundEnabled,
        showBestMoveArrows: bestArrows,
        showThreatArrows: threatArrows,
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
      <div role="dialog" aria-modal="true" aria-label="Einstellungen" className="modal-content" style={{ maxWidth: '600px' }}>
        <div className="modal-header">
          <h2 className="modal-title">Einstellungen</h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Phase 6: vertikales Scrollen bei 600 px Breite */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '22px', maxHeight: '64vh', overflowY: 'auto', paddingRight: '4px' }}>
          {/* ─── Konten & Synchronisierung ─── */}
          <Section title="Konten & Synchronisierung">
            <div>
              <label style={fieldLabelStyle}>Dein Spielername (lokales Profil)</label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="PlayerA"
                style={inputStyle}
              />
              <span style={hintStyle}>
                Lokales Profil: unterscheidet deine Züge und Fehler-Cluster von Gegnern. Import und Statistiken
                ordnen Partien über exakte Namensgleichheit zu — keine Teilstring-Matches.
              </span>
            </div>

            {/* Phase 6: getrennte Plattform-Konten — keine Auto-Migration aus dem
                Spielerprofil (Quelle nicht eindeutig ermittelbar, Brief-Punkt 3) */}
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
          </Section>

          {/* ─── Analyse ─── */}
          <Section title="Analyse">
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

            <div style={{ display: 'flex', gap: '12px' }}>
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

            {/* Stockfish Engine Status & Management */}
            <div style={{ background: '#24231e', border: '1px solid #2e2b24', borderRadius: '10px', padding: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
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

              <div style={{ fontSize: '0.82rem', color: '#a8a6a0', marginBottom: '12px', lineHeight: '1.4' }}>
                Pfad: <code style={{ color: '#ffffff', background: '#161512', padding: '2px 6px', borderRadius: '4px' }}>{engineStatus.path}</code>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button className="btn-secondary" onClick={onOpenEngineFolder} style={{ flex: 1, minWidth: '180px' }}>
                  <FolderOpen size={16} />
                  <span>Engine-Ordner öffnen</span>
                </button>
                <button className="btn-secondary" onClick={onSelectStockfishFile} style={{ flex: 1, minWidth: '180px' }}>
                  <FileCode size={16} />
                  <span>stockfish.exe auswählen...</span>
                </button>
              </div>

              <div style={{ marginTop: '10px', fontSize: '0.78rem', color: '#7d7b74' }}>
                Tipp: Lade die Windows x86-64-avx2 Version von{' '}
                <span style={{ color: '#81b64c' }}>stockfishchess.org</span> herunter und platziere sie im Ordner <code>engine/stockfish.exe</code>.
              </div>
            </div>
            <span style={hintStyle}>
              Eine automatische Reanalyse läuft nur auf ausdrückliche Aktion — gespeicherte Partien werden nie im
              Hintergrund überschrieben.
            </span>
          </Section>

          {/* ─── Brett & Darstellung ─── */}
          <Section title="Brett & Darstellung">
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
              <span>
                <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Beste Züge (grüne Pfeile)</span>
                <span style={{ display: 'block', fontSize: '0.78rem', color: '#a8a6a0', marginTop: '2px' }}>
                  Grün = legaler Engine-Bestzug aus der sichtbaren Stellung.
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

          {/* ─── Daten & Datenschutz ─── */}
          <Section title="Daten & Datenschutz">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#ffffff' }}>Datenpfad</div>
                <div style={{ fontSize: '0.78rem', color: '#a8a6a0', wordBreak: 'break-all', lineHeight: 1.4 }}>
                  {dataPath || 'Datenpfad wird geladen …'}
                </div>
              </div>
              <button className="btn-secondary" onClick={handleOpenDataFolder} style={{ flexShrink: 0 }}>
                <HardDrive size={16} />
                <span>Ordner öffnen</span>
              </button>
            </div>
            <span style={hintStyle}>
              Alle Daten liegen lokal auf diesem Gerät (Partien, Lernfortschritte, Einstellungen). Kein Passwort
              und keine Zugangsdaten werden gespeichert, geloggt oder exportiert. Partien importieren über
              Archiv → PGN-Import. Backup/Export folgt in einem späteren Schritt.
            </span>
          </Section>

          {/* Save Button */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '10px' }}>
            {saveError ? (
              <span style={{ color: '#e06c5a', fontSize: '0.88rem', fontWeight: 600 }}>
                {saveError}
              </span>
            ) : savedSuccess ? (
              <span style={{ color: '#81b64c', fontSize: '0.88rem', fontWeight: 600 }}>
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
    </div>
  );
};
