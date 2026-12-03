import type { DateStr, ID, Poster } from '@/types';

export interface PosterFilter {
  typeId?: ID | null;
  competitionId?: ID | null;
  designerId?: ID | null;
  /** Inclusive VN date 'yyyy-MM-dd'. */
  from?: DateStr | null;
  /** Inclusive VN date 'yyyy-MM-dd'. */
  to?: DateStr | null;
}

/** True when a VN date string lies in the inclusive [from, to] range (open ends allowed). */
export const inDateRange = (date: DateStr, from?: DateStr | null, to?: DateStr | null): boolean =>
  (!from || date >= from) && (!to || date <= to);

export function filterPosters(posters: readonly Poster[], f: PosterFilter): Poster[] {
  return posters.filter(
    (p) =>
      (!f.typeId || p.typeId === f.typeId) &&
      (!f.competitionId || p.competitionId === f.competitionId) &&
      (!f.designerId || p.designerId === f.designerId) &&
      inDateRange(p.publishDate, f.from, f.to),
  );
}
