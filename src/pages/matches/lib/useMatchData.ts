import { useMemo } from 'react';
import { useCollection, useLookup } from '@/data';
import { isActiveAssignment, maxLevel } from '@/lib/conflicts';
import type { Assignment, ConflictLevel, ID } from '@/types';
import type { SheetLookups } from './pure';

export interface MatchMeta {
  assignments: Assignment[];
  staffIds: ID[];
  level: ConflictLevel;
  hasConflict: boolean;
  /** some active assignment was saved with an override reason */
  overridden: boolean;
}

/** Reactive lookups + per-match assignment meta. */
export function useMatchData() {
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const competitions = useLookup('competitions');
  const seasons = useLookup('seasons');
  const stages = useLookup('stages');
  const channels = useLookup('broadcastChannels');
  const staff = useLookup('staff');
  const sports = useLookup('sports');

  const meta = useMemo(() => {
    const map = new Map<ID, MatchMeta>();
    for (const a of assignments) {
      if (!isActiveAssignment(a)) continue;
      let m = map.get(a.matchId);
      if (!m) map.set(a.matchId, (m = { assignments: [], staffIds: [], level: 'ok', hasConflict: false, overridden: false }));
      m.assignments.push(a);
      if (!m.staffIds.includes(a.staffId)) m.staffIds.push(a.staffId);
    }
    for (const m of map.values()) {
      m.level = maxLevel(m.assignments.flatMap((a) => (a.conflictDetails ?? []).map((i) => i.level)));
      m.overridden = m.assignments.some((a) => !!a.overrideReason);
      m.hasConflict = m.assignments.some((a) => a.hasConflict) || m.level === 'error' || m.level === 'blocked';
    }
    return map;
  }, [assignments]);

  const lookups: SheetLookups = useMemo(
    () => ({
      competitions,
      seasons,
      stages,
      channels,
      staff,
      staffByMatch: new Map([...meta.entries()].map(([k, v]) => [k, v.staffIds])),
    }),
    [competitions, seasons, stages, channels, staff, meta],
  );

  return { matches, assignments, meta, lookups, sports, competitions, stages, channels, staff, seasons };
}

export const EMPTY_META: MatchMeta = { assignments: [], staffIds: [], level: 'ok', hasConflict: false, overridden: false };
