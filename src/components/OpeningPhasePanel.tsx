import React, { useState } from 'react';
import type { OpeningFocus, OpeningPhaseStats } from '../types/chess';
import { AnalysisList } from './AnalysisList';

interface Props {
  rows: OpeningPhaseStats[];
  windowMoves: number;
  onWindowChange: (moves: number) => Promise<void> | void;
  onErrors: (focus: OpeningFocus, moves: number) => void;
  onResponses: (focus: OpeningFocus) => void;
  onOpenGameAt: (gameId: string, ply: number) => void;
}

export const OpeningPhasePanel: React.FC<Props> = ({ rows, windowMoves, onWindowChange, onErrors, onResponses, onOpenGameAt }) => {
  const [query, setQuery] = useState('');
  const [color, setColor] = useState('all');
  const [order, setOrder] = useState('frequent');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filtered = rows.filter(row => (color === 'all' || row.color === color) && `${row.name} ${row.eco || ''} ${row.positionLabel}`.toLowerCase().includes(query.toLowerCase()));
  const visible = [...filtered].sort((a, b) => order === 'frequent' ? b.games - a.games || b.gamesWithErrors - a.gamesWithErrors :
    Number(b.games >= 5) - Number(a.games >= 5) || (a.games >= 5 && b.games >= 5 ? b.gamesWithErrors / b.games - a.gamesWithErrors / a.games : b.games - a.games) || b.games - a.games);
  const changeWindow = async (value: number) => {
    setSaving(true); setError(null);
    try { await onWindowChange(value); }
    catch { setError('Das Auswertungsfenster konnte nicht gespeichert werden.'); }
    finally { setSaving(false); }
  };
  return <section className="opening-phase-panel" aria-label="Eröffnungsqualität">
    <div className="opening-phase-heading"><div><h3>Deine Eröffnungsphase</h3><p>Nur deine eigenen Züge 1–{windowMoves}. Spätere Fehler und die Gesamtgenauigkeit der Partie zählen hier nicht.</p></div>
      <label>Auswerten bis Zug <select aria-label="Eröffnungsphase bis Zug" value={windowMoves} disabled={saving} onChange={event => void changeWindow(Number(event.target.value))}>
        {[8, 10, 12, 15, 20].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label></div>
    <AnalysisList title="Aufbauten und Varianten" count={rows.length} noun="Aufbauten">
    <p className="opening-phase-note">Das Zugfenster ist eine praktische Grenze. Das Verlassen des Eröffnungsbuchs allein ist kein Fehler. Fehlerquote umfasst Ungenauigkeiten, gröbere Fehler, Patzer und verpasste Chancen; erzwungene Züge werden ausgelassen.</p>
    <div className="opening-phase-controls">
      <input aria-label="Eröffnungsaufbau suchen" placeholder="Aufbau oder Variante suchen" value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Spielseite filtern" value={color} onChange={event => setColor(event.target.value)}><option value="all">Beide Spielseiten</option><option value="w">Mit Weiß</option><option value="b">Mit Schwarz</option></select>
      <select aria-label="Eröffnungsstatistik sortieren" value={order} onChange={event => setOrder(event.target.value)}><option value="frequent">Häufigste zuerst</option><option value="errors">Fehlerquote · ab 5 Partien</option></select>
    </div>
    {error && <p role="alert">{error}</p>}
    {!visible.length ? <p className="opening-phase-note">Keine passenden eigenen Eröffnungsdaten. Benötigt werden vollständig analysierte Standardpartien aus der Grundstellung.</p> : <div className="opening-phase-table-wrap"><table>
      <thead><tr><th>Aufbau / Variante</th><th>Du spielst</th><th>Partien</th><th>Mit Eröffnungsfehlern</th><th>Eröffnungsgenauigkeit</th><th>Gezielt üben</th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.id} data-opening-focus={row.id}>
        <td><strong>{row.name}</strong><small>{row.positionLabel}</small>
          <small className="opening-phase-confidence">{row.games === 1 ? 'Einzelbeobachtung' : row.games < 5 ? 'Wenige Partien · noch keine gesicherte Schwachstelle' : `Basis: ${row.games} Partien`}</small>
          {!!row.examples.length && <details><summary>Beispielzüge ansehen</summary>{row.examples.map(example => <button className="opening-phase-example" key={`${example.gameId}:${example.ply}`} onClick={() => onOpenGameAt(example.gameId, example.ply - 1)}>{example.moveNumber}. {example.san} · Stellung davor öffnen</button>)}</details>}
        </td>
        <td>{row.color === 'w' ? 'Weiß' : 'Schwarz'}</td><td>{row.games}</td>
        <td title={`${row.inaccuracies} Ungenauigkeiten · ${row.mistakes} gröbere Fehler · ${row.blunders} Patzer · ${row.misses} verpasste Chancen`}><strong>{row.gamesWithErrors}/{row.games} · {Math.round(row.gamesWithErrors / row.games * 100)} %</strong><small>{row.errors} Fehler im Zugfenster</small></td>
        <td>{row.avgAccuracy === null ? '—' : `${row.avgAccuracy} %`}<small>{row.decisions} eigene Entscheidungen</small></td>
        <td><div className="opening-phase-actions"><button className="btn-secondary" disabled={!row.errors} onClick={() => onErrors(row, windowMoves)}>Eröffnungsfehler ansehen</button><button className="btn-primary" onClick={() => onResponses(row)}>Antworten trainieren</button></div></td>
      </tr>)}</tbody>
    </table></div>}
    </AnalysisList>
  </section>;
};
