import type { GameMetadata } from '../types/chess';
import type { StatisticsFilter, StatisticsPlatform } from '../types/statistics';
import { playedAt } from './gameTime';
import { timeControlKind, TIME_CONTROL_LABELS } from './timeControl';

export const DEFAULT_STATISTICS_FILTER: StatisticsFilter = { days: 0, platform: 'all', timeControl: 'all' };
export const PLATFORM_LABELS: Record<StatisticsPlatform, string> = { chesscom: 'Chess.com', lichess: 'Lichess', other: 'Andere / PGN' };
export function normalizeStatisticsFilter(value?: Partial<StatisticsFilter> | null): StatisticsFilter {
  return { days: [0, 7, 30, 90, 365].includes(value?.days as number) ? value!.days! : 0,
    platform: ['all', 'chesscom', 'lichess', 'other'].includes(value?.platform || '') ? value!.platform! : 'all',
    timeControl: ['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily', 'unknown'].includes(value?.timeControl || '') ? value!.timeControl! : 'all' };
}
export function gamePlatform(game: Pick<GameMetadata, 'site'>): StatisticsPlatform {
  if (/^(?:https?:\/\/)?(?:www\.)?chess\.com(?:[/:]|$)/i.test(game.site?.trim() || '')) return 'chesscom';
  if (/^(?:https?:\/\/)?(?:www\.)?lichess\.org(?:[/:]|$)/i.test(game.site?.trim() || '')) return 'lichess';
  return 'other';
}
export function matchesStatisticsFilter(game: GameMetadata, filter: StatisticsFilter, now = Date.now()): boolean {
  if (filter.platform !== 'all' && gamePlatform(game) !== filter.platform) return false;
  if (filter.timeControl !== 'all' && timeControlKind(game.timeControl, game.timeClass) !== filter.timeControl) return false;
  if (!filter.days) return true;
  const date = playedAt(game);
  return !!date && Date.parse(date) >= now - filter.days * 86400000 && Date.parse(date) <= now;
}
export function statisticsFilterLabel(filter: StatisticsFilter): string {
  return [filter.days ? `Letzte ${filter.days} Tage` : 'Gesamter Zeitraum', filter.platform !== 'all' ? PLATFORM_LABELS[filter.platform] : '', filter.timeControl !== 'all' ? TIME_CONTROL_LABELS[filter.timeControl] : ''].filter(Boolean).join(' · ');
}
