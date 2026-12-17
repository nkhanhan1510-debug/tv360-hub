import { MatchAdMarks } from './MatchAdMarks';
/**
 * UI helpers shared by Board / Busy / My pages: reactive board context, override flow, match chip.
 */
import { newsletterShiftsByStaff } from '@/lib/shifts';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useCollection, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { Button, Checkbox, Modal, Textarea, useToast } from '@/components/ui';
import { ConflictBadge } from '@/components/shared';
import { cn } from '@/lib/cn';
import { formatVN, nightLabel } from '@/lib/time';
import type { ConflictLevel, Competition, Match } from '@/types';
import type { ConflictResult } from '@/lib/conflicts';
import type { ActionResult, BoardContext, OverrideInput } from './assignmentActions';
import { MatchTitle } from '@/features/teamLogos';

/** Reactive BoardContext (re-computed when any relevant collection changes). */
export function useBoardContext(): BoardContext {
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const busySlots = useCollection('busySlots');
  const confirmations = useCollection('availabilityConfirmations');
  const staff = useCollection('staff');
  const newsletters = useCollection('newsletters');
  const newsletterTasks = useCollection('newsletterTasks');
  const settings = useSettings();
  const shiftMinutes = settings.newsletter?.shiftMinutes;
  const newsletterShiftsMap = useMemo(() => newsletterShiftsByStaff(newsletters, newsletterTasks, { shiftMinutes }), [newsletters, newsletterTasks, shiftMinutes]);
  return useMemo(
    () => ({ matches, assignments, busySlots, confirmations, staff, settings, newsletters, newsletterTasks, shiftMinutes, newsletterShiftsByStaff: newsletterShiftsMap }),
    [newsletterShiftsMap, matches, assignments, busySlots, confirmations, staff, settings, newsletters, newsletterTasks, shiftMinutes],
  );
}

export const LEVEL_TINT: Record<ConflictLevel, string> = {
  ok: 'bg-success-soft/70',
  warn: 'bg-warning-soft/80',
  error: 'bg-danger-soft/80',
  blocked: 'bg-danger-soft/80',
};
export const LEVEL_RING: Record<ConflictLevel, string> = {
  ok: 'ring-success',
  warn: 'ring-warning',
  error: 'ring-danger',
  blocked: 'ring-danger',
};

// ---------- Override dialog ----------
interface OverrideState {
  title: string;
  result: ConflictResult;
  retry: (o: OverrideInput) => ActionResult<unknown>;
  onDone?: (r: ActionResult<unknown>) => void;
}

/**
 * const ov = useOverrideFlow();
 * ov.run('Phân công X', (override) => assignStaff({... override, canOverride }), onDone)
 * render {ov.dialog}
 * Shows toast on success/failure; error-level → opens the override dialog (checkbox + mandatory reason).
 */
export function useOverrideFlow() {
  const { can, currentStaff } = useAuth();
  const toast = useToast();
  const [state, setState] = useState<OverrideState | null>(null);
  const [ack, setAck] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const run = useCallback(
    (
      title: string,
      action: (override?: OverrideInput) => ActionResult<unknown>,
      onDone?: (r: ActionResult<unknown>) => void,
      successMsg?: string,
    ) => {
      const r = action();
      if (r.ok) {
        const warns = r.result?.issues.filter((i) => i.level === 'warn') ?? [];
        if (successMsg !== '') {
          if (warns.length) toastRef.current.warning(successMsg ?? 'Đã lưu (có cảnh báo)', warns.map((w) => w.message).join(' · '));
          else toastRef.current.success(successMsg ?? 'Đã lưu');
        }
        onDone?.(r);
        return;
      }
      if (r.needsOverride && r.result) {
        if (!can('override')) {
          toastRef.current.error('Có xung đột — chỉ Manager/Admin được ghi đè', r.result.issues.filter((i) => i.level === 'error').map((i) => i.message).join(' · '));
          return;
        }
        setAck(false);
        setReason('');
        setErr(null);
        setState({ title, result: r.result, retry: (o) => action(o), onDone });
        return;
      }
      toastRef.current.error(r.message);
    },
    [can],
  );

  const close = () => setState(null);
  const submit = () => {
    if (!state || !currentStaff) return;
    if (!ack) return setErr('Hãy tick xác nhận đã xem xung đột');
    if (!reason.trim()) return setErr('Bắt buộc nhập lý do ghi đè');
    const r = state.retry({ reason: reason.trim(), by: currentStaff.id });
    if (!r.ok) return setErr(r.message);
    toastRef.current.warning('Đã ghi đè xung đột', reason.trim());
    state.onDone?.(r);
    close();
  };

  const dialog: ReactNode = state ? (
    <Modal
      open
      onClose={close}
      title={
        <span className="inline-flex items-center gap-2 text-danger">
          <ShieldAlert size={18} /> Ghi đè xung đột
        </span>
      }
      description={state.title}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Hủy
          </Button>
          <Button variant="danger" onClick={submit} disabled={!ack || !reason.trim()}>
            Ghi đè & lưu
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-md border border-danger/30 bg-danger-soft/50 p-3">
          <div className="mb-1 flex items-center gap-2 text-sm font-medium">
            Chi tiết xung đột <ConflictBadge level={state.result.level} compact />
          </div>
          <ul className="space-y-1 text-sm">
            {state.result.issues.map((i, k) => (
              <li key={k} className={cn(i.level === 'error' || i.level === 'blocked' ? 'text-danger' : 'text-fg-muted')}>
                • {i.message}
              </li>
            ))}
          </ul>
        </div>
        <Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)} label="Tôi đã xem chi tiết xung đột và vẫn muốn phân công" />
        <Textarea label="Lý do ghi đè" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Đã trao đổi, bạn ấy sắp xếp được" />
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  ) : null;

  return { run, dialog };
}

// ---------- Match chip ----------
export function MatchChip({
  match,
  competition,
  className,
  right,
  compact,
  onClick,
  dashed,
}: {
  match: Match;
  competition?: Competition;
  className?: string;
  right?: ReactNode;
  compact?: boolean;
  onClick?: () => void;
  dashed?: boolean;
}) {
  const night = nightLabel(match.startAt);
  const color = competition?.primaryColor ?? '#9CA3AF';
  return (
    <div
      onClick={onClick}
      className={cn(
        'group relative min-w-0 rounded border border-border border-l-4 bg-surface px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm',
        onClick && 'cursor-pointer hover:bg-bg-muted',
        dashed && 'border-dashed',
        className,
      )}
      style={{ borderLeftColor: color }}
      title={`${match.title} · ${formatVN(match.startAt, 'HH:mm dd/MM')}${night ? ` · ${night}` : ''}`}
    >
      <div className="flex items-center gap-1">
        <span className="font-semibold tabular-nums">{formatVN(match.startAt, 'HH:mm')}</span>
        <span className="truncate rounded px-1 text-[10px] font-medium text-white" style={{ backgroundColor: color }}>
          {competition?.shortName ?? '—'}
        </span>
        {right && <span className="ml-auto shrink-0">{right}</span>}
      </div>
      <MatchTitle match={match} block size="xs" className={cn(compact && 'hidden sm:flex')} />
      {night && !compact && <div className="truncate text-[10px] text-primary">{night}</div>}
      {!compact && <MatchAdMarks match={match} className="mt-0.5" />}
    </div>
  );
}
