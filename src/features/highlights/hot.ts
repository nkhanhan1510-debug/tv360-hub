import { localDateStr } from '@/lib/time';
import type { Match, MatchPriority } from '@/types';

type PriorityFields = Pick<Match, 'priority' | 'sheetHot' | 'priorityOverride'>;

export function effectivePriority(match: PriorityFields): MatchPriority {
  return match.priorityOverride ?? (match.sheetHot ? 'big' : match.priority);
}

export function isHot(match: PriorityFields): boolean {
  return effectivePriority(match) === 'big';
}

/** Vietnam-timezone calendar day (yyyy-MM-dd) - sorts lexicographically. */
const localDayKey = (iso: string): string => localDateStr(iso);

/** New array: by local calendar day, HOT first within a day, then startAt. Stable. */
export function sortHotFirstWithinDay<T extends PriorityFields & Pick<Match, 'startAt'>>(matches: readonly T[]): T[] {
  return matches
    .map((m, i) => ({ m, i, day: localDayKey(m.startAt), hot: isHot(m), t: new Date(m.startAt).getTime() }))
    .sort((a, b) => a.day.localeCompare(b.day) || Number(b.hot) - Number(a.hot) || a.t - b.t || a.i - b.i)
    .map((x) => x.m);
}
