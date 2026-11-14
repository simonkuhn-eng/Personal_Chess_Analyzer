import React, { useEffect, useRef, useState } from 'react';
import { ArchiveItem } from '../types/chess';
import { resolvePlayerColor } from '../utils/moveInsights';
import { Search, FolderKanban, Trash2, ChevronRight, Trophy, Plus, CloudDownload } from 'lucide-react';
import { QualityBadge } from './QualityBadge';
import { needsBrilliantScan, scanBrilliantMoves } from '../utils/brilliantMoves';

interface ArchiveViewProps {
  games: ArchiveItem[];
  onOpenGame: (id: string, ply?: number) => void;
  onDeleteGame: (id: string) => void;
  onNewImport: () => void;
  onChessComImport: () => void;
  targetPlayer: string;
  engineDepth: number;
  onArchiveUpdated: () => void;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  games,
  onOpenGame,
  onDeleteGame,
  onNewImport,
  onChessComImport,
  targetPlayer,
  engineDepth,
  onArchiveUpdated,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterResult, setFilterResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all');
  const [onlyBrilliant, setOnlyBrilliant] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const scanEpoch = useRef(0);
  useEffect(() => {
    setScanning(false);
    setScanMessage('');
    return () => { scanEpoch.current++; };
  }, [targetPlayer]);
  const ownBrilliants = (game: ArchiveItem) => {
    const color = resolvePlayerColor(game.white, game.black, targetPlayer);
    return color ? (game.brilliantMoves || []).filter(move => move.color === color) : [];
  };
  const unchecked = games.filter(game => resolvePlayerColor(game.white, game.black, targetPlayer) && needsBrilliantScan(game, engineDepth));
  const totalBrilliant = games.reduce((sum, game) => sum + ownBrilliants(game).length, 0);
  const scanArchive = async () => {
    const api = window.electronAPI;
    if (!api) { setScanMessage('Für die Prüfung ist die Desktop-App mit Stockfish erforderlich.'); return; }
    const epoch = ++scanEpoch.current;
    setScanning(true);
    let saved = 0;
    try {
      for (const item of unchecked) {
        if (epoch !== scanEpoch.current) return;
        setScanMessage(`Prüfe Partie ${saved + 1} von ${unchecked.length} …`);
        const game = await api.db.getGame(item.id);
        if (!game) continue;
        const checked = await scanBrilliantMoves(game, api.engine, engineDepth, () => epoch !== scanEpoch.current);
        if (epoch !== scanEpoch.current) return;
        await api.db.saveGame(checked);
        saved++;
      }
      if (epoch === scanEpoch.current) setScanMessage(`${saved} Partien geprüft. Unvollständige Prüfungen können erneut gestartet werden.`);
    } catch (error) {
      if (epoch === scanEpoch.current) setScanMessage(`Prüfung gestoppt: ${error instanceof Error ? error.message : String(error)} (${saved} Partien gespeichert).`);
    } finally {
      if (epoch === scanEpoch.current) { setScanning(false); onArchiveUpdated(); }
    }
  };

