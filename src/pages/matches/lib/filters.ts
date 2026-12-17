import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDaysStr, dayRange, fromLocalInput, localDateStr, matchWeekRange, weekStart } from '@/lib/time';
import type { Competition, ID, Match, Stage } from '@/types';
import type { MatchMeta } from './useMatchData';
import { sortHotFirstWithinDay, isHot } from '@/features/highlights';
import { norm } from './pure';

export type ViewMode = 'table' | 'week' | 'month' | 'agenda';
export type FlagFilter = 'unassigned' | 'understaffed' | 'conflict' | 'overridden';
export const FLAG_FILTERS: FlagFilter[] = ['unassigned', 'understaffed', 'conflict', 'overridden'];

export type DateScope =
  | { kind: 'week'; week: string }
  | { kind: 'month'; month: string }
  | { kind: 'range'; from: string; to: string }
  | { kind: 'all' };

export interface MatchFilters {
  view: ViewMode;
  scope: DateScope;
  q: string;
  sport: string[];
  competition: string[];
  stage: string[];
  channel: string[];
  staff: string[];
  status: string[];
  flags: FlagFilter[];
  /** only HOT matches (?hot=1) */
  hotOnly: boolean;
  /** include matches removed from the Sheet (?missing=1) */
  showMissing: boolean;
  /** only exclusive-rights matches (?excl=1) */
  exclOnly: boolean;
  /** only matches with at least one ad brand (?ads=1) */
  adsOnly: boolean;
  /** ad brand ids (?brand=a,b) */
  brand: string[];
}

const list = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

export const monthOf = (dateStr: string) => dateStr.slice(0, 7);
export const monthStartStr = (ym: string) => `${ym}-01`;
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function monthEndStr(ym: string): string {
  return addDaysStr(monthStartStr(addMonths(ym, 1)), -1);
}

/** UTC bounds of a scope ([start, end) or null for all). */
export function scopeBounds(scope: DateScope): { start: Date; end: Date } | null {
  switch (scope.kind) {
    case 'week':
      // duty week: Monday-night matches (00:00–05:59) belong to the previous week's Sunday-night shift
      return matchWeekRange(scope.week);
    case 'month':
      return { start: new Date(fromLocalInput(monthStartStr(scope.month), '00:00')), end: new Date(fromLocalInput(monthStartStr(addMonths(scope.month, 1)), '00:00')) };
    case 'range':
      return { start: dayRange(scope.from).start, end: dayRange(scope.to).end };
    default:
      return null;
  }
}

/** Read/write filters from URL search params. */
export function useMatchFilters() {
  const [sp, setSp] = useSearchParams();

  const filters = useMemo<MatchFilters>(() => {
    const view = (['table', 'week', 'month', 'agenda'].includes(sp.get('view') ?? '') ? sp.get('view') : 'table') as ViewMode;
    const q = sp.get('q') ?? '';
    let scope: DateScope;
    const from = sp.get('from');
    const to = sp.get('to');
    const today = localDateStr(new Date());
    if (view === 'month') {
      scope = { kind: 'month', month: sp.get('month') ?? monthOf(sp.get('week') ?? from ?? today) };
    } else if (view === 'week') {
      scope = { kind: 'week', week: weekStart(sp.get('week') ?? from ?? today) };
    } else if (from || to) {
      scope = { kind: 'range', from: from ?? to!, to: to ?? from! };
    } else if (sp.get('all') === '1' || (q && !sp.get('week'))) {
      scope = { kind: 'all' };
    } else if (sp.get('month')) {
      scope = { kind: 'month', month: sp.get('month')! };
    } else {
      scope = { kind: 'week', week: weekStart(sp.get('week') ?? today) };
    }
    return {
      view,
      scope,
      q,
      sport: list(sp.get('sport')),
      competition: list(sp.get('competition')),
      stage: list(sp.get('stage')),
      channel: list(sp.get('channel')),
      staff: list(sp.get('staff')),
      status: list(sp.get('status')),
      flags: list(sp.get('filter')).filter((f): f is FlagFilter => (FLAG_FILTERS as string[]).includes(f)),
      hotOnly: sp.get('hot') === '1',
      showMissing: sp.get('missing') === '1',
      exclOnly: sp.get('excl') === '1',
      adsOnly: sp.get('ads') === '1',
      brand: list(sp.get('brand')),
    };
  }, [sp]);

  /** Patch params (null/'' removes). */
  const setParams = useCallback(
    (patch: Record<string, string | string[] | null | undefined>) => {
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            const s = Array.isArray(v) ? v.join(',') : v;
            if (s === null || s === undefined || s === '') next.delete(k);
            else next.set(k, s);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSp],
  );

  const setScope = useCallback(
    (scope: DateScope) => {
      const clear = { week: null, month: null, from: null, to: null, all: null };
      if (scope.kind === 'week') setParams({ ...clear, week: scope.week });
      else if (scope.kind === 'month') setParams({ ...clear, month: scope.month });
      else if (scope.kind === 'range') setParams({ ...clear, from: scope.from, to: scope.to });
      else setParams({ ...clear, all: '1' });
    },
    [setParams],
  );

  return { filters, setParams, setScope, searchParams: sp };
}

