import { db } from '@/data';
import { isActiveMatch } from '@/lib/conflicts';
import { matchWeekRange, weekStart } from '@/lib/time';
import type { Competition, CompetitionLink, CompetitionLinkKind, ID, Match, NewEntity, Season, TaskTemplate } from '@/types';

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const isUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s.trim());
/** https URL or an uploaded local-mode data URL (no http/javascript/svg). */
export const isHttpsUrl = (s: string) => /^https:\/\/[^\s]+$/i.test(s.trim());
export const isImageSource = (s: string) => isHttpsUrl(s) || /^data:image\/(png|jpeg|webp);base64,/i.test(s.trim());
/** Max size of a pasted data: URL (internally resized 256px images are far below this). */
export const DATA_URL_MAX_CHARS = 300 * 1024;
export const isOversizedDataUrl = (s: string) => /^data:/i.test(s.trim()) && s.trim().length > DATA_URL_MAX_CHARS;
/** Lenient check for previewing/rendering: legacy http:// logos are still attempted. */
export const isRenderableImage = (s: string) => isUrl(s) || isImageSource(s);
/** Google Drive/Docs host check (warning only, not blocking). */
export const isDriveUrl = (s: string) => {
  try {
    const h = new URL(s.trim()).hostname.toLowerCase();
    return h === 'drive.google.com' || h === 'docs.google.com';
  } catch {
    return false;
  }
};

export const initialsOf = (c: Pick<Competition, 'shortName' | 'name'>) =>
  (c.shortName || c.name)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase() || '?';

/** Best text color (black/white) on a hex background. */
export function contrastText(hex: string): string {
  if (!HEX_RE.test(hex)) return '#fff';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#111827' : '#ffffff';
}

/** Matches in the current VN week (excluding cancelled/postponed) grouped by competition id. */
export function weekMatchCounts(matches: Match[], now: Date = new Date()): Map<ID, number> {
  const { start, end } = matchWeekRange(weekStart(now));
  const m = new Map<ID, number>();
  for (const x of matches) {
    if (!isActiveMatch(x)) continue;
    const t = new Date(x.startAt);
    if (t >= start && t < end) m.set(x.competitionId, (m.get(x.competitionId) ?? 0) + 1);
  }
  return m;
}

/** Current season name like "2026/27" based on today (season starting in August). */
export function defaultSeasonDraft(now: Date = new Date()): Pick<Season, 'name' | 'startDate' | 'endDate'> {
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return { name: `${y}/${String((y + 1) % 100).padStart(2, '0')}`, startDate: `${y}-08-01`, endDate: `${y + 1}-07-31` };
}

export interface LinkDraft {
  title: string;
  kind: CompetitionLinkKind;
  url: string;
  note?: string;
}

/** Create competition + current season + optional links & task templates. */
export function createCompetition(
  comp: NewEntity<'competitions'>,
  season: Pick<Season, 'name' | 'startDate' | 'endDate'>,
  links: LinkDraft[],
  taskTypeIds: ID[],
): Competition {
  const c = db.insert('competitions', comp);
  const s = db.insert('seasons', { competitionId: c.id, ...season, isCurrent: true });
  const actor = db.actorId();
  links
    .filter((l) => l.title.trim() && l.url.trim())
    .forEach((l) =>
      db.insert('competitionLinks', {
        competitionId: c.id,
        seasonId: s.id,
        title: l.title.trim(),
        kind: l.kind,
        url: l.url.trim(),
        note: l.note?.trim() || '',
        isActive: true,
        updatedBy: actor,
      }),
    );
  taskTypeIds.forEach((taskTypeId, i) =>
    db.insert('taskTemplates', { competitionId: c.id, stageId: null, taskTypeId, isDefaultSelected: true, sortOrder: i }),
  );
  return c;
}

/** Set a season as current (and unset others of the same competition). */
export function setCurrentSeason(competitionId: ID, seasonId: ID) {
  const others = db.list('seasons').filter((s) => s.competitionId === competitionId && s.isCurrent && s.id !== seasonId);
  if (others.length) db.updateMany('seasons', others.map((s) => s.id), { isCurrent: false }, { log: false });
  db.update('seasons', seasonId, { isCurrent: true }, { action: 'set_current' });
}

/**
 * Clone a season: copies stages, stage-specific task templates and season-specific links to a new season.
 * Returns the new season.
 */
export function cloneSeason(
  source: Season,
  target: Pick<Season, 'name' | 'startDate' | 'endDate'>,
  opts: { stages: boolean; templates: boolean; links: boolean; makeCurrent: boolean },
): { season: Season; stages: number; templates: number; links: number } {
  const season = db.insert('seasons', { competitionId: source.competitionId, ...target, isCurrent: false }, { action: 'clone', note: `Nhân bản từ mùa ${source.name}` });
  const stageMap = new Map<ID, ID>();
  let nStages = 0;
  let nTpl = 0;
  let nLinks = 0;
  if (opts.stages) {
    const src = db.list('stages').filter((s) => s.seasonId === source.id);
    for (const st of src) {
      const n = db.insert('stages', { seasonId: season.id, name: st.name, kind: st.kind, sortOrder: st.sortOrder }, { log: false });
      stageMap.set(st.id, n.id);
      nStages++;
    }
  }
  if (opts.templates) {
    const tpl: TaskTemplate[] = db.list('taskTemplates').filter((t) => t.competitionId === source.competitionId && t.stageId && stageMap.has(t.stageId));
    for (const t of tpl) {
      db.insert(
        'taskTemplates',
        { competitionId: t.competitionId, stageId: stageMap.get(t.stageId!)!, taskTypeId: t.taskTypeId, isDefaultSelected: t.isDefaultSelected, sortOrder: t.sortOrder },
        { log: false },
      );
      nTpl++;
    }
  }
  if (opts.links) {
    const links: CompetitionLink[] = db.list('competitionLinks').filter((l) => l.competitionId === source.competitionId && l.seasonId === source.id && l.isActive);
    const actor = db.actorId();
    for (const l of links) {
      db.insert(
        'competitionLinks',
        { competitionId: l.competitionId, seasonId: season.id, title: l.title, kind: l.kind, url: l.url, note: l.note ?? '', isActive: true, updatedBy: actor },
        { log: false },
      );
      nLinks++;
    }
  }
  if (opts.makeCurrent) setCurrentSeason(source.competitionId, season.id);
  return { season: db.get('seasons', season.id) ?? season, stages: nStages, templates: nTpl, links: nLinks };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}
