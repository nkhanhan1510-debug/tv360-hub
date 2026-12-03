import type { ActivityLog, AvailabilityConfirmation, Match, Staff } from '@/types';
import { matchEnd } from '@/lib/time';

/** Match is live: explicit status, or now inside [start, expected end) and not finished/cancelled. */
export function isLive(m: Match, now: Date): boolean {
  if (m.status === 'live') return true;
  if (m.status === 'finished' || m.status === 'cancelled' || m.status === 'postponed') return false;
  const s = new Date(m.startAt).getTime();
  return now.getTime() >= s && now.getTime() < new Date(matchEnd(m)).getTime();
}

/** Staff expected to confirm their weekly availability (active, not viewer). */
export const dutyStaff = (staff: Staff[]) => staff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer');

export function unconfirmedStaff(staff: Staff[], confirmations: AvailabilityConfirmation[], week: string): Staff[] {
  const done = new Set(confirmations.filter((c) => c.weekStart === week).map((c) => c.staffId));
  return dutyStaff(staff).filter((s) => !done.has(s.id));
}

const ENTITY_LABEL: Record<string, string> = {
  sports: 'môn thể thao',
  broadcastChannels: 'kênh phát sóng',
  socialPlatforms: 'nền tảng',
  taskTypes: 'loại đầu việc',
  assignmentRoles: 'vai trò',
  participants: 'đội/VĐV',
  competitions: 'giải đấu',
  seasons: 'mùa giải',
  stages: 'vòng đấu',
  competitionLinks: 'liên kết',
  taskTemplates: 'mẫu đầu việc',
  staff: 'thành viên',
  matches: 'trận',
  busySlots: 'lịch bận',
  availabilityConfirmations: 'xác nhận lịch bận',
  assignments: 'phân công',
  shiftSwapRequests: 'yêu cầu đổi ca',
  schedulePublications: 'công bố lịch',
  tasks: 'đầu việc',
  publishingRecords: 'nội dung xuất bản',
  importBatches: 'lô import',
  importMappings: 'mẫu ánh xạ import',
  appSettings: 'cài đặt',
};

const ACTION_LABEL: Record<string, string> = {
  create: 'đã tạo',
  update: 'đã cập nhật',
  delete: 'đã xóa',
  override: 'đã ghi đè',
  import: 'đã import',
  revert: 'đã hoàn tác',
  publish: 'đã công bố',
};

export const entityLabel = (e: string) => ENTITY_LABEL[e] ?? e;
export const actionLabel = (a: string) => ACTION_LABEL[a] ?? a;

/** Best-effort human title of the logged entity from after/before snapshot. */
export function logSubject(l: ActivityLog): string {
  for (const snap of [l.after, l.before]) {
    if (snap && typeof snap === 'object') {
      const o = snap as Record<string, unknown>;
      for (const k of ['title', 'displayName', 'name', 'fileName', 'weekStart']) if (typeof o[k] === 'string' && o[k]) return o[k] as string;
    }
  }
  return '';
}
