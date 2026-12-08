import type { ReactNode } from 'react';
import { AlertTriangle, Ban, CheckCircle2, ChevronLeft, ChevronRight, Search, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Misc';
import { useEntity } from '@/data/store';
import { addWeeksStr, weekLabel, weekStart } from '@/lib/time';
import type { Competition, ConflictIssue, ConflictLevel, ID, Staff } from '@/types';
import {
  ASSIGNMENT_STATUS_LABEL,
  MATCH_PRIORITY_LABEL,
  MATCH_STATUS_LABEL,
  PUBLISHING_STATUS_LABEL,
  SWAP_STATUS_LABEL,
  TASK_STATUS_LABEL,
} from '@/types';

// ---------- CompetitionBadge ----------
export interface CompetitionBadgeProps {
  /** pass either competition object or id */
  competition?: Competition | null;
  competitionId?: ID | null;
  /** show full name instead of shortName */
  full?: boolean;
  solid?: boolean;
  className?: string;
}

export function CompetitionBadge({ competition, competitionId, full, solid, className }: CompetitionBadgeProps) {
  const fromStore = useEntity('competitions', competition ? null : competitionId);
  const c = competition ?? fromStore;
  if (!c) return <Badge className={className}>—</Badge>;
  return (
    <Badge color={c.primaryColor} solid={solid} className={className} title={c.name}>
      {c.logoUrl ? <img src={c.logoUrl} alt="" className="h-3 w-3 rounded-sm object-contain" /> : null}
      {full ? c.name : c.shortName || c.name}
    </Badge>
  );
}

// ---------- StaffAvatar ----------
export interface StaffAvatarProps {
  staff?: Staff | null;
  staffId?: ID | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** render display name next to avatar */
  showName?: boolean;
  className?: string;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

export function StaffAvatar({ staff, staffId, size = 'sm', showName, className }: StaffAvatarProps) {
  const fromStore = useEntity('staff', staff ? null : staffId);
  const s = staff ?? fromStore;
  const dim = { xs: 'h-5 w-5 text-[9px]', sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-xs', lg: 'h-12 w-12 text-sm' }[size];
  const name = s?.displayName ?? '?';
  const avatar = s?.avatarUrl ? (
    <img src={s.avatarUrl} alt={name} className={cn('shrink-0 rounded-full object-cover', dim)} />
  ) : (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', dim)}
      style={{ backgroundColor: s?.color ?? '#9CA3AF' }}
      title={s?.fullName}
    >
      {initials(name)}
    </span>
  );
  if (!showName) return <span className={className}>{avatar}</span>;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      {avatar}
      <span className="truncate text-sm">{name}</span>
    </span>
  );
}

// ---------- StatusBadge ----------
type StatusKind = 'match' | 'assignment' | 'task' | 'publishing' | 'swap' | 'priority';

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  // match
  scheduled: 'default',
  confirmed: 'info',
  live: 'primary',
  finished: 'success',
  postponed: 'warning',
  cancelled: 'outline',
  // assignment
  draft: 'warning',
  published: 'success',
  completed: 'success',
  reassigned: 'outline',
  // task
  todo: 'default',
  in_progress: 'info',
  review: 'warning',
  needs_fix: 'danger',
  done: 'success',
  skipped: 'outline',
  // publishing
  unscheduled: 'default',
  error: 'danger',
  removed: 'outline',
  // swap
  pending: 'warning',
  accepted: 'info',
  rejected: 'danger',
  approved: 'success',
  // priority
  normal: 'default',
  high: 'warning',
  big: 'primary',
};

const LABELS: Record<StatusKind, Record<string, string>> = {
  match: MATCH_STATUS_LABEL,
  assignment: ASSIGNMENT_STATUS_LABEL,
  task: TASK_STATUS_LABEL,
  publishing: PUBLISHING_STATUS_LABEL,
  swap: SWAP_STATUS_LABEL,
  priority: MATCH_PRIORITY_LABEL,
};

/** <StatusBadge kind="task" status="done" /> — Vietnamese label + color by status. */
export function StatusBadge({ kind, status, className }: { kind: StatusKind; status: string; className?: string }) {
  // 'published' means 'Đã đăng' in publishing, 'Đã công bố' in assignment — label table handles that.
  const variant = kind === 'publishing' && status === 'scheduled' ? 'info' : (STATUS_VARIANT[status] ?? 'default');
  return (
    <Badge variant={variant} dot className={className}>
      {LABELS[kind][status] ?? status}
    </Badge>
  );
}

// ---------- ConflictBadge ----------
const CONFLICT_UI: Record<ConflictLevel, { variant: BadgeVariant; label: string; Icon: typeof CheckCircle2 }> = {
  ok: { variant: 'success', label: 'Rảnh', Icon: CheckCircle2 },
  warn: { variant: 'warning', label: 'Cảnh báo', Icon: AlertTriangle },
  error: { variant: 'danger', label: 'Xung đột', Icon: XCircle },
  blocked: { variant: 'danger', label: 'Chặn', Icon: Ban },
};

/** Level badge with tooltip listing issue messages. `compact` = icon only. */
export function ConflictBadge({
  level,
  issues = [],
  label,
  compact,
  className,
}: {
  level: ConflictLevel;
  issues?: ConflictIssue[];
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const ui = CONFLICT_UI[level];
  const tip = issues.length ? (
    <ul className="space-y-0.5">
      {issues.map((i, k) => (
        <li key={k}>• {i.message}</li>
      ))}
    </ul>
  ) : null;
  return (
    <Tooltip content={tip}>
      <Badge variant={ui.variant} className={className}>
        <ui.Icon size={12} />
        {!compact && (label ?? (level === 'warn' && issues.length === 1 ? shortWarn(issues[0]) : ui.label))}
      </Badge>
    </Tooltip>
  );
}

const shortWarn = (i: ConflictIssue) =>
  ({ PARALLEL_OK: 'Trực song song', UNCONFIRMED_WEEK: 'Chưa xác nhận', OVER_MAX_MATCHES: 'Vượt số trận', HIGH_WORKLOAD: 'Workload cao', SHORT_REST: 'Nghỉ ít' } as Record<string, string>)[i.code] ?? 'Cảnh báo';

// ---------- DateRangeNav ----------
/** Week navigator: ‹ Tuần trước | Tuần này | Tuần sau › with label. `value` is Monday 'yyyy-MM-dd'. */
export function DateRangeNav({ value, onChange, className }: { value: string; onChange: (weekStart: string) => void; className?: string }) {
  const current = weekStart(new Date());
  return (
    <div className={cn('inline-flex flex-wrap items-center gap-2', className)}>
      <div className="inline-flex items-center rounded-md border border-border bg-surface">
        <Button variant="ghost" size="sm" onClick={() => onChange(addWeeksStr(value, -1))} aria-label="Tuần trước" className="rounded-r-none">
          <ChevronLeft size={16} /> <span className="hidden sm:inline">Tuần trước</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange(current)}
          className={cn('rounded-none border-x border-border', value === current && 'text-primary')}
        >
          Tuần này
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChange(addWeeksStr(value, 1))} aria-label="Tuần sau" className="rounded-l-none">
          <span className="hidden sm:inline">Tuần sau</span> <ChevronRight size={16} />
        </Button>
      </div>
      <span className="text-sm font-medium">{weekLabel(value)}</span>
    </div>
  );
}

// ---------- FilterBar ----------
export function FilterBar({ children, actions, className }: { children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3', className)}>
      <div className="flex flex-1 flex-wrap items-end gap-2 [&>*]:min-w-[140px]">{children}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---------- SearchInput ----------
export function SearchInput({
  value,
  onChange,
  placeholder = 'Tìm kiếm…',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="field pl-8 pr-7" />
      {value && (
        <button className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg" onClick={() => onChange('')} aria-label="Xóa">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** Vietnamese-insensitive normalize for search: lowercase, strip diacritics, đ->d. */
export const normalizeVN = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd');

export { CompetitionAvatar } from './CompetitionAvatar';
export type { CompetitionAvatarSize } from './CompetitionAvatar';
export { PasteImageButton } from './PasteImageButton';
