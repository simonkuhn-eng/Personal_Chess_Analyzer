import React from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Compass,
  Flame,
  Shield,
  Sparkles,
  Swords,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type {
  CoreMoveQuality,
  DeepDiagnostics,
  MissedIdea,
  MoveQuality,
  TrainingRecommendation,
} from '../types/chess';
import { MISSED_IDEA_LABELS } from '../utils/moveInsights';
import { AnalysisList } from './AnalysisList';

interface DeepDiagnosticsPanelProps {
  diagnostics: DeepDiagnostics;
  onOpenGameAt: (gameId: string, ply: number) => void;
  onTrainMotif: (idea: MissedIdea) => void;
}

const QUALITY_META: Array<{ key: CoreMoveQuality; label: string; color: string }> = [
  { key: 'brilliant', label: 'Brillant', color: '#1fbfa6' },
  { key: 'best', label: 'Bestzug', color: '#81b64c' },
  { key: 'excellent', label: 'Exzellent', color: '#9ec970' },
  { key: 'good', label: 'Gut', color: '#789862' },
  { key: 'inaccuracy', label: 'Ungenauigkeit', color: '#f7c631' },
  { key: 'mistake', label: 'Fehler', color: '#ffa34e' },
  { key: 'blunder', label: 'Patzer', color: '#f13f35' },
  { key: 'miss', label: 'Verpasste Chance', color: '#ff7767' },
];

const CLASSIFICATION_LABELS: Partial<Record<MoveQuality, { label: string; color: string }>> = {
  blunder: { label: 'Patzer', color: '#f13f35' },
  mistake: { label: 'Fehler', color: '#ffa34e' },
  miss: { label: 'Verpasste Chance', color: '#ff7767' },
  inaccuracy: { label: 'Ungenauigkeit', color: '#f7c631' },
};

const PHASE_LABELS: Record<NonNullable<TrainingRecommendation['targetPhase']>, string> = {
  opening: 'Eröffnung',
  middlegame: 'Mittelspiel',
  endgame: 'Endspiel',
};

const PRIORITY_STYLES: Record<TrainingRecommendation['priority'], { label: string; className: string }> = {
  high: { label: 'Priorität Hoch', className: 'is-high' },
  medium: { label: 'Fokus', className: 'is-medium' },
  low: { label: 'Hinweis', className: 'is-low' },
};

const formatNum = (val: number | null, suffix = ''): string =>
  val === null ? '—' : `${val.toLocaleString('de-DE')}${suffix}`;