export interface FilterDeps {
  meta: Map<ID, MatchMeta>;
  competitions: Map<ID, Competition>;
  stages: Map<ID, Stage>;
  channelNames: Map<ID, string>;
  staffNames: Map<ID, string>;
  /** brand ids per match (for ad filters) */
  adBrandIdsByMatch?: Map<ID, ID[]>;
}

/** Apply filters (excluding date scope if `ignoreScope`). */
export function applyFilters(matches: Match[], f: MatchFilters, deps: FilterDeps, ignoreScope = false): Match[] {
  const b = ignoreScope ? null : scopeBounds(f.scope);
  const q = norm(f.q);
  const has = (arr: string[], v: string | null | undefined) => arr.length === 0 || (!!v && arr.includes(v));
  const kept = matches.filter((m) => {
      if (m.sheetMissingAt && !f.showMissing) return false;
      if (f.hotOnly && !isHot(m)) return false;
      if (f.exclOnly && !m.isExclusive) return false;
      if (f.adsOnly || f.brand.length) {
        const ids = deps.adBrandIdsByMatch?.get(m.id) ?? [];
        if (f.adsOnly && !ids.length) return false;
        if (f.brand.length && !ids.some((x) => f.brand.includes(x))) return false;
      }
      if (b) {
        const t = new Date(m.startAt);
        if (t < b.start || t >= b.end) return false;
      }
      const comp = deps.competitions.get(m.competitionId);
      if (!has(f.competition, m.competitionId)) return false;
      if (!has(f.sport, comp?.sportId)) return false;
      if (f.stage.length) {
        const st = m.stageId ? deps.stages.get(m.stageId) : undefined;
        // match by id or by stage name (stage names repeat across seasons)
        if (!st || !(f.stage.includes(st.id) || f.stage.some((x) => norm(deps.stages.get(x)?.name ?? x) === norm(st.name)))) return false;
      }
      if (f.channel.length && !m.channelIds.some((c) => f.channel.includes(c))) return false;
      if (!has(f.status, m.status)) return false;
      const meta = deps.meta.get(m.id);
      if (f.staff.length && !(meta?.staffIds ?? []).some((s) => f.staff.includes(s))) return false;
      if (f.flags.includes('unassigned') && (meta?.staffIds.length ?? 0) > 0) return false;
      if (f.flags.includes('understaffed') && (meta?.staffIds.length ?? 0) >= (m.requiredStaff || 1)) return false;
      if (f.flags.includes('conflict') && !(meta && (meta.hasConflict || meta.level !== 'ok'))) return false;
      if (f.flags.includes('overridden') && !meta?.overridden) return false;
      if (q) {
        const hay = norm(
          [
            m.title,
            comp?.name,
            comp?.shortName,
            m.stageId ? deps.stages.get(m.stageId)?.name : '',
            m.note,
            ...m.channelIds.map((c) => deps.channelNames.get(c)),
            ...(meta?.staffIds ?? []).map((s) => deps.staffNames.get(s)),
          ]
            .filter(Boolean)
            .join(' | '),
        );
        if (!q.split(' ').every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  return sortHotFirstWithinDay(kept);
}
