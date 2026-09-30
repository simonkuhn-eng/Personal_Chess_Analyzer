import React, { useEffect, useState } from 'react';
import { AppSettings } from '../types/chess';
import { X, FolderOpen, FileCode, CheckCircle, AlertTriangle, Save, CloudDownload } from 'lucide-react';

interface SettingsModalProps {
  settings: AppSettings;
  engineStatus: { installed: boolean; path: string; engineName: string; ready?: boolean };
  onClose: () => void;
  onSave: (newSettings: Partial<AppSettings>) => void | Promise<void>;
  onOpenEngineFolder: () => void;
  onSelectStockfishFile: () => Promise<string | null>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  engineStatus,
  onClose,
  onSave,
  onOpenEngineFolder,
  onSelectStockfishFile,
}) => {
  const [playerName, setPlayerName] = useState(settings.playerName);
  const [depth, setDepth] = useState(settings.engineDepth);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // T16: chess.com-Pipeline — letzter erfolgreicher Sync + Retry-Aktion
  const [lastSync, setLastSync] = useState<{ username: string; at: number; savedCount: number; failedCount: number; newCount: number } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.chesscom.listJobs) return;
    api.chesscom.listJobs().then((data) => setLastSync(data.lastSync || null)).catch(() => undefined);
  }, []);
  // T21: Escape schließt den Dialog (konsistent mit dem X-Button)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const handleRetrySync = async () => {
    const api = window.electronAPI;
    if (!api?.chesscom.createJob || syncBusy) return;
    setSyncBusy(true);
    setSyncMsg(null);
    try {
      await api.chesscom.createJob(settings.playerName.trim(), 30);
      window.dispatchEvent(new Event('pca-pipeline-kick'));
      setSyncMsg('Hintergrund-Sync gestartet — neue Partien erscheinen automatisch im Archiv.');
    } catch (err) {
      setSyncMsg(`Fehler: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncBusy(false);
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
        engineDepth: depth,
        soundEnabled,
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.');
    } finally {
      setSaving(false);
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

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Player Name */}
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#ffffff', marginBottom: '6px' }}>
              Dein Spielername (Chess.com / Lichess)
            </label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="PlayerA"
              style={{
                width: '100%',
                backgroundColor: '#161512',
                border: '1px solid #2e2b24',
                borderRadius: '8px',
                padding: '10px 14px',
                color: '#ffffff',
                fontSize: '0.9rem',
              }}
            />
            <span style={{ fontSize: '0.78rem', color: '#a8a6a0', marginTop: '4px', display: 'block' }}>
              Wird verwendet, um deine Züge und Fehler-Cluster automatisch von Gegnern zu unterscheiden.
            </span>
          </div>

          {/* Stockfish Engine Status & Management */}
          <div style={{ background: '#24231e', border: '1px solid #2e2b24', borderRadius: '10px', padding: '16px' }}>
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

          {/* Engine Analysis Depth */}
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#ffffff', marginBottom: '6px' }}>
              Standard-Analysetiefe
            </label>
            <select
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              style={{
                width: '100%',
                backgroundColor: '#161512',
                border: '1px solid #2e2b24',
                borderRadius: '8px',
                padding: '10px 14px',
                color: '#ffffff',
                fontSize: '0.9rem',
              }}
            >
              <option value={12}>Tiefe 12 (Sehr schnell)</option>
              <option value={14}>Tiefe 14 (Ausgewogen & genau - Empfohlen)</option>
              <option value={18}>Tiefe 18 (Tiefgründige Meister-Analyse)</option>
            </select>
          </div>

          {/* Sounds Toggle */}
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

          {/* T16: chess.com-Pipeline — letzter Sync + Retry */}
          <div style={{ marginTop: '18px', paddingTop: '14px', borderTop: '1px solid #2e2b24' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#ffffff', marginBottom: '4px' }}>chess.com-Synchronisation</div>
            <div style={{ fontSize: '0.78rem', color: '#a8a6a0', marginBottom: '10px', lineHeight: '1.4' }}>
              {lastSync
                ? `Letzter erfolgreicher Sync: ${new Date(lastSync.at).toLocaleString('de-DE')} — ${lastSync.newCount} neu gespeichert, ${lastSync.failedCount} fehlgeschlagen (${lastSync.username}).`
                : 'Noch kein automatischer Sync durchgeführt. Neue Partien werden als Hintergrund-Job analysiert.'}
            </div>
            <button className="btn-secondary" onClick={handleRetrySync} disabled={syncBusy || !settings.playerName.trim()} style={{ width: '100%' }}>
              <CloudDownload size={16} />
              <span>{syncBusy ? 'Startet …' : lastSync ? 'Erneut synchronisieren' : 'Jetzt synchronisieren'}</span>
            </button>
            {syncMsg && <div style={{ fontSize: '0.78rem', color: '#a8a6a0', marginTop: '6px' }}>{syncMsg}</div>}
          </div>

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