  const filteredGames = games.filter((g) => {
    if (onlyBrilliant && ownBrilliants(g).length === 0) return false;
    const term = searchTerm.toLowerCase();
    const matchesSearch =
      g.white.toLowerCase().includes(term) ||
      g.black.toLowerCase().includes(term) ||
      (g.openingName && g.openingName.toLowerCase().includes(term)) ||
      (g.eco && g.eco.toLowerCase().includes(term));

    if (!matchesSearch) return false;

    if (filterResult === 'all') return true;
    // T13: exakter Resolver — Substring-Match würde 'PlayerA' mit
    // 'PlayerOther' verwechseln; ohne eigenen Spieler keine Farbannahme.
    const userColor = resolvePlayerColor(g.white, g.black, targetPlayer);

    if (filterResult === 'win') {
      return (g.result === '1-0' && userColor === 'w') || (g.result === '0-1' && userColor === 'b');
    }
    if (filterResult === 'loss') {
      return (g.result === '0-1' && userColor === 'w') || (g.result === '1-0' && userColor === 'b');
    }
    if (filterResult === 'draw') {
      return g.result === '1/2-1/2';
    }
    return true;
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Controls */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        {/* Search */}
        <div style={{ position: 'relative', flex: 1, maxWidth: '400px' }}>
          <Search
            size={18}
            color="#a8a6a0"
            style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Nach Gegner, Eröffnung oder ECO suchen..."
            style={{
              width: '100%',
              backgroundColor: '#1c1b18',
              border: '1px solid #2e2b24',
              borderRadius: '8px',
              padding: '10px 14px 10px 38px',
              color: '#ffffff',
              fontSize: '0.88rem',
            }}
          />
        </div>

        {/* Filter Pills */}
        <div style={{ display: 'flex', gap: '8px' }}>
          {(['all', 'win', 'loss', 'draw'] as const).map((mode) => (
            <button
              key={mode}
              className={`nav-btn ${filterResult === mode ? 'active' : ''}`}
              onClick={() => setFilterResult(mode)}
              style={{ padding: '6px 14px', fontSize: '0.82rem' }}
            >
              {mode === 'all' && 'Alle Partien'}
              {mode === 'win' && 'Siege'}
              {mode === 'loss' && 'Niederlagen'}
              {mode === 'draw' && 'Remis'}
            </button>
          ))}
        </div>

        <button className="btn-secondary" onClick={onChessComImport} style={{ padding: '8px 16px' }} title="Alle neuen Partien des Monats von chess.com laden">
          <CloudDownload size={16} />
          <span>Neue chess.com-Partien</span>
        </button>

        <button className="btn-primary" onClick={onNewImport} style={{ padding: '8px 16px' }}>
          <Plus size={16} />
          <span>PGN importieren</span>
        </button>
      </div>

      <div className="archive-highlights-bar">
        <label className="archive-brilliant-filter"><input type="checkbox" checked={onlyBrilliant} onChange={event => setOnlyBrilliant(event.target.checked)} /><QualityBadge quality="brilliant" /> Nur eigene brillante Partien <span>({totalBrilliant} Züge)</span></label>
        <span className="archive-brilliant-description" title="Lokale, konservative Bewertung: sehr guter Zug mit Figurenopfer und bestätigter Kompensation; kein bereits klar gewinnender Zug ohne Opfer. Keine exakte Nachbildung der Chess.com-Klassifizierung.">Sehr gutes Figurenopfer mit Kompensation</span>
        {scanning ? <button className="btn-secondary" onClick={() => { scanEpoch.current++; setScanning(false); setScanMessage('Prüfung abgebrochen. Bereits gespeicherte Ergebnisse bleiben erhalten.'); onArchiveUpdated(); }}>Abbrechen</button> :
          <button className="btn-secondary" disabled={!unchecked.length} onClick={() => void scanArchive()} title="Prüft vorhandene Analysen auf brillante Züge; nur mögliche Figurenopfer benötigen zusätzliche Engine-Suchen.">Brillanz prüfen{unchecked.length ? ` (${unchecked.length})` : ''}</button>}
      </div>
      {scanMessage && <p className="archive-scan-status" role="status">{scanMessage}</p>}

      {/* Games Table */}
      <div
        style={{
          flex: 1,
          backgroundColor: '#1c1b18',
          border: '1px solid #2e2b24',
          borderRadius: '12px',
          overflowY: 'auto',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.3)',
        }}
      >
        {filteredGames.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#a8a6a0' }}>
            <FolderKanban size={48} color="#7d7b74" style={{ margin: '0 auto 16px' }} />
            <h3 style={{ color: '#ffffff', marginBottom: '8px' }}>{onlyBrilliant ? 'Keine brillanten Züge in dieser Auswahl' : games.length ? 'Keine passenden Partien' : 'Keine gespeicherten Partien gefunden'}</h3>
            <p style={{ fontSize: '0.9rem', marginBottom: '16px' }}>
              {onlyBrilliant ? 'Vorhandene Partien mit „Brillanz prüfen“ untersuchen. Nicht geprüfte Partien sind mit „–“ gekennzeichnet.' : games.length ? 'Passe die Suche oder die Ergebnisfilter an.' : 'Importiere ein PGN, um Partien automatisch in deiner persönlichen Datenbank abzuspeichern.'}
            </p>
            {!games.length && <button className="btn-primary" onClick={onNewImport} style={{ margin: '0 auto' }}>
              Erste Partie analysieren
            </button>}
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #2b2922', color: '#a8a6a0', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                <th style={{ padding: '14px 18px' }}>Datum</th>
                <th style={{ padding: '14px 18px' }}>Partie</th>
                <th style={{ padding: '14px 18px' }}>Eröffnung</th>
                <th style={{ padding: '14px 18px' }}>Ergebnis</th>
                <th style={{ padding: '14px 18px' }}>Genauigkeit</th>
                <th style={{ padding: '14px 18px' }}>Eigene Patzer</th>
                <th style={{ padding: '14px 18px' }}>Eigene brillante Züge</th>
                <th style={{ padding: '14px 18px', textAlign: 'right' }}>Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {filteredGames.map((game) => {
                // T13: exakter Resolver; bei fremden Partien (Spieler nicht
                // beteiligt) ehrlich "–" statt der falschen Farb-Accuracy.
                const userColor = resolvePlayerColor(game.white, game.black, targetPlayer);
                const brilliants = ownBrilliants(game);
                const playerAcc = userColor === 'w' ? game.accuracyWhite : game.accuracyBlack;
                const isDraw = game.result === '1/2-1/2';
                const isWin = !isDraw && ((game.result === '1-0' && userColor === 'w') || (game.result === '0-1' && userColor === 'b'));

                return (
                  <tr
                    key={game.id}
                    style={{
                      borderBottom: '1px solid #24231e',
                      cursor: 'pointer',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#24231e')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    onClick={() => onOpenGame(game.id)}
                  >
                    <td style={{ padding: '14px 18px', color: '#a8a6a0', fontSize: '0.82rem' }}>
                      {game.date}
                    </td>

                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: 600, color: '#ffffff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>{game.white}</span>
                        <span style={{ color: '#7d7b74' }}>vs</span>
                        <span>{game.black}</span>
                      </div>
                    </td>

                    <td style={{ padding: '14px 18px', color: '#cbc9c4' }}>
                      <div style={{ fontWeight: 600 }}>{game.openingName}</div>
                      <div style={{ fontSize: '0.75rem', color: '#81b64c' }}>{game.eco}</div>
                    </td>

                    <td style={{ padding: '14px 18px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          backgroundColor: isDraw ? 'rgba(213, 164, 80, 0.15)' : isWin ? 'rgba(129, 182, 76, 0.15)' : 'rgba(202, 52, 49, 0.15)',
                          color: isDraw ? '#d5a450' : isWin ? '#81b64c' : '#ff7b78',
                        }}
                      >
                        {isWin && <Trophy size={13} />}
                        {game.result}
                      </span>
                    </td>

                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 800, color: '#81b64c' }}>{userColor ? `${playerAcc}%` : '–'}</span>
                        <div style={{ width: '50px', height: '4px', background: '#2e2b24', borderRadius: '2px', overflow: 'hidden' }}>
                          <div style={{ height: '100%', background: '#81b64c', width: `${userColor ? playerAcc : 0}%` }} />
                        </div>
                      </div>
                    </td>

                    <td style={{ padding: '14px 18px' }}>
                      <span style={{ color: game.blunderCount > 0 ? '#ca3431' : '#81b64c', fontWeight: 700 }}>
                        {userColor ? game.blunderCount : '–'}
                      </span>
                    </td>

                    <td className="archive-brilliant-cell" onClick={event => event.stopPropagation()}>
                      {brilliants.length ? <div className="archive-brilliant-links"><span className="archive-brilliant-count"><QualityBadge quality="brilliant" />{brilliants.length}</span>{brilliants.map(move => <button type="button" className="archive-brilliant-move" key={move.ply} onClick={() => onOpenGame(game.id, move.ply)} title={`Brillanten Zug ${move.moveNumber}${move.color === 'b' ? '…' : '.'} ${move.san} öffnen`}>{move.moveNumber}{move.color === 'b' ? '…' : '.'} {move.san}</button>)}</div> : <span title={userColor && needsBrilliantScan(game, engineDepth) ? 'Noch nicht vollständig auf brillante Züge geprüft' : undefined}>{userColor && !needsBrilliantScan(game, engineDepth) ? '0' : '–'}</span>}
                    </td>

                    <td style={{ padding: '14px 18px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="btn-icon"
                          onClick={() => onOpenGame(game.id)}
                          title="Partie öffnen"
                        >
                          <ChevronRight size={16} />
                        </button>
                        <button
                          className="btn-icon"
                          onClick={() => {
                            if (window.confirm(`Partie ${game.white} vs. ${game.black} wirklich löschen?`)) {
                              onDeleteGame(game.id);
                            }
                          }}
                          title="Löschen"
                        >
                          <Trash2 size={16} color="#ff7b78" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
