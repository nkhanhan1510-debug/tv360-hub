/** Shallow-ish diff between two log snapshots (top-level fields; nested values compared by JSON). */
export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
  kind: 'added' | 'removed' | 'changed';
}

const IGNORED = new Set(['updatedAt', 'createdAt']);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function diffSnapshots(before: unknown, after: unknown): FieldChange[] {
  const b = isObj(before) ? before : {};
  const a = isObj(after) ? after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !IGNORED.has(k));
  const out: FieldChange[] = [];
  for (const k of keys) {
    if (same(b[k], a[k])) continue;
    const kind = !(k in b) || b[k] == null ? 'added' : !(k in a) || a[k] == null ? 'removed' : 'changed';
    out.push({ field: k, before: b[k], after: a[k], kind });
  }
  return out;
}

/** Human-readable label for an entity snapshot. */
export function snapshotLabel(snap: unknown): string | undefined {
  if (!isObj(snap)) return undefined;
  for (const k of ['title', 'displayName', 'name', 'fullName', 'fileName', 'weekStart']) {
    const v = snap[k];
    if (typeof v === 'string' && v) return v;
  }
  return undefined;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function formatValue(v: unknown, fmtDate: (iso: string) => string): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  if (typeof v === 'string') return ISO_RE.test(v) ? fmtDate(v) : v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) return v.length ? v.join(', ') : '(trống)';
  return JSON.stringify(v, null, 2);
}

export const FIELD_LABEL: Record<string, string> = {
  title: 'Tiêu đề',
  name: 'Tên',
  shortName: 'Tên ngắn',
  displayName: 'Tên hiển thị',
  fullName: 'Họ tên',
  startAt: 'Bắt đầu',
  endAt: 'Kết thúc',
  durationMin: 'Thời lượng (phút)',
  bufferBeforeMin: 'Buffer trước',
  bufferAfterMin: 'Buffer sau',
  status: 'Trạng thái',
  priority: 'Ưu tiên',
  note: 'Ghi chú',
  staffId: 'Nhân sự',
  matchId: 'Trận',
  roleId: 'Vai trò',
  competitionId: 'Giải',
  seasonId: 'Mùa giải',
  stageId: 'Vòng/Bảng',
  channelIds: 'Kênh phát',
  platformIds: 'Nền tảng',
  assigneeId: 'Người phụ trách',
  deadlineAt: 'Hạn chót',
  hasConflict: 'Có xung đột',
  conflictDetails: 'Chi tiết xung đột',
  overrideReason: 'Lý do ghi đè',
  overriddenBy: 'Người ghi đè',
  reason: 'Lý do',
  kind: 'Loại',
  url: 'Link',
  isActive: 'Đang dùng',
  requiredStaff: 'Số người cần',
  systemRole: 'Quyền',
  email: 'Email',
  maxMatchesPerWeek: 'Tối đa trận/tuần',
  checklist: 'Checklist',
  scheduledAt: 'Giờ lên lịch',
  publishedAt: 'Giờ đăng',
  postUrl: 'Link bài đăng',
  ownerId: 'Người phụ trách',
  isLate: 'Đăng ký muộn',
  confirmedAt: 'Xác nhận lúc',
  weekStart: 'Tuần',
  fromStaffId: 'Từ',
  toStaffId: 'Đến',
};

export const ENTITY_LABEL: Record<string, string> = {
  sports: 'Môn thể thao',
  broadcastChannels: 'Kênh phát sóng',
  socialPlatforms: 'Nền tảng MXH',
  taskTypes: 'Loại đầu việc',
  assignmentRoles: 'Vai trò phân công',
  participants: 'Đội/VĐV',
  competitions: 'Giải đấu',
  seasons: 'Mùa giải',
  stages: 'Vòng/Bảng',
  competitionLinks: 'Link Drive',
  taskTemplates: 'Mẫu đầu việc',
  staff: 'Nhân sự',
  matches: 'Trận đấu',
  busySlots: 'Lịch bận',
  availabilityConfirmations: 'Xác nhận lịch bận',
  assignments: 'Phân công',
  shiftSwapRequests: 'Đổi ca',
  schedulePublications: 'Công bố lịch',
  tasks: 'Đầu việc',
  publishingRecords: 'Xuất bản',
  importBatches: 'Lô import',
  importMappings: 'Mẫu ánh xạ import',
  notifications: 'Thông báo',
  activityLogs: 'Nhật ký',
  appSettings: 'Cài đặt',
};

export const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo',
  update: 'Sửa',
  delete: 'Xóa',
  override: 'Ghi đè',
  import: 'Import',
  revert: 'Hoàn tác',
  publish: 'Công bố',
};
