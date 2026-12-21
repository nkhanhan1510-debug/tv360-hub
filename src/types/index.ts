/**
 * Domain models for TV360 Sports Content Hub (Appendix A, camelCase).
 * - All ids are strings (uuid).
 * - All datetimes are ISO strings (UTC or with offset). Dates (yyyy-MM-dd) are plain strings.
 */

export type ID = string;
export type ISODate = string; // ISO 8601 datetime
export type DateStr = string; // 'yyyy-MM-dd'

export interface BaseEntity {
  id: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------- Catalog ----------
export type EventKind = 'head_to_head' | 'individual' | 'race';

export interface Sport extends BaseEntity {
  name: string;
  icon?: string;
  eventKind: EventKind;
  defaultDurationMin: number;
  sortOrder: number;
  isActive: boolean;
}

export interface BroadcastChannel extends BaseEntity {
  name: string;
  code?: string;
  note?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface SocialPlatform extends BaseEntity {
  name: string;
  icon?: string; // e.g. 'facebook' | 'youtube' | 'tiktok' | lucide name
  pageUrl?: string;
  sortOrder: number;
  isActive: boolean;
}

export type DeadlineAnchor = 'start' | 'end';

export interface TaskType extends BaseEntity {
  name: string;
  icon?: string;
  color: string;
  deadlineAnchor: DeadlineAnchor;
  /** minutes relative to anchor (negative = before) */
  deadlineOffsetMin: number;
  defaultPlatformIds: ID[];
  sortOrder: number;
  isActive: boolean;
}

export interface AssignmentRole extends BaseEntity {
  name: string;
  /** stable code for built-in roles (see HIGHLIGHT_ROLE_DEFS) */
  code?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Participant extends BaseEntity {
  sportId: ID;
  name: string;
  shortName?: string;
  logoUrl?: string;
  country?: string;
  isActive: boolean;
}

// ---------- Competitions ----------
export type LicenseStatus = 'active' | 'expired' | 'upcoming';

export interface Competition extends BaseEntity {
  sportId: ID;
  name: string;
  shortName: string;
  groupName?: string;
  logoUrl?: string;
  primaryColor: string;
  secondaryColor?: string;
  description?: string;
  defaultDurationMin?: number | null;
  defaultChannelIds: ID[];
  defaultPlatformIds: ID[];
  licenseStatus: LicenseStatus;
  sortOrder: number;
  isActive: boolean;
}

export interface Season extends BaseEntity {
  competitionId: ID;
  name: string;
  startDate: DateStr;
  endDate: DateStr;
  isCurrent: boolean;
}

export type StageKind = 'group' | 'round' | 'race' | 'other';

export interface Stage extends BaseEntity {
  seasonId: ID;
  name: string;
  kind: StageKind;
  sortOrder: number;
}

export type CompetitionLinkKind = 'brand_assets' | 'content_archive' | 'guideline' | 'template' | 'other';

export interface CompetitionLink extends BaseEntity {
  competitionId: ID;
  seasonId?: ID | null;
  title: string;
  kind: CompetitionLinkKind;
  url: string;
  note?: string;
  isActive: boolean;
  updatedBy?: ID | null;
}

export interface TaskTemplate extends BaseEntity {
  competitionId: ID;
  stageId?: ID | null;
  taskTypeId: ID;
  isDefaultSelected: boolean;
  sortOrder: number;
}

// ---------- Staff ----------
export type SystemRole = 'admin' | 'manager' | 'producer' | 'viewer';
export type StaffStatus = 'active' | 'on_leave' | 'left';

export interface Staff extends BaseEntity {
  authUserId?: string | null;
  fullName: string;
  /** unique short name used in schedule & import mapping */
  displayName: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  color: string;
  systemRole: SystemRole;
  maxMatchesPerWeek: number;
  status: StaffStatus;
  preferredCompetitionIds: ID[];
}

// ---------- Schedule ----------
export type MatchPriority = 'normal' | 'high' | 'big';
export type MatchStatus = 'scheduled' | 'confirmed' | 'live' | 'finished' | 'postponed' | 'cancelled';
export type MatchSource = 'manual' | 'import' | 'seed' | 'sheet';

export interface Match extends BaseEntity {
  competitionId: ID;
  seasonId?: ID | null;
  stageId?: ID | null;
  homeParticipantId?: ID | null;
  awayParticipantId?: ID | null;
  title: string;
  startAt: ISODate;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  channelIds: ID[];
  platformIds: ID[];
  requiredStaff: number;
  priority: MatchPriority;
  status: MatchStatus;
  note?: string;
  source: MatchSource;
  sourceFileName?: string;
  importBatchId?: ID | null;
  createdBy?: ID | null;
  // ---- Google Sheet sync (phase 2) ----
  /** sha1(norm(competition)|date|norm(title)) — stable key for sheet rows */
  syncKey?: string | null;
  sheetRow?: number | null;
  sheetHot?: boolean;
  /** manual priority; wins over sheetHot / priority when not null */
  priorityOverride?: MatchPriority | null;
  /** read-only raw sheet columns (staff text etc.) */
  sheetMeta?: Record<string, string> | null;
  sheetMissingAt?: ISODate | null;
  publishedAt?: ISODate | null;
  publishedBy?: ID | null;
  /** exclusive-rights match (from sheet) */
  isExclusive?: boolean;
}

export type BusyKind = 'personal' | 'leave' | 'sick' | 'other';

export interface BusySlot extends BaseEntity {
  staffId: ID;
  startAt: ISODate;
  endAt: ISODate;
  kind: BusyKind;
  reason?: string;
  recurrenceRule?: string | null;
  /** registered after weekly deadline */
  isLate?: boolean;
}

export interface AvailabilityConfirmation extends BaseEntity {
  staffId: ID;
  /** Monday 'yyyy-MM-dd' (local VN) */
  weekStart: DateStr;
  confirmedAt: ISODate;
  isLate: boolean;
}

export type AssignmentStatus = 'draft' | 'published' | 'completed' | 'reassigned' | 'cancelled';

export interface ConflictIssue {
  code: ConflictCode;
  level: ConflictLevel;
  message: string;
  /** related entity id (busy slot / match) if any */
  refId?: ID;
  /** structured counts for PARALLEL_EXCEEDED (so UIs need not parse message text) */
  details?: { count: number; matches: number; newsletters: number };
}

export interface Assignment extends BaseEntity {
  matchId: ID;
  staffId: ID;
  roleId: ID;
  status: AssignmentStatus;
  hasConflict: boolean;
  conflictDetails?: ConflictIssue[] | null;
  overrideReason?: string | null;
  overriddenBy?: ID | null;
}

export type SwapStatus = 'pending' | 'accepted' | 'rejected' | 'approved' | 'cancelled';

export interface ShiftSwapRequest extends BaseEntity {
  assignmentId: ID;
  fromStaffId: ID;
  toStaffId: ID;
  status: SwapStatus;
  note?: string;
  resolvedAt?: ISODate | null;
}

export interface SchedulePublication extends BaseEntity {
  weekStart: DateStr;
  publishedBy: ID;
  publishedAt: ISODate;
  note?: string;
}

// ---------- Production ----------
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'needs_fix' | 'done' | 'skipped';

export interface ChecklistItem {
  id: ID;
  text: string;
  done: boolean;
}

export interface Task extends BaseEntity {
  matchId?: ID | null;
  competitionId?: ID | null;
  taskTypeId?: ID | null;
  title: string;
  assigneeId?: ID | null;
  deadlineAt?: ISODate | null;
  priority: TaskPriority;
  status: TaskStatus;
  note?: string;
  assetUrl?: string;
  checklist: ChecklistItem[];
}

export type PublishingStatus = 'unscheduled' | 'scheduled' | 'published' | 'error' | 'removed' | 'cancelled';

export interface PublishingRecord extends BaseEntity {
  matchId?: ID | null;
  taskId?: ID | null;
  title: string;
  contentType?: string;
  platformId?: ID | null;
  pageName?: string;
  ownerId?: ID | null;
  scheduledAt?: ISODate | null;
  publishedAt?: ISODate | null;
  status: PublishingStatus;
  postUrl?: string;
  note?: string;
}

// ---------- System ----------
export interface ImportStats {
  created: number;
  updated: number;
  skipped: number;
  conflicts: number;
  [k: string]: number;
}

export interface ImportBatch extends BaseEntity {
  fileName: string;
  source: 'xlsx' | 'csv' | 'gsheet' | 'paste' | string;
  mapping?: Record<string, string> | null;
  stats: ImportStats;
  /** ids created by this batch, used for undo */
  createdMatchIds?: ID[];
  createdAssignmentIds?: ID[];
  createdTaskIds?: ID[];
  createdBy?: ID | null;
  revertedAt?: ISODate | null;
}

export interface ImportMapping extends BaseEntity {
  name: string;
  /** target field -> source column header */
  mapping: Record<string, string>;
}

export type NotificationType =
  | 'assignment_new'
  | 'assignment_removed'
  | 'assignment_changed'
  | 'schedule_published'
  | 'match_changed'
  | 'match_postponed'
  | 'match_cancelled'
  | 'conflict'
  | 'swap_request'
  | 'task_due'
  | 'task_overdue'
  | 'busy_reminder'
  | 'shift_reminder'
  | 'daily_summary'
  | 'late_busy'
  | 'system';

export interface Notification extends BaseEntity {
  recipientId: ID;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
  isRead: boolean;
}

export type ActivityAction = 'create' | 'update' | 'delete' | 'override' | 'import' | 'revert' | 'publish' | string;

export interface ActivityLog extends BaseEntity {
  actorId?: ID | null;
  /** collection name */
  entity: CollectionName | string;
  entityId: ID;
  action: ActivityAction;
  before?: unknown;
  after?: unknown;
  note?: string;
}

export type ContentLinkOwnerType = 'match' | 'poster' | 'newsletter' | 'clip';
export type ContentLinkPlatform = 'facebook' | 'youtube' | 'tiktok' | 'instagram' | 'threads' | 'other';

export interface ContentLink extends BaseEntity {
  ownerType: ContentLinkOwnerType;
  ownerId: ID;
  slot: string;
  url: string;
  platform: ContentLinkPlatform;
  thumbnailUrl?: string | null;
  title?: string | null;
  fetchedAt?: ISODate | null;
  createdBy?: ID | null;
  thumbSource?: 'auto' | 'manual' | null;
  fetchError?: string | null;
  // ---- products (phase 6) ----
  /** 1-based index within (owner, slot); >1 = extra key moments */
  seq?: number;
  durationSec?: number | null;
  /** VN date 'YYYY-MM-DD' */
  publishedAt?: string | null;
  categoryId?: ID | null;
  ownerStaffId?: ID | null;
  /** fields auto-filled by link-preview (shown with an "auto" label) */
  autoFields?: string[];
}

/** Link slots of a match (ContentLink.slot where ownerType = 'match'). */
export const MATCH_LINK_SLOTS = [
  'poster_result',
  'hl_youtube',
  'hl_facebook',
  'hl_vertical_facebook',
  'hl_vertical_tiktok',
  'km_facebook',
  'km_youtube',
  'km_tiktok',
] as const;
export type MatchLinkSlot = (typeof MATCH_LINK_SLOTS)[number];

/** Built-in highlight production roles (seeded + ensured by ensureHighlightRoles). */
export const HIGHLIGHT_ROLE_DEFS = [
  { code: 'hl_cut', name: 'Cut highlight' },
  { code: 'km_fbyt', name: 'Key moment FB/YT' },
  { code: 'poster', name: 'Poster' },
  { code: 'km_tiktok', name: 'Key moment TikTok' },
] as const;

// ---------- Posters & newsletters ----------
export interface PosterType extends BaseEntity {
  name: string;
  color?: string | null;
  active: boolean;
  sortOrder: number;
}

export interface Poster extends BaseEntity {
  typeId: ID;
  title: string;
  competitionId?: ID | null;
  matchId?: ID | null;
  designerId?: ID | null;
  publishDate: DateStr;
  note?: string | null;
  thumbnailUrl?: string | null;
  createdBy?: ID | null;
}

export interface NewsletterType extends BaseEntity {
  name: string;
  color?: string | null;
  active: boolean;
  sortOrder: number;
}

export interface Newsletter extends BaseEntity {
  date: DateStr;
  slotIndex: number;
  /** 'HH:mm' (VN time) */
  time: string;
  typeId?: ID | null;
  title?: string | null;
  status: 'draft' | 'published';
  publishedAt?: ISODate | null;
}

export type NewsletterTaskKind = 'script' | 'voice' | 'edit_h' | 'edit_v';

export interface NewsletterTask extends BaseEntity {
  newsletterId: ID;
  kind: NewsletterTaskKind;
  /** 0 = primary person of the role, 1..2 = extra people (max 3 per role). Missing = 0. */
  seq?: number;
  staffId?: ID | null;
  doneAt?: ISODate | null;
  doneBy?: ID | null;
}

export interface NewsletterClip extends BaseEntity {
  newsletterId: ID;
  order: number;
  title: string;
  assigneeId?: ID | null;
  status: 'todo' | 'done';
  thumbnailUrl?: string | null;
}

export interface NewsletterSettings {
  /** 'HH:mm' list, one newsletter per slot */
  defaultSlots: string[];
  durationMin: number;
  /** Workload shift for a newsletter task = [time − shiftMinutes, time]. Default 60. */
  shiftMinutes?: number;
  /** Main newsletter staff, shown as checkboxes in every role (others via "Thêm"). */
  coreStaffIds?: string[];
}

export interface ScheduleSyncState {
  lastRunAt: ISODate | null;
  lastRunBy: ID | null;
  lastResult: string | null;
  /** normalized sheet competition name -> competition id (admin-managed) */
  competitionAliases?: Record<string, ID>;
  /** distinct sheet competition names seen in the last sync/preview */
  lastSeenCompetitionNames?: { key: string; name: string; count: number }[];
}

/** Single-row settings record (id = 'app'). */
export interface AppSettings extends BaseEntity {
  maxParallelMatches: number;
  /** busy registration deadline for next week: weekday (0=Sunday..6) + hour, in the week before */
  busyDeadlineWeekday: number;
  busyDeadlineHour: number;
  reminderHour: number;
  reminderBeforeMin: number;
  /** 0 = disabled */
  minRestHours: number;
  highWorkloadPct: number;
  requireSwapApproval: boolean;
  scheduleSync?: ScheduleSyncState | null;
  newsletter?: NewsletterSettings | null;
  /** months of data kept (default 3) */
  retentionMonths?: number;
}

// ---------- Ads & products (phase 6) ----------
export interface AdBrand extends BaseEntity {
  name: string;
  tvcUrl?: string | null;
  note?: string | null;
  isActive: boolean;
  sortOrder: number;
}
export interface MatchAdBrand extends BaseEntity {
  matchId: ID;
  brandId: ID;
}
/**
 * Result of one match, written by the Edge Function `live-scores` (API-Football) once the match is over.
 * One row per match. Staff only read it; a manager may set `apiFixtureId` by hand (linkMode 'manual').
 */
export type LiveLinkMode = 'auto' | 'manual';
export interface MatchLiveScore extends BaseEntity {
  matchId: ID;
  /** API-Football fixture id */
  apiFixtureId?: number | null;
  linkMode: LiveLinkMode;
  /** API-Football short status: NS, 1H, HT, 2H, ET, BT, P, SUSP, INT, FT, AET, PEN, PST, CANC, ABD, AWD, WO, LIVE, TBD */
  statusShort?: string | null;
  elapsed?: number | null;
  extraTime?: number | null;
  homeGoals?: number | null;
  awayGoals?: number | null;
  homePen?: number | null;
  awayPen?: number | null;
  homeName?: string | null;
  awayName?: string | null;
  /** last time the function read this fixture from the API */
  polledAt?: ISODate | null;
  /** how many times the function asked API-Football for the result */
  attempts?: number | null;
}
export interface NewsletterAdBrand extends BaseEntity {
  newsletterId: ID;
  brandId: ID;
}
export interface ProductCategory extends BaseEntity {
  name: string;
  isVideo: boolean;
  sortOrder: number;
  isActive: boolean;
}
export interface SlotCategoryMap extends BaseEntity {
  ownerType: ContentLinkOwnerType;
  /** '' matches every slot of the owner type */
  slotPrefix: string;
  categoryId: ID;
}

// ---------- Conflicts (shared with lib/conflicts) ----------
export type ConflictLevel = 'ok' | 'warn' | 'error' | 'blocked';
export type ConflictCode =
  | 'BUSY_OVERLAP' // A
  | 'PARALLEL_OK' // B within limit
  | 'PARALLEL_EXCEEDED' // B above limit
  | 'DUPLICATE_IN_MATCH' // C
  | 'UNCONFIRMED_WEEK' // D
  | 'OVER_MAX_MATCHES' // E
  | 'HIGH_WORKLOAD' // E
  | 'SHORT_REST' // F
  | 'STAFF_INACTIVE'
  | 'NEWSLETTER_OVERLAP';

// ---------- Collections ----------
export interface EntityMap {
  sports: Sport;
  broadcastChannels: BroadcastChannel;
  socialPlatforms: SocialPlatform;
  taskTypes: TaskType;
  assignmentRoles: AssignmentRole;
  participants: Participant;
  competitions: Competition;
  seasons: Season;
  stages: Stage;
  competitionLinks: CompetitionLink;
  taskTemplates: TaskTemplate;
  staff: Staff;
  matches: Match;
  busySlots: BusySlot;
  availabilityConfirmations: AvailabilityConfirmation;
  assignments: Assignment;
  shiftSwapRequests: ShiftSwapRequest;
  schedulePublications: SchedulePublication;
  tasks: Task;
  publishingRecords: PublishingRecord;
  importBatches: ImportBatch;
  importMappings: ImportMapping;
  notifications: Notification;
  activityLogs: ActivityLog;
  appSettings: AppSettings;
  contentLinks: ContentLink;
  posterTypes: PosterType;
  posters: Poster;
  newsletterTypes: NewsletterType;
  newsletters: Newsletter;
  newsletterTasks: NewsletterTask;
  newsletterClips: NewsletterClip;
  adBrands: AdBrand;
  matchAdBrands: MatchAdBrand;
  newsletterAdBrands: NewsletterAdBrand;
  productCategories: ProductCategory;
  slotCategoryMap: SlotCategoryMap;
  matchLiveScores: MatchLiveScore;
}

export type CollectionName = keyof EntityMap;

export const COLLECTIONS: CollectionName[] = [
  'sports',
  'broadcastChannels',
  'socialPlatforms',
  'taskTypes',
  'assignmentRoles',
  'participants',
  'competitions',
  'seasons',
  'stages',
  'competitionLinks',
  'taskTemplates',
  'staff',
  'matches',
  'busySlots',
  'availabilityConfirmations',
  'assignments',
  'shiftSwapRequests',
  'schedulePublications',
  'tasks',
  'publishingRecords',
  'importBatches',
  'importMappings',
  'notifications',
  'activityLogs',
  'appSettings',
  'contentLinks',
  'posterTypes',
  'posters',
  'newsletterTypes',
  'newsletters',
  'newsletterTasks',
  'newsletterClips',
  'adBrands',
  'matchAdBrands',
  'newsletterAdBrands',
  'productCategories',
  'slotCategoryMap',
  'matchLiveScores',
];

/** Payload for inserts: id/createdAt/updatedAt optional (auto-filled). */
export type NewEntity<C extends CollectionName> = Omit<EntityMap[C], 'id' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<BaseEntity, 'id' | 'createdAt' | 'updatedAt'>>;

export type Patch<C extends CollectionName> = Partial<Omit<EntityMap[C], 'id' | 'createdAt'>>;

// ---------- Vietnamese labels for enums ----------
export const MATCH_STATUS_LABEL: Record<MatchStatus, string> = {
  scheduled: 'Dự kiến',
  confirmed: 'Đã xác nhận',
  live: 'Đang diễn ra',
  finished: 'Đã kết thúc',
  postponed: 'Hoãn',
  cancelled: 'Hủy',
};
export const MATCH_PRIORITY_LABEL: Record<MatchPriority, string> = { normal: 'Thường', high: 'Cao', big: 'Big match' };
export const ASSIGNMENT_STATUS_LABEL: Record<AssignmentStatus, string> = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  completed: 'Hoàn thành',
  reassigned: 'Đã đổi người',
  cancelled: 'Đã hủy',
};
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'Chưa bắt đầu',
  in_progress: 'Đang làm',
  review: 'Chờ duyệt',
  needs_fix: 'Cần sửa',
  done: 'Hoàn thành',
  skipped: 'Bỏ qua',
};
export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Thấp', normal: 'Thường', high: 'Cao', urgent: 'Khẩn' };
export const PUBLISHING_STATUS_LABEL: Record<PublishingStatus, string> = {
  unscheduled: 'Chưa lên lịch',
  scheduled: 'Đã lên lịch',
  published: 'Đã đăng',
  error: 'Lỗi',
  removed: 'Gỡ',
  cancelled: 'Hủy',
};
export const BUSY_KIND_LABEL: Record<BusyKind, string> = { personal: 'Bận cá nhân', leave: 'Nghỉ phép', sick: 'Ốm', other: 'Khác' };
export const SWAP_STATUS_LABEL: Record<SwapStatus, string> = {
  pending: 'Chờ người nhận',
  accepted: 'Chờ duyệt',
  rejected: 'Từ chối',
  approved: 'Đã duyệt',
  cancelled: 'Đã hủy',
};
export const SYSTEM_ROLE_LABEL: Record<SystemRole, string> = { admin: 'Admin', manager: 'Manager', producer: 'Producer', viewer: 'Viewer' };
export const STAFF_STATUS_LABEL: Record<StaffStatus, string> = { active: 'Đang làm', on_leave: 'Tạm nghỉ', left: 'Đã nghỉ' };
export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  head_to_head: 'Đối đầu 2 đội',
  individual: 'Cá nhân/tay đua',
  race: 'Chặng đua/giải đấu',
};
export const LICENSE_STATUS_LABEL: Record<LicenseStatus, string> = { active: 'Đang có bản quyền', expired: 'Hết bản quyền', upcoming: 'Sắp tới' };
export const STAGE_KIND_LABEL: Record<StageKind, string> = { group: 'Bảng', round: 'Vòng', race: 'Chặng', other: 'Khác' };
export const LINK_KIND_LABEL: Record<CompetitionLinkKind, string> = {
  brand_assets: 'Brand Assets',
  content_archive: 'Kho sản phẩm',
  guideline: 'Brand Guideline',
  template: 'Template',
  other: 'Khác',
};
export const CONFLICT_LEVEL_LABEL: Record<ConflictLevel, string> = { ok: 'Rảnh', warn: 'Cảnh báo', error: 'Xung đột', blocked: 'Chặn' };
