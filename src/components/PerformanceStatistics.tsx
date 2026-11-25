import React, { useState } from 'react';
import { BarChart3, CalendarDays, ChevronDown, Globe2, Hourglass, Timer, Zap } from 'lucide-react';
import type { PerformanceOverview, StatisticsFilter, TimeControlPerformance } from '../types/statistics';
import { PLATFORM_LABELS } from '../utils/statisticsFilter';
import { TIME_CONTROL_LABELS, TIME_CONTROL_ORDER } from '../utils/timeControl';
import { AnalysisList } from './AnalysisList';

export const StatisticsFilters: React.FC<{ filter: StatisticsFilter; busy?: boolean; onChange: (filter: StatisticsFilter) => void }> = ({ filter, busy, onChange }) => (
  <section className="statistics-toolbar" aria-label="Statistikfilter" aria-busy={busy}>
    <h2><BarChart3 size={22} /> Statistik & Diagnose</h2>
    <div className="statistics-filter-controls">
      <label><CalendarDays size={16} /><span className="sr-only">Statistikzeitraum</span><select aria-label="Statistikzeitraum" value={filter.days} onChange={event => onChange({ ...filter, days: Number(event.target.value) as StatisticsFilter['days'] })}>
        <option value="0">Gesamter Zeitraum</option>{[7, 30, 90, 365].map(days => <option key={days} value={days}>Letzte {days} Tage</option>)}
      </select></label>
      <label><Globe2 size={16} /><span className="sr-only">Statistikplattform</span><select aria-label="Statistikplattform" value={filter.platform} onChange={event => onChange({ ...filter, platform: event.target.value as StatisticsFilter['platform'] })}>
        <option value="all">Alle Plattformen</option>{Object.entries(PLATFORM_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label><Timer size={16} /><span className="sr-only">Statistikbedenkzeit</span><select aria-label="Statistikbedenkzeit" value={filter.timeControl} onChange={event => onChange({ ...filter, timeControl: event.target.value as StatisticsFilter['timeControl'] })}>
        <option value="all">Alle Bedenkzeiten</option>{TIME_CONTROL_ORDER.map(kind => <option key={kind} value={kind}>{TIME_CONTROL_LABELS[kind]}</option>)}
      </select></label>
    </div>
  </section>
);

const percent = (value: number | null) => value === null ? '—' : `${value.toLocaleString('de-DE')} %`;
const dateLabel = (date: string) => new Date(date).toLocaleDateString('de-DE');
function RatingChart({ row, onOpen }: { row: TimeControlPerformance; onOpen: (id: string, ply: number) => void }) {
  const points = row.rating.history.slice(-120);
  if (!points.length) return <p className="statistics-note">Keine zeitlich zuordenbaren Ratingwerte aus dieser Quelle vorhanden.</p>;
  const values = points.map(point => point.rating), min = Math.min(...values) - 15, max = Math.max(...values) + 15;
  const first = Date.parse(points[0].at), span = Date.parse(points.at(-1)!.at) - first;
  const x = (at: string) => span ? 45 + (Date.parse(at) - first) / span * 710 : 400;
  const y = (rating: number) => 130 - (rating - min) / (max - min) * 110;
  return <div className="statistics-rating-chart">
    <p><strong>Rating aus Partien</strong> · {row.rating.samples} Beobachtungen{row.rating.history.length > 120 ? ' · Verlauf der letzten 120 Werte' : ''}</p>
    <svg viewBox="0 0 800 160" role="img" aria-label={`Ratingverlauf ${PLATFORM_LABELS[row.platform]} ${TIME_CONTROL_LABELS[row.timeControl]} ${row.account}`}>
      <title>Eigene PGN-Ratings vor der jeweiligen Partie. Punkte öffnen die Partie.</title>
      <text x="5" y="25">{max - 15}</text><text x="5" y="135">{min + 15}</text>
      <path d={points.map((point, index) => `${index ? 'L' : 'M'} ${x(point.at)} ${y(point.rating)}`).join(' ')} />
      {points.map(point => <a href="#" key={point.at} aria-label={`Partie vom ${dateLabel(point.at)}, Rating ${point.rating}`} onClick={event => { event.preventDefault(); onOpen(point.gameId, 0); }}>
        <circle cx={x(point.at)} cy={y(point.rating)} r="4"><title>{dateLabel(point.at)} · {point.rating} · Partie öffnen</title></circle>
      </a>)}
      <text x="45" y="156">{dateLabel(points[0].at)}</text><text x="755" y="156" textAnchor="end">{dateLabel(points.at(-1)!.at)}</text>
    </svg>
  </div>;
}

export const PerformanceStatistics: React.FC<{ overview: PerformanceOverview; openingWindow: number; onOpenGameAt: (id: string, ply: number) => void }> = ({ overview, openingWindow, onOpenGameAt }) => {
  const [expanded, setExpanded] = useState<string | null>(null);
  return <section className="performance-statistics" aria-label="Leistung nach Bedenkzeit">
    <AnalysisList title="Deine Spielstatistik" count={overview.rows.length} noun="Bedenkzeiten / Konten" description={<>{overview.selectedGames} gespeicherte Partien · {overview.analyzedGames} vollständig analysiert. Alle Filter gelten auch für die Diagnose darunter.</>}>
    {!!overview.excludedUndated && <p className="statistics-note">{overview.excludedUndated} Partien ohne verlässliches Spieldatum sind im gewählten Zeitraum ausgeblendet.</p>}
    {!overview.rows.length ? <p className="statistics-empty">Keine eigenen Partien für diese Auswahl. Wähle einen anderen Zeitraum oder eine andere Plattform.</p> : <div className="statistics-table-wrap"><table>
      <thead><tr><th>Bedenkzeit / Konto</th><th>Partien & Ergebnisse</th><th>Rating aus Partien</th><th>Genauigkeit</th><th>Fehler / Partie</th><th><span className="sr-only">Details</span></th></tr></thead>
      <tbody>{overview.rows.map(row => {
        const open = expanded === row.id;
        const Icon = row.timeControl === 'bullet' || row.timeControl === 'blitz' ? Zap : row.timeControl === 'daily' ? CalendarDays : row.timeControl === 'unknown' ? Hourglass : Timer;
        return <React.Fragment key={row.id}><tr data-performance-row={row.id}>
          <td><div className={'statistics-speed statistics-speed-' + row.timeControl}><Icon size={23} /><div><strong>{TIME_CONTROL_LABELS[row.timeControl]}</strong><small>{PLATFORM_LABELS[row.platform]} · {row.account}</small></div></div></td>
          <td><strong>{row.games}</strong><small>{row.wins} S · {row.losses} N · {row.draws} R{row.unfinished ? ` · ${row.unfinished} offen` : ''}</small><small>{row.winRate === null ? 'Keine abgeschlossenen Partien' : `${percent(row.winRate)} Siege`}</small></td>
          <td><strong>{row.rating.latest ?? '—'}</strong><small className={row.rating.delta === null || !row.rating.delta ? '' : row.rating.delta > 0 ? 'statistics-up' : 'statistics-down'}>{row.rating.ambiguous ? 'Reihenfolge unklar' : row.rating.delta === null ? 'Kein vergleichbarer Verlauf' : `${row.rating.delta > 0 ? '+' : ''}${row.rating.delta} im Zeitraum`}</small></td>
          <td><strong className={row.accuracy === null ? '' : 'statistics-accuracy'}>{percent(row.accuracy)}</strong><small>{row.analyzedGames} analysiert</small></td>
          <td><strong>{row.errorsPerGame?.toLocaleString('de-DE') ?? '—'}</strong><small>{row.analyzedGames ? `${row.errors} erkannte Fehler` : 'Noch nicht auswertbar'}</small></td>
          <td><button className="statistics-expand" aria-label={`Details ${TIME_CONTROL_LABELS[row.timeControl]} ${PLATFORM_LABELS[row.platform]} ${row.account}`} aria-expanded={open} onClick={() => setExpanded(open ? null : row.id)}><ChevronDown size={19} /></button></td>
        </tr>{open && <tr className="statistics-expanded"><td colSpan={6}>
          <div className="statistics-detail-grid"><RatingChart row={row} onOpen={onOpenGameAt} /><div className="statistics-phases">
            {(['opening', 'middlegame', 'endgame'] as const).map(phase => <div key={phase}><span>{phase === 'opening' ? `Eröffnung · Züge 1–${openingWindow}` : phase === 'middlegame' ? 'Mittelspiel' : 'Endspiel'}</span><strong>{percent(row.phases[phase].accuracy)}</strong><small>{row.phases[phase].decisions ? `Partien: ${row.phases[phase].games} · Entscheidungen: ${row.phases[phase].decisions} · Fehler: ${row.phases[phase].errors}` : 'Keine auswertbaren Entscheidungen'}</small></div>)}
          </div></div>
          <p className="statistics-note">Erkannte brillante Züge: {row.brilliantMoves} · Verpasste Chancen: {row.missedChances}. Phasenwerte zählen nur eigene, nicht erzwungene Entscheidungen. Endspiel nach Materialheuristik; fehlende Phasen bleiben leer.</p>
        </td></tr>}</React.Fragment>;
      })}</tbody>
    </table></div>}
    <div className="statistics-footnotes"><p>Rating = eigener Wert vor der letzten zeitlich zuordenbaren Partie mit Ratingangabe; Veränderung = letzte minus erste Beobachtung im gewählten Zeitraum. Plattformen, Konten und Bedenkzeiten bleiben getrennt.</p><p>Genauigkeit und Fehler basieren nur auf vollständigen Analysen. Fehler umfassen Ungenauigkeiten, gröbere Fehler, Patzer und verpasste Chancen ohne Doppelzählung. Bedenkzeit aus Importdaten; ohne Zeitklasse aus Grundzeit plus 40 Inkrementen geschätzt.</p></div>
    </AnalysisList>
    <details className="statistics-highlights"><summary>Erkannte brillante Züge · {overview.brilliantMoves} <span>Verpasste Chancen · {overview.missedChances}</span></summary>
      <p className="statistics-note">Brillante Züge basieren auf bereits vorliegenden Opferprüfungen. Weitere Treffer können nach einer Prüfung im Archiv hinzukommen.</p>
      {!overview.brilliantExamples.length ? <p className="statistics-note">Keine erkannten brillanten Züge in dieser Auswahl.</p> : <div className="statistics-example-list">{overview.brilliantExamples.map(example => <button className="btn-secondary" key={`${example.gameId}:${example.ply}`} onClick={() => onOpenGameAt(example.gameId, example.ply - 1)}>{example.moveNumber}. {example.san} · gegen {example.opponent} · {PLATFORM_LABELS[example.platform]}</button>)}</div>}
    </details>
  </section>;
};
