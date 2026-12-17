import { useMemo } from 'react';
import { useCollection } from '@/data/store';
import type { ID, Match, Participant } from '@/types';
import { normalizeTeamName, splitMatchTitle } from './names';

export interface MatchTeam {
  name: string;
  logoUrl: string | null;
}

export interface MatchTeams {
  home: MatchTeam;
  away: MatchTeam;
  /** true when the title itself reads "Home vs Away", so logos can sit on both sides of it */
  fromTitle: boolean;
}

type MatchLike = Pick<Match, 'title' | 'homeParticipantId' | 'awayParticipantId'>;

/** Pure: the two teams of a match, from its participants and/or its title. Null for a match without two teams. */
export function matchTeamsOf(
  m: MatchLike,
  byId: Map<ID, Participant>,
  byName: Map<string, Participant>,
): MatchTeams | null {
  const split = splitMatchTitle(m.title);
  const pHome = (m.homeParticipantId && byId.get(m.homeParticipantId)) || (split ? byName.get(normalizeTeamName(split[0])) : undefined);
  const pAway = (m.awayParticipantId && byId.get(m.awayParticipantId)) || (split ? byName.get(normalizeTeamName(split[1])) : undefined);
  if (split)
    return {
      home: { name: split[0], logoUrl: pHome?.logoUrl || null },
      away: { name: split[1], logoUrl: pAway?.logoUrl || null },
      fromTitle: true,
    };
  if (pHome && pAway)
    return {
      home: { name: pHome.name, logoUrl: pHome.logoUrl || null },
      away: { name: pAway.name, logoUrl: pAway.logoUrl || null },
      fromTitle: false,
    };
  return null;
}

/** Participants by id and by normalised name (one map for every match on the page). */
export function useParticipantIndex(): { byId: Map<ID, Participant>; byName: Map<string, Participant> } {
  const participants = useCollection('participants');
  return useMemo(() => {
    const byId = new Map<ID, Participant>();
    const byName = new Map<string, Participant>();
    for (const p of participants) {
      byId.set(p.id, p);
      const k = normalizeTeamName(p.name);
      // keep a participant that has a logo over a duplicate without one
      if (k && (!byName.has(k) || (!byName.get(k)!.logoUrl && p.logoUrl))) byName.set(k, p);
    }
    return { byId, byName };
  }, [participants]);
}

export function useMatchTeams(m: MatchLike | null | undefined): MatchTeams | null {
  const { byId, byName } = useParticipantIndex();
  return useMemo(() => (m ? matchTeamsOf(m, byId, byName) : null), [m, byId, byName]);
}