export const DeepDiagnosticsPanel: React.FC<DeepDiagnosticsPanelProps> = ({
  diagnostics,
  onOpenGameAt,
  onTrainMotif,
}) => {
  const {
    analyzedGames,
    totalDecisions,
    moveZones,
    conversion,
    turningPoints,
    moveQuality,
    pressureProfile,
    opponentStrength,
    opponentStrengthUnknownGames,
    formComparison,
    recommendations,
  } = diagnostics;

  const peakZone = [...moveZones]
    .filter((z) => z.decisions > 0 && z.errors > 0)
    .sort((a, b) => b.errorsPer100 - a.errorsPer100 || b.errors - a.errors)[0];
  const maxZoneErrorsPer100 = Math.max(1, ...moveZones.map((z) => z.errorsPer100));

  const hasAnyEloBucket = opponentStrength.some((b) => b.games > 0);
  const accDeltaPositive = formComparison.accuracyDelta >= 0;
  const errDeltaPositive = formComparison.errorsPer100Delta <= 0;

  return (
    <section className="deep-diagnostics-section" aria-label="Tiefen-Diagnostik">
      {/* 1. Konkrete Trainings-Schwerpunkte */}
      <div className="deep-diag-card deep-diag-rec-card">
        <div className="deep-diag-header">
          <div>
            <h3>
              <Sparkles size={18} color="#d5a450" />
              <span>Priorisierte Trainings-Empfehlungen</span>
            </h3>
            <p>Konkrete Hebel aus {analyzedGames} analysierten Partien ({totalDecisions} eigene Entscheidungen)</p>
          </div>
        </div>
        {recommendations.length === 0 ? (
          <p className="deep-diag-empty">
            Noch keine klaren Fehler-Schwerpunkte erkannt. Analysiere weitere Partien, um datenbasierte Trainingsziele zu erhalten.
          </p>
        ) : (
          <div className="deep-diag-rec-grid">
            {recommendations.map((rec) => {
              const prio = PRIORITY_STYLES[rec.priority];
              const canOpenSample = Boolean(rec.sampleGameId && rec.samplePly !== undefined);
              const canTrainMotif = Boolean(rec.targetMotif);
              return (
                <article key={rec.id} className="deep-diag-rec-item">
                  <div className="deep-diag-rec-badges">
                    <span className={`deep-diag-badge ${prio.className}`}>{prio.label}</span>
                    {rec.targetPhase && <span className="deep-diag-badge is-neutral">{PHASE_LABELS[rec.targetPhase]}</span>}
                    {rec.targetMotif && <span className="deep-diag-badge is-motif">{MISSED_IDEA_LABELS[rec.targetMotif]}</span>}
                  </div>
                  <h4>{rec.title}</h4>
                  <p className="deep-diag-rec-summary">{rec.summary}</p>
                  <div className="deep-diag-rec-evidence">{rec.evidence}</div>
                  {(canOpenSample || canTrainMotif) && (
                    <div className="deep-diag-rec-actions">
                      {canOpenSample && rec.sampleGameId && rec.samplePly !== undefined && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => onOpenGameAt(rec.sampleGameId!, rec.samplePly! - 1)}
                        >
                          <span>{rec.actionLabel}</span>
                          <ArrowRight size={14} />
                        </button>
                      )}
                      {canTrainMotif && rec.targetMotif && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => onTrainMotif(rec.targetMotif!)}
                        >
                          <Target size={14} />
                          <span>{canOpenSample ? `${MISSED_IDEA_LABELS[rec.targetMotif]} üben` : rec.actionLabel}</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Formvergleich & Zugqualitäts-Verteilung */}
      <details className="diag-accordion">
        <summary className="diag-accordion-summary">
          <span className="diag-accordion-title">
            <Activity size={17} color="#81b64c" />
            <span>Formvergleich &amp; Zugqualität</span>
          </span>
          <span className="diag-accordion-meta">
            Ø {formComparison.recentAccuracy}% · {moveQuality.totalDecisions} Züge
          </span>
        </summary>
        <div className="diag-accordion-body">
      <div className="deep-diag-two-grid">
        <div className="deep-diag-card">
          <div className="deep-diag-header">
            <div>
              <h3>
                {accDeltaPositive ? <TrendingUp size={18} color="#81b64c" /> : <TrendingDown size={18} color="#ff7767" />}
                <span>Formvergleich · Letzte {formComparison.recentGames} vs. Gesamtpool</span>
              </h3>
              <p>
                {formComparison.overallGames <= 10
                  ? `Aktuell umfasst dein Pool ${formComparison.overallGames} Partien (ab > 10 Partien trennen sich Form und Gesamt-Ø).`
                  : `Letzte ${formComparison.recentGames} Partien chronologisch gegen alle ${formComparison.overallGames} Partien`}
              </p>
            </div>
          </div>

          <div className="deep-diag-form-grid">
            <div className="deep-diag-metric-box">
              <span className="deep-diag-metric-label">Siegrate (beendet)</span>
              <div className="deep-diag-metric-pair">
                <strong>{formComparison.recentCompletedGames > 0 ? `${formComparison.recentWinRate} %` : '—'}</strong>
                <small>
                  Gesamt: {formComparison.overallCompletedGames > 0 ? `${formComparison.overallWinRate} %` : '—'}
                </small>
              </div>
            </div>

            <div className="deep-diag-metric-box">
              <span className="deep-diag-metric-label">Ø Genauigkeit</span>
              <div className="deep-diag-metric-pair">
                <strong>{formComparison.recentGames > 0 ? `${formComparison.recentAccuracy} %` : '—'}</strong>
                <small>Gesamt: {formComparison.overallGames > 0 ? `${formComparison.overallAccuracy} %` : '—'}</small>
              </div>
              <span className={`deep-diag-delta ${accDeltaPositive ? 'is-good' : 'is-bad'}`}>
                {formComparison.accuracyDelta > 0 ? `+${formComparison.accuracyDelta}` : formComparison.accuracyDelta} %-Pkt.
              </span>
            </div>

            <div className="deep-diag-metric-box">
              <span className="deep-diag-metric-label">Fehler / 100 Züge</span>
              <div className="deep-diag-metric-pair">
                <strong>{formComparison.recentErrorsPer100.toLocaleString('de-DE')}</strong>
                <small>Gesamt: {formComparison.overallErrorsPer100.toLocaleString('de-DE')}</small>
              </div>
              <span className={`deep-diag-delta ${errDeltaPositive ? 'is-good' : 'is-bad'}`}>
                {formComparison.errorsPer100Delta > 0 ? `+${formComparison.errorsPer100Delta}` : formComparison.errorsPer100Delta} / 100
              </span>
            </div>
          </div>
        </div>

        <div className="deep-diag-card">
          <div className="deep-diag-header">
            <div>
              <h3>
                <Activity size={18} color="#81b64c" />
                <span>Zugqualitäts-Verteilung</span>
              </h3>
              <p>{moveQuality.totalDecisions} eigene, nicht erzwungene Entscheidungen</p>
            </div>
          </div>

          {moveQuality.totalDecisions === 0 ? (
            <p className="deep-diag-empty">Keine auswertbaren Entscheidungen vorhanden.</p>
          ) : (
            <>
              <div className="deep-diag-quality-bar" aria-label="Verteilung der Zugqualität">
                {QUALITY_META.map(({ key, label, color }) => {
                  const pct = (moveQuality.counts[key] / moveQuality.totalDecisions) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={key}
                      style={{ width: `${pct}%`, background: color }}
                      title={`${label}: ${moveQuality.counts[key]} (${moveQuality.per100[key]} je 100 Züge)`}
                    />
                  );
                })}
              </div>

              <div className="deep-diag-quality-grid">
                {QUALITY_META.map(({ key, label, color }) => (
                  <div key={key} className="deep-diag-quality-chip">
                    <span className="deep-diag-quality-dot" style={{ background: color }} />
                    <div className="deep-diag-quality-info">
                      <span className="deep-diag-quality-name">{label}</span>
                      <strong>
                        {moveQuality.counts[key]} <small>({moveQuality.per100[key]} / 100)</small>
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
        </div>
      </details>

      {/* 3. Fehlerdichte nach Zugbereich */}
      <details className="diag-accordion">
        <summary className="diag-accordion-summary">
          <span className="diag-accordion-title">
            <Compass size={17} color="#d5a450" />
            <span>Fehlerdichte nach Zugzonen</span>
          </span>
          <span className="diag-accordion-meta">
            {peakZone ? `Spitze: ${peakZone.label} (${peakZone.errorsPer100}/100)` : 'Zugbereich-Analyse'}
          </span>
        </summary>
        <div className="diag-accordion-body">
      <div className="deep-diag-card">
        <div className="deep-diag-header">
          <div>
            <h3>
              <Compass size={18} color="#d5a450" />
              <span>Fehlerdichte nach Zugbereich (10er-Zugzonen)</span>
            </h3>
            <p>Wo deine Entscheidungen am stärksten streuen — normiert auf Fehler pro 100 eigene Züge</p>
          </div>
        </div>

        <div className="deep-diag-table-wrap">
          <table className="deep-diag-table">
            <thead>
              <tr>
                <th>Zugzone</th>
                <th>Entscheidungen</th>
                <th>Fehler / 100 Züge</th>
                <th>Fehler-Aufteilung (U · F · P · V)</th>
                <th>Ø Genauigkeit</th>
              </tr>
            </thead>
            <tbody>
              {moveZones.map((zone) => {
                const isPeak = peakZone?.zone === zone.zone && zone.errors > 0;
                const barWidth = zone.decisions > 0 ? Math.min(100, (zone.errorsPer100 / maxZoneErrorsPer100) * 100) : 0;
                return (
                  <tr key={zone.zone} className={isPeak ? 'is-peak' : undefined}>
                    <td>
                      <strong>{zone.label}</strong>
                      {isPeak && <span className="deep-diag-peak-tag">Höchste Dichte</span>}
                    </td>
                    <td>{zone.decisions}</td>
                    <td>
                      <div className="deep-diag-bar-cell">
                        <span className="deep-diag-rate-value">{zone.decisions > 0 ? zone.errorsPer100.toLocaleString('de-DE') : '—'}</span>
                        <div className="deep-diag-mini-track">
                          <div
                            className="deep-diag-mini-fill"
                            style={{
                              width: `${barWidth}%`,
                              background: isPeak ? '#ffa34e' : '#81b64c',
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="deep-diag-breakdown">
                      {zone.decisions === 0 ? (
                        '—'
                      ) : (
                        <>
                          <span title="Ungenauigkeiten" style={{ color: '#f7c631' }}>{zone.inaccuracies}U</span>
                          <span>·</span>
                          <span title="Gröbere Fehler" style={{ color: '#ffa34e' }}>{zone.mistakes}F</span>
                          <span>·</span>
                          <span title="Patzer" style={{ color: '#f13f35' }}>{zone.blunders}P</span>
                          <span>·</span>
                          <span title="Verpasste Chancen" style={{ color: '#ff7767' }}>{zone.misses}V</span>
                        </>
                      )}
                    </td>
                    <td>
                      <strong className={zone.avgAccuracy !== null ? 'statistics-accuracy' : undefined}>
                        {formatNum(zone.avgAccuracy, ' %')}
                      </strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
        </div>
      </details>

      {/* 4. Verwertung & Widerstandskraft + Teuerste Wendepunkte */}
      <details className="diag-accordion">
        <summary className="diag-accordion-summary">
          <span className="diag-accordion-title">
            <Trophy size={17} color="#d5a450" />
            <span>Vorteile verwerten &amp; Wendepunkte</span>
          </span>
          <span className="diag-accordion-meta">
            Verwertung {formatNum(conversion.conversionRate, '%')} · {turningPoints.length} Wendepunkte
          </span>
        </summary>
        <div className="diag-accordion-body">
      <div className="deep-diag-two-grid">
        <div className="deep-diag-card">
          <div className="deep-diag-header">
            <div>
              <h3>
                <Trophy size={18} color="#d5a450" />
                <span>Verwertung &amp; Widerstandskraft</span>
              </h3>
              <p>Wie oft du klare Vorteile nach Hause bringst — und wie oft du aus schlechten Stellungen zurückkommst</p>
            </div>
          </div>

          <div className="deep-diag-resilience-stack">
            <div className="deep-diag-resilience-box">
              <div className="deep-diag-resilience-top">
                <span>Gewinnstellungen verwertet (≥ 75 % oder ≥ +2,0)</span>
                <strong style={{ color: '#81b64c' }}>{formatNum(conversion.conversionRate, ' %')}</strong>
              </div>
              <div className="deep-diag-progress-track">
                <div
                  className="deep-diag-progress-fill is-win"
                  style={{ width: `${conversion.conversionRate ?? 0}%` }}
                />
              </div>
              <div className="deep-diag-resilience-meta">
                <span>{conversion.winningGamesReached} erreicht</span>
                <span>{conversion.winningGamesConverted} gewonnen</span>
                <span className={conversion.winningGamesSquandered > 0 ? 'is-warn' : undefined}>
                  {conversion.winningGamesSquandered} verschenkt ({conversion.squanderedLosses} N · {conversion.squanderedDraws} R)
                </span>
              </div>
            </div>

            <div className="deep-diag-resilience-box">
              <div className="deep-diag-resilience-top">
                <span>Widerstandskraft (≤ 25 % oder ≤ −2,0)</span>
                <strong style={{ color: '#d5a450' }}>{formatNum(conversion.resilienceRate, ' %')}</strong>
              </div>
              <div className="deep-diag-progress-track">
                <div
                  className="deep-diag-progress-fill is-save"
                  style={{ width: `${conversion.resilienceRate ?? 0}%` }}
                />
              </div>
              <div className="deep-diag-resilience-meta">
                <span>{conversion.defensiveGamesFaced} gedrückte Partien</span>
                <span>{conversion.defensiveGamesSaved} gerettet (Sieg/Remis)</span>
                <span>{conversion.defensiveGamesLost} verloren</span>
              </div>
            </div>
          </div>
        </div>

        <div className="deep-diag-card">
          <AnalysisList
            title={
              <>
                <AlertOctagon size={18} color="#ff7767" />
                <span>Kritische Wendepunkte (ab ≥ 55 % mit ≥ 22 % Verlust)</span>
              </>
            }
            count={turningPoints.length}
            noun="Züge"
          >
            {turningPoints.length === 0 ? (
              <p className="deep-diag-empty">Keine schweren Kipppunkte aus aussichtsreicher Stellung gefunden.</p>
            ) : (
              <div className="deep-diag-turning-list">
                {turningPoints.map((tp) => {
                  const cls = CLASSIFICATION_LABELS[tp.classification] || { label: tp.classification, color: '#ffa34e' };
                  const moveLabel = `${tp.moveNumber}${tp.userColor === 'w' ? '.' : '...'} ${tp.san}`;
                  return (
                    <button
                      type="button"
                      key={`${tp.gameId}:${tp.ply}`}
                      className="deep-diag-turning-row"
                      onClick={() => onOpenGameAt(tp.gameId, tp.ply - 1)}
                      title="Stellung direkt vor diesem Wendepunkt im Review öffnen"
                    >
                      <div className="deep-diag-turning-main">
                        <span className="deep-diag-turning-moves">
                          <strong style={{ color: '#ff7b78' }}>{moveLabel}</strong>
                          <span className="deep-diag-arrow">→</span>
                          <strong style={{ color: '#81b64c' }}>{tp.bestMoveSan}</strong>
                        </span>
                        <span className="deep-diag-turning-swing">
                          {tp.winChanceBefore} % → {tp.winChanceAfter} %{' '}
                          <strong style={{ color: cls.color }}>(−{tp.winChanceDrop} %)</strong>
                        </span>
                      </div>
                      <div className="deep-diag-turning-sub">
                        <span style={{ color: cls.color }}>{cls.label}</span>
                        <span>gegen {tp.opponent || 'Unbekannt'}</span>
                        <span>{tp.result}</span>
                        {tp.date && <span>{tp.date}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </AnalysisList>
        </div>
      </div>
        </div>
      </details>

      {/* 5. Druckprofil & Gegnerstärke */}
      <details className="diag-accordion">
        <summary className="diag-accordion-summary">
          <span className="diag-accordion-title">
            <Flame size={17} color="#ffa34e" />
            <span>Druckprofil &amp; Gegnerstärke</span>
          </span>
          <span className="diag-accordion-meta">
            Im Schach {formatNum(pressureProfile.checkAvgAccuracy, '%')} · Elo-Vergleich
          </span>
        </summary>
        <div className="diag-accordion-body">
      <div className="deep-diag-two-grid">
        <div className="deep-diag-card">
          <div className="deep-diag-header">
            <div>
              <h3>
                <Flame size={18} color="#ffa34e" />
                <span>Druckprofil (Schach &amp; Stellungsspannung)</span>
              </h3>
              <p>Vergleich deiner Präzision unter direktem Schachdruck sowie in ausgeglichenen vs. entschiedenen Stellungen</p>
            </div>
          </div>

          <div className="deep-diag-pressure-grid">
            <div className="deep-diag-pressure-box">
              <div className="deep-diag-pressure-title">
                <Shield size={15} color="#ff7767" />
                <span>Im Schach</span>
              </div>
              <div className="deep-diag-pressure-stats">
                <div>
                  <small>Züge</small>
                  <strong>{pressureProfile.checkDecisions}</strong>
                </div>
                <div>
                  <small>Fehler / 100</small>
                  <strong>{pressureProfile.checkDecisions > 0 ? pressureProfile.checkErrorsPer100 : '—'}</strong>
                </div>
                <div>
                  <small>Genauigkeit</small>
                  <strong>{formatNum(pressureProfile.checkAvgAccuracy, ' %')}</strong>
                </div>
              </div>
            </div>

            <div className="deep-diag-pressure-box">
              <div className="deep-diag-pressure-title">
                <Shield size={15} color="#81b64c" />
                <span>Ruhige Züge (ohne Schach)</span>
              </div>
              <div className="deep-diag-pressure-stats">
                <div>
                  <small>Züge</small>
                  <strong>{pressureProfile.normalDecisions}</strong>
                </div>
                <div>
                  <small>Fehler / 100</small>
                  <strong>{pressureProfile.normalDecisions > 0 ? pressureProfile.normalErrorsPer100 : '—'}</strong>
                </div>
                <div>
                  <small>Genauigkeit</small>
                  <strong>{formatNum(pressureProfile.normalAvgAccuracy, ' %')}</strong>
                </div>
              </div>
            </div>

            <div className="deep-diag-pressure-box">
              <div className="deep-diag-pressure-title">
                <Swords size={15} color="#d5a450" />
                <span>Scharfe Balance (|Eval| ≤ 3,0)</span>
              </div>
              <div className="deep-diag-pressure-stats">
                <div>
                  <small>Züge</small>
                  <strong>{pressureProfile.sharpDecisions}</strong>
                </div>
                <div>
                  <small>Fehler / 100</small>
                  <strong>{pressureProfile.sharpDecisions > 0 ? pressureProfile.sharpErrorsPer100 : '—'}</strong>
                </div>
                <div>
                  <small>Genauigkeit</small>
                  <strong>{formatNum(pressureProfile.sharpAvgAccuracy, ' %')}</strong>
                </div>
              </div>
            </div>

            <div className="deep-diag-pressure-box">
              <div className="deep-diag-pressure-title">
                <Compass size={15} color="#739fbd" />
                <span>Klare Stellung (|Eval| &gt; 3,0)</span>
              </div>
              <div className="deep-diag-pressure-stats">
                <div>
                  <small>Züge</small>
                  <strong>{pressureProfile.quietDecisions}</strong>
                </div>
                <div>
                  <small>Fehler / 100</small>
                  <strong>{pressureProfile.quietDecisions > 0 ? pressureProfile.quietErrorsPer100 : '—'}</strong>
                </div>
                <div>
                  <small>Genauigkeit</small>
                  <strong>{formatNum(pressureProfile.quietAvgAccuracy, ' %')}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="deep-diag-card">
          <div className="deep-diag-header">
            <div>
              <h3>
                <Swords size={18} color="#d5a450" />
                <span>Leistung nach Gegnerstärke (Elo-Differenz)</span>
              </h3>
              <p>Vergleich gegen stärkere, gleichstarke und schwächere Gegner laut PGN-Ratings</p>
            </div>
          </div>

          {!hasAnyEloBucket ? (
            <p className="deep-diag-empty">
              Für diesen Zeitraum liegen keine Partien mit beiden Elo-Werten (Weiß &amp; Schwarz) vor.
            </p>
          ) : (
            <>
              <div className="deep-diag-table-wrap">
                <table className="deep-diag-table">
                  <thead>
                    <tr>
                      <th>Gegner-Gruppe</th>
                      <th>Partien</th>
                      <th>Bilanz</th>
                      <th>Siegrate</th>
                      <th>Ø Genauigkeit</th>
                      <th>Fehler / 100</th>
                    </tr>
                  </thead>
                  <tbody>
                    {opponentStrength.map((bucket) => (
                      <tr key={bucket.category}>
                        <td><strong>{bucket.label}</strong></td>
                        <td>{bucket.games}</td>
                        <td>{bucket.games > 0 ? `${bucket.wins}-${bucket.losses}-${bucket.draws}` : '—'}</td>
                        <td>{formatNum(bucket.winRate, ' %')}</td>
                        <td>{formatNum(bucket.avgAccuracy, ' %')}</td>
                        <td>{bucket.decisions > 0 ? bucket.errorsPer100.toLocaleString('de-DE') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {opponentStrengthUnknownGames > 0 && (
                <p className="deep-diag-footnote">
                  {opponentStrengthUnknownGames} Partie{opponentStrengthUnknownGames === 1 ? '' : 'n'} ohne vollständige Elo-Angaben für beide Spieler ausgeblendet.
                </p>
              )}
            </>
          )}
        </div>
      </div>
        </div>
      </details>
    </section>
  );
};
