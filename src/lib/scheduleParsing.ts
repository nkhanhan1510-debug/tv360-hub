/**
 * Pure schedule cell parsers (date / time / team split). No xlsx / papaparse imports so they can be
 * used from the main bundle without pulling heavy parsers. Re-exported by pages/matches/import/parser.ts.
 */
import type { Season } from '@/types';

// ---------- value parsers ----------
/** Year for a day/month given a season: Aug–Dec → season start year, Jan–Jul → next year. */
export function yearForSeason(month: number, season?: Pick<Season, 'startDate' | 'name'> | null, fallbackYear = new Date().getFullYear()): number {
  let startYear = season?.startDate ? Number(season.startDate.slice(0, 4)) : NaN;
  if (!Number.isFinite(startYear) && season?.name) startYear = Number(season.name.match(/(\d{4})/)?.[1]);
  if (!Number.isFinite(startYear)) return fallbackYear;
  return month >= 8 ? startYear : startYear + 1;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Parse date text → 'yyyy-MM-dd' or null. Supports d/M, d/M/yyyy, d-M-yy, yyyy-MM-dd, Excel serial. */
export function parseDateCell(s: string, season?: Pick<Season, 'startDate' | 'name'> | null, fallbackYear?: number): string | null {
  const t = (s ?? '').trim().replace(/^(t[2-7]|cn|th[uứ]\s*\S+)[,\s]+/i, '');
  if (!t) return null;
  let d: number, m: number, y: number | undefined;
  let mm: RegExpMatchArray | null;
  if ((mm = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) {
    y = +mm[1];
    m = +mm[2];
    d = +mm[3];
  } else if ((mm = t.match(/^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{2,4}))?$/))) {
    d = +mm[1];
    m = +mm[2];
    if (mm[3]) y = mm[3].length === 2 ? 2000 + +mm[3] : +mm[3];
  } else if (/^\d{5}(\.\d+)?$/.test(t)) {
    // Excel serial date
    const ms = Math.round((Number(t) - 25569) * 86_400_000);
    const dt = new Date(ms);
    y = dt.getUTCFullYear();
    m = dt.getUTCMonth() + 1;
    d = dt.getUTCDate();
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y === undefined) y = yearForSeason(m, season, fallbackYear);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Swap day and month of a "d/M/yyyy"-style text ("4/1/2026" -> "1/4/2026"). null if not swappable (day > 12, other format). */
export function swapDayMonthText(s: string): string | null {
  const t = (s ?? '').trim().replace(/^(t[2-7]|cn|th[uứ]\s*\S+)[,\s]+/i, '');
  const mm = t.match(/^(\d{1,2})([/.\-])(\d{1,2})(?:([/.\-])(\d{2,4}))?$/);
  if (!mm || +mm[1] > 12 || mm[1] === mm[3]) return null;
  return `${mm[3]}${mm[2]}${mm[1]}${mm[5] ? `${mm[4]}${mm[5]}` : ''}`;
}

/** Parse time text → 'HH:mm' or null. Supports 1:45, 01:45:00, 1h45, 20h, 1.45, Excel fraction (0.0729). */
export function parseTimeCell(s: string): string | null {
  const t = (s ?? '').trim().toLowerCase();
  if (!t) return null;
  let mm: RegExpMatchArray | null;
  if ((mm = t.match(/^(\d{1,2})\s*[:h.]\s*(\d{1,2})?(?::\d{2})?\s*(am|pm|sa|ch)?$/))) {
    let h = +mm[1];
    const min = mm[2] ? +mm[2] : 0;
    const ap = mm[3];
    if ((ap === 'pm' || ap === 'ch') && h < 12) h += 12;
    if ((ap === 'am' || ap === 'sa') && h === 12) h = 0;
    if (h > 23 || min > 59) return null;
    return `${pad(h)}:${pad(min)}`;
  }
  if ((mm = t.match(/^(\d{1,2})$/))) {
    const h = +mm[1];
    return h <= 23 ? `${pad(h)}:00` : null;
  }
  if (/^0?\.\d+$/.test(t)) {
    const total = Math.round(Number(t) * 24 * 60);
    return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
  }
  return null;
}

/** Split "Hà Lan vs Đức" / "A - B" / "A v B" → [home, away] or null. */
export function splitTeams(title: string): [string, string] | null {
  const t = (title ?? '').trim();
  const re = [/\s+vs\.?\s+/i, /\s+v\.?\s+/i, /\s+[-–—]\s+/];
  for (const r of re) {
    const parts = t.split(r);
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) return [parts[0].trim(), parts[1].trim()];
  }
  return null;
}
