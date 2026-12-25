/**
 * Pure helpers for the matches feature (no store / React imports) — safe to unit test.
 */
import { formatVN, localDateStr, matchEnd, weekdayVN } from '@/lib/time';
import type { AdBrand, BroadcastChannel, Competition, ID, Match, Season, Stage, Staff, TaskType } from '@/types';

/** Vietnamese-insensitive normalize: lowercase, strip diacritics, đ->d, collapse spaces. */
export const norm = (s: string | null | undefined): string =>
  (s ?? '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();

/** Sheet header of the round/group column: "Vòng", "Bảng" or "Vòng/Bảng" depending on the tab. */
export const isStageHeader = (header: string): boolean => /^(vong|bang)/.test(norm(header));

/** Round/group text synced from the Google Sheet ("15", "A2", "League Stage"…), '' when the cell is empty. */
export function sheetStageName(m: Pick<Match, 'sheetMeta'>): string {
  const hit = Object.entries(m.sheetMeta ?? {}).find(([k, v]) => isStageHeader(k) && v.trim());
  return hit ? hit[1].trim() : '';
}

/** Vòng/Bảng of a match: the one picked on the web wins, otherwise the Sheet value. '' when neither is set. */
export function stageNameOf(m: Pick<Match, 'stageId' | 'sheetMeta'>, stages: Map<ID, Stage>): string {
  return (m.stageId && stages.get(m.stageId)?.name) || sheetStageName(m);
}

/** Key for duplicate detection: competition + local day + participants (unordered) or normalized title. */
export function matchKeys(m: {
  competitionId: ID;
  startAt: string;
  homeParticipantId?: ID | null;
  awayParticipantId?: ID | null;
  title: string;
}): string[] {
  const day = localDateStr(m.startAt);
  const keys: string[] = [];
  if (m.homeParticipantId && m.awayParticipantId) {
    keys.push(`${m.competitionId}|${day}|p:${[m.homeParticipantId, m.awayParticipantId].sort().join('+')}`);
  }
  const t = norm(m.title);
  if (t) keys.push(`${m.competitionId}|${day}|t:${t}`);
  return keys;
}

/** Existing matches that look like duplicates of `cand` (same competition + same participants/title + same day). */
export function findDuplicates(
  cand: Parameters<typeof matchKeys>[0],
  matches: Match[],
  excludeIds: ID[] = [],
): Match[] {
  const keys = new Set(matchKeys(cand));
  if (!keys.size) return [];
  return matches.filter((m) => !excludeIds.includes(m.id) && m.status !== 'cancelled' && matchKeys(m).some((k) => keys.has(k)));
}

/** Deadline ISO for a task type relative to a match. */
export function taskDeadline(match: Pick<Match, 'startAt' | 'durationMin'>, tt: Pick<TaskType, 'deadlineAnchor' | 'deadlineOffsetMin'>): string {
  const base = tt.deadlineAnchor === 'end' ? new Date(matchEnd(match)) : new Date(match.startAt);
  return new Date(base.getTime() + (tt.deadlineOffsetMin || 0) * 60_000).toISOString();
}

export interface SheetLookups {
  competitions: Map<ID, Competition>;
  seasons: Map<ID, Season>;
  stages: Map<ID, Stage>;
  channels: Map<ID, BroadcastChannel>;
  staff: Map<ID, Staff>;
  /** active assignment staff ids per match */
  staffByMatch: Map<ID, ID[]>;
  /** ad brands per match (optional) */
  adBrandsByMatch?: Map<ID, AdBrand[]>;
}

export const SHEET_COLUMNS = ['Ngày', 'Thứ', 'Giải đấu', 'Vòng/Bảng', 'Trận đấu', 'Thời gian', 'Phụ trách', 'Kênh', 'Độc quyền', 'Quảng cáo'] as const;

/** Rows in the exact Google Sheet format (Appendix B). */
export function buildSheetRows(matches: Match[], lk: SheetLookups): Record<string, string>[] {
  return [...matches]
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
    .map((m) => {
      const c = lk.competitions.get(m.competitionId);
      const s = m.seasonId ? lk.seasons.get(m.seasonId) : undefined;
      return {
        Ngày: formatVN(m.startAt, 'd/M'),
        Thứ: weekdayVN(m.startAt),
        'Giải đấu': [c?.name ?? '', s?.name ?? ''].filter(Boolean).join(' '),
        'Vòng/Bảng': stageNameOf(m, lk.stages),
        'Trận đấu': m.title,
        'Thời gian': formatVN(m.startAt, 'H:mm'),
        'Phụ trách': (lk.staffByMatch.get(m.id) ?? []).map((id) => lk.staff.get(id)?.displayName ?? '').filter(Boolean).join(', '),
        Kênh: m.channelIds.map((id) => lk.channels.get(id)?.name ?? '').filter(Boolean).join(', '),
        'Độc quyền': m.isExclusive ? 'Có' : '',
        'Quảng cáo': (lk.adBrandsByMatch?.get(m.id) ?? []).map((b) => b.name).join(', '),
      };
    });
}

// ---------- ICS ----------
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
}

/** Build an .ics calendar (RFC 5545) for the given matches. */
export function buildICS(matches: Match[], lk: SheetLookups, calName = 'TV360 Sports – Lịch trực'): string {
  const stamp = icsDate(new Date().toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TV360 Sports Content Hub//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(calName)}`,
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
  ];
  for (const m of matches) {
    const c = lk.competitions.get(m.competitionId);
    const stage = stageNameOf(m, lk.stages);
    const channels = m.channelIds.map((id) => lk.channels.get(id)?.name).filter(Boolean).join(', ');
    const staff = (lk.staffByMatch.get(m.id) ?? []).map((id) => lk.staff.get(id)?.displayName).filter(Boolean).join(', ');
    const desc = [
      c ? `Giải: ${c.name}` : '',
      stage ? `Vòng/Bảng: ${stage}` : '',
      channels ? `Kênh: ${channels}` : '',
      staff ? `Phụ trách: ${staff}` : '',
      m.note ? `Ghi chú: ${m.note}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${m.id}@tv360-sports-hub`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(m.startAt)}`,
      `DTEND:${icsDate(matchEnd(m))}`,
      fold(`SUMMARY:${icsText(`[${c?.shortName ?? ''}] ${m.title}`)}`),
      fold(`DESCRIPTION:${icsText(desc)}`),
      ...(channels ? [fold(`LOCATION:${icsText(channels)}`)] : []),
      `STATUS:${m.status === 'cancelled' ? 'CANCELLED' : m.status === 'scheduled' ? 'TENTATIVE' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
