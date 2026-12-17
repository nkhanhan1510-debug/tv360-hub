/**
 * Side-effecting assignment / busy / swap actions shared by BoardPage, BusyPage and MySchedulePage.
 * All writes go through `db` (persisted + activity-logged) and notifications through `notify`.
 *
 * Draft mode: assign / move / unassign from the board are silent; "Công bố lịch tuần" sends the notifications.
 * Swap approvals and conflicts caused by new busy slots notify immediately.
 */
import { db } from '@/data';
import { managerIds, notify } from '@/services/notify';
import { conflictFields, evaluateOverride, isActiveAssignment, isActiveMatch, type ConflictResult } from '@/lib/conflicts';
import { newsletterShiftsByStaff } from '@/lib/shifts';
import { formatVN, matchWeekStart, nowISO, weekStart } from '@/lib/time';
import type { Assignment, AssignmentStatus, BusySlot, DateStr, ID, Match, ShiftSwapRequest } from '@/types';
import {
  busyDeadline,
  checkFor,
  computeWeekDiff,
  isAfterDeadline,
  pickRoleId,
  swappedAssignmentIds,
  type BoardContext,
} from './assignmentLogic';

export * from './assignmentLogic';

export type ActionResult<T = Assignment> =
  | { ok: true; value?: T; result?: ConflictResult }
  | { ok: false; message: string; needsOverride?: boolean; result?: ConflictResult };

export interface OverrideInput {
  reason: string;
  by: ID;
}

/** Snapshot context from the store. */
export function boardContext(): BoardContext {
  const settings = db.settings();
  const newsletters = db.list('newsletters');
  const newsletterTasks = db.list('newsletterTasks');
  const shiftMinutes = settings.newsletter?.shiftMinutes;
  return {
    newsletters,
    newsletterTasks,
    shiftMinutes,
    newsletterShiftsByStaff: newsletterShiftsByStaff(newsletters, newsletterTasks, { shiftMinutes }),
    matches: db.list('matches'),
    assignments: db.list('assignments'),
    busySlots: db.list('busySlots'),
    confirmations: db.list('availabilityConfirmations'),
    settings,
    staff: db.list('staff'),
  };
}

const matchLabel = (m: Match) => `${m.title} (${formatVN(m.startAt, 'HH:mm EEEEEE dd/MM')})`;
const staffName = (id: ID) => db.get('staff', id)?.displayName ?? '?';

// ---------- Assign ----------
export interface AssignInput {
  matchId: ID;
  staffId: ID;
  roleId?: ID;
  status?: AssignmentStatus;
  override?: OverrideInput;
  canOverride: boolean;
}

/** Validate & create an assignment (draft by default). Error-level needs override; blocked never allowed. */
export function assignStaff(input: AssignInput): ActionResult {
  const match = db.get('matches', input.matchId);
  const staff = db.get('staff', input.staffId);
  if (!match || !staff) return { ok: false, message: 'Không tìm thấy trận hoặc thành viên' };
  const ctx = boardContext();
  const result = checkFor(ctx, match, staff);
  const decision = evaluateOverride(result, input.override?.reason, input.canOverride);
  if (!decision.allowed) return { ok: false, message: decision.message ?? 'Không thể phân công', needsOverride: decision.requiresOverride, result };
  const roleId = input.roleId || pickRoleId(match.id, db.list('assignmentRoles'), ctx.assignments);
  const fields = conflictFields(result, decision.requiresOverride ? input.override : undefined);
  const a = db.insert(
    'assignments',
    { matchId: match.id, staffId: staff.id, roleId, status: input.status ?? 'draft', ...fields },
    decision.requiresOverride ? { action: 'override', note: input.override?.reason } : undefined,
  );
  return { ok: true, value: a, result };
}

// ---------- Move (drag between staff) ----------
export function moveAssignment(assignmentId: ID, toStaffId: ID, opts: { canOverride: boolean; override?: OverrideInput }): ActionResult {
  const a = db.get('assignments', assignmentId);
  if (!a || !isActiveAssignment(a)) return { ok: false, message: 'Phân công không còn hiệu lực' };
  if (a.staffId === toStaffId) return { ok: true, value: a };
  const match = db.get('matches', a.matchId);
  const staff = db.get('staff', toStaffId);
  if (!match || !staff) return { ok: false, message: 'Không tìm thấy trận hoặc thành viên' };
  const result = checkFor(boardContext(), match, staff, a.id);
  const decision = evaluateOverride(result, opts.override?.reason, opts.canOverride);
  if (!decision.allowed) return { ok: false, message: decision.message ?? 'Không thể đổi người', needsOverride: decision.requiresOverride, result };
  const fields = conflictFields(result, decision.requiresOverride ? opts.override : undefined);
  const logOpts = decision.requiresOverride ? { action: 'override', note: opts.override?.reason } : undefined;
  if (a.status === 'draft') {
    const updated = db.update('assignments', a.id, { staffId: toStaffId, ...fields }, logOpts);
    return { ok: true, value: updated, result };
  }
  // published/completed: keep history → old becomes 'reassigned', new draft for the new staff
  db.update('assignments', a.id, { status: 'reassigned' }, { note: `Đổi sang ${staff.displayName}` });
  const created = db.insert('assignments', { matchId: a.matchId, staffId: toStaffId, roleId: a.roleId, status: 'draft', ...fields }, logOpts);
  return { ok: true, value: created, result };
}

// ---------- Unassign ----------
/** Drafts are deleted; published ones become 'cancelled' (shown in the diff, notified on publish). */
export function unassign(assignmentId: ID): ActionResult {
  const a = db.get('assignments', assignmentId);
  if (!a) return { ok: false, message: 'Không tìm thấy phân công' };
  if (a.status === 'draft') db.remove('assignments', a.id);
  else if (isActiveAssignment(a)) db.update('assignments', a.id, { status: 'cancelled' }, { action: 'delete', note: 'Gỡ phân công' });
  return { ok: true };
}

export function changeRole(assignmentId: ID, roleId: ID) {
  return db.update('assignments', assignmentId, { roleId });
}

// ---------- Re-check ----------
const sameIssues = (a: Assignment, r: ConflictResult) =>
  JSON.stringify((a.conflictDetails ?? []).map((i) => i.code + (i.refId ?? ''))) === JSON.stringify(r.issues.map((i) => i.code + (i.refId ?? '')));

/**
 * Re-run checkAssignment for every active assignment of the staff (upcoming matches, or all when `includePast`)
 * and update hasConflict/conflictDetails. Returns assignments that became error-level (newly conflicting).
 */
export function recheckStaffAssignments(staffId: ID, opts: { includePast?: boolean } = {}): { assignment: Assignment; match: Match; result: ConflictResult }[] {
  const ctx = boardContext();
  const staff = ctx.staff.find((s) => s.id === staffId);
  if (!staff) return [];
  const now = Date.now();
  const byId = new Map(ctx.matches.map((m) => [m.id, m]));
  const newly: { assignment: Assignment; match: Match; result: ConflictResult }[] = [];
  for (const a of ctx.assignments) {
    if (a.staffId !== staffId || !isActiveAssignment(a) || a.status === 'completed') continue;
    const m = byId.get(a.matchId);
    if (!m || !isActiveMatch(m)) continue;
    if (!opts.includePast && new Date(m.startAt).getTime() + m.durationMin * 60_000 < now) continue;
    const r = checkFor(ctx, m, staff, a.id);
    const hasConflict = r.level === 'error' || r.level === 'blocked';
    if (hasConflict === a.hasConflict && sameIssues(a, r)) continue;
    const updated = db.update(
      'assignments',
      a.id,
      { hasConflict, conflictDetails: r.issues.length ? r.issues : null, ...(hasConflict ? {} : { overrideReason: null, overriddenBy: null }) },
      { note: 'Kiểm tra lại xung đột' },
    );
    if (hasConflict && !a.hasConflict && updated) newly.push({ assignment: updated, match: m, result: r });
  }
  return newly;
}

/** Recheck + notify managers about newly conflicting assignments. */
function recheckAndNotify(staffId: ID, cause: string) {
  const newly = recheckStaffAssignments(staffId);
  if (newly.length) {
    notify(managerIds(), {
      type: 'conflict',
      title: `Xung đột lịch: ${staffName(staffId)} có ${newly.length} ca trực trùng lịch bận`,
      body: `${cause}\n` + newly.map((n) => `• ${matchLabel(n.match)}: ${n.result.issues.filter((i) => i.level === 'error').map((i) => i.message).join('; ')}`).join('\n'),
      link: `/board?week=${matchWeekStart(newly[0].match.startAt)}`,
    });
  }
  return newly;
}

// ---------- Busy slots ----------
export type BusyInput = Pick<BusySlot, 'staffId' | 'startAt' | 'endAt' | 'kind'> & { reason?: string; recurrenceRule?: string | null };

const late = (startAt: string) => isAfterDeadline(weekStart(startAt), db.settings());

/** Create busy slots, mark late ones, recheck the staff's assignments, notify managers of conflicts / late registration. */
export function createBusySlots(rows: BusyInput[]): { slots: BusySlot[]; conflicts: number; late: number } {
  const valid = rows.filter((r) => new Date(r.endAt) > new Date(r.startAt));
  if (!valid.length) return { slots: [], conflicts: 0, late: 0 };
  const slots = db.insertMany(
    'busySlots',
    valid.map((r) => ({ ...r, reason: r.reason ?? '', recurrenceRule: r.recurrenceRule ?? null, isLate: late(r.startAt) })),
  );
  return afterBusyChange(slots, 'Thêm lịch bận');
}

export function updateBusySlot(id: ID, patch: Partial<BusyInput>) {
  const before = db.get('busySlots', id);
  if (!before) return { slots: [], conflicts: 0, late: 0 };
  const startAt = patch.startAt ?? before.startAt;
  const after = db.update('busySlots', id, { ...patch, isLate: before.isLate || late(startAt) });
  return after ? afterBusyChange([after], 'Sửa lịch bận') : { slots: [], conflicts: 0, late: 0 };
}

export function removeBusySlots(ids: ID[]) {
  const staffIds = new Set(ids.map((id) => db.get('busySlots', id)?.staffId).filter((x): x is ID => !!x));
  db.removeMany('busySlots', ids);
  staffIds.forEach((s) => recheckStaffAssignments(s));
}

function afterBusyChange(slots: BusySlot[], cause: string) {
  const actor = db.actorId();
  let conflicts = 0;
  const byStaff = new Map<ID, BusySlot[]>();
  slots.forEach((s) => byStaff.set(s.staffId, [...(byStaff.get(s.staffId) ?? []), s]));
  for (const [staffId, list] of byStaff) {
    conflicts += recheckAndNotify(staffId, `${cause} bởi ${actor ? staffName(actor) : 'hệ thống'}`).length;
    const lateOnes = list.filter((s) => s.isLate);
    // late registration by the member themself → tell managers
    if (lateOnes.length && actor === staffId) {
      notify(managerIds(), {
        type: 'late_busy',
        title: `${staffName(staffId)} đăng ký lịch bận muộn`,
        body: lateOnes.map((s) => `• ${formatVN(s.startAt, 'HH:mm dd/MM')} – ${formatVN(s.endAt, 'HH:mm dd/MM')}`).join('\n'),
        link: `/busy?week=${weekStart(lateOnes[0].startAt)}&tab=matrix`,
      });
    }
  }
  return { slots, conflicts, late: slots.filter((s) => s.isLate).length };
}

// ---------- Weekly confirmation ----------
export function confirmWeek(staffId: ID, ws: DateStr) {
  const settings = db.settings();
  const isLate = isAfterDeadline(ws, settings);
  const existing = db.list('availabilityConfirmations').find((c) => c.staffId === staffId && c.weekStart === ws);
  const rec = existing
    ? db.update('availabilityConfirmations', existing.id, { confirmedAt: nowISO(), isLate: existing.isLate || isLate })!
    : db.insert('availabilityConfirmations', { staffId, weekStart: ws, confirmedAt: nowISO(), isLate });
  if (isLate) {
    notify(managerIds(), {
      type: 'late_busy',
      title: `${staffName(staffId)} xác nhận lịch tuần muộn`,
      body: `Tuần bắt đầu ${formatVN(ws + 'T12:00:00+07:00', 'dd/MM/yyyy')} — hạn chốt ${formatVN(busyDeadline(ws, settings), 'HH:mm dd/MM')}`,
      link: `/busy?week=${ws}&tab=matrix`,
    });
  }
  recheckStaffAssignments(staffId);
  return rec;
}

// ---------- Publish ----------
export function publishWeek(ws: DateStr, by: ID, note?: string) {
  const diff = computeWeekDiff(ws, db.list('matches'), db.list('assignments'), db.list('schedulePublications'), swappedAssignmentIds(db.list('shiftSwapRequests')));
  const matchById = new Map(db.list('matches').map((m) => [m.id, m]));
  db.updateMany('assignments', diff.added.map((a) => a.id), { status: 'published' }, { action: 'publish' });
  const pub = db.insert('schedulePublications', { weekStart: ws, publishedBy: by, publishedAt: nowISO(), note: note ?? '' }, { action: 'publish' });
  const affected = new Set([...diff.added, ...diff.removed].map((a) => a.staffId));
  for (const sid of affected) {
    const add = diff.added.filter((a) => a.staffId === sid);
    const rem = diff.removed.filter((a) => a.staffId === sid);
    const lines = [
      ...add.map((a) => matchById.get(a.matchId)).filter((m): m is Match => !!m).sort((x, y) => x.startAt.localeCompare(y.startAt)).map((m) => `+ ${matchLabel(m)}`),
      ...rem.map((a) => matchById.get(a.matchId)).filter((m): m is Match => !!m).map((m) => `− ${matchLabel(m)}`),
    ];
    notify(sid, {
      type: 'schedule_published',
      title: `Lịch trực tuần ${formatVN(ws + 'T12:00:00+07:00', 'dd/MM')} đã công bố${add.length ? ` · ${add.length} ca mới` : ''}${rem.length ? ` · gỡ ${rem.length} ca` : ''}`,
      body: lines.join('\n'),
      link: '/my',
    });
  }
  return { publication: pub, added: diff.added.length, removed: diff.removed.length, notified: affected.size };
}

// ---------- Shift swaps ----------
export function requestSwap(assignmentId: ID, fromStaffId: ID, toStaffId: ID, note?: string): ActionResult<ShiftSwapRequest> {
  const a = db.get('assignments', assignmentId);
  if (!a || !isActiveAssignment(a)) return { ok: false, message: 'Ca trực không còn hiệu lực' };
  if (a.staffId !== fromStaffId) return { ok: false, message: 'Bạn chỉ được đổi ca của chính mình' };
  if (fromStaffId === toStaffId) return { ok: false, message: 'Chọn người khác để đổi ca' };
  if (db.list('shiftSwapRequests').some((r) => r.assignmentId === a.id && (r.status === 'pending' || r.status === 'accepted')))
    return { ok: false, message: 'Ca này đã có yêu cầu đổi đang chờ xử lý' };
  const m = db.get('matches', a.matchId);
  const req = db.insert('shiftSwapRequests', { assignmentId: a.id, fromStaffId, toStaffId, status: 'pending', note: note ?? '', resolvedAt: null });
  notify(toStaffId, {
    type: 'swap_request',
    title: `${staffName(fromStaffId)} đề nghị bạn nhận ca trực`,
    body: `${m ? matchLabel(m) : ''}${note ? `\nGhi chú: ${note}` : ''}`,
    link: '/my',
  });
  return { ok: true, value: req };
}

export function cancelSwap(reqId: ID) {
  const r = db.get('shiftSwapRequests', reqId);
  if (!r || (r.status !== 'pending' && r.status !== 'accepted')) return;
  db.update('shiftSwapRequests', reqId, { status: 'cancelled', resolvedAt: nowISO() });
  notify(r.toStaffId, { type: 'swap_request', title: `${staffName(r.fromStaffId)} đã hủy yêu cầu đổi ca`, link: '/my' });
}

/** Perform the swap: old assignment → reassigned, new one for the target keeping role & status. */
function applySwap(req: ShiftSwapRequest, opts: { canOverride: boolean; override?: OverrideInput }): ActionResult {
  const a = db.get('assignments', req.assignmentId);
  if (!a || !isActiveAssignment(a)) return { ok: false, message: 'Ca trực không còn hiệu lực' };
  const match = db.get('matches', a.matchId);
  const target = db.get('staff', req.toStaffId);
  if (!match || !target) return { ok: false, message: 'Không tìm thấy trận hoặc thành viên' };
  const result = checkFor(boardContext(), match, target, a.id);
  const decision = evaluateOverride(result, opts.override?.reason, opts.canOverride);
  if (!decision.allowed) return { ok: false, message: decision.message ?? 'Không thể đổi ca', needsOverride: decision.requiresOverride, result };
  const fields = conflictFields(result, decision.requiresOverride ? opts.override : undefined);
  db.update('assignments', a.id, { status: 'reassigned' }, { note: `Đổi ca sang ${target.displayName}` });
  const created = db.insert(
    'assignments',
    { matchId: a.matchId, staffId: target.id, roleId: a.roleId, status: a.status === 'draft' ? 'draft' : 'published', ...fields },
    decision.requiresOverride ? { action: 'override', note: opts.override?.reason } : { note: 'Đổi ca' },
  );
  db.update('shiftSwapRequests', req.id, { status: 'approved', resolvedAt: nowISO() });
  notify([req.fromStaffId, req.toStaffId], {
    type: 'assignment_changed',
    title: `Đổi ca đã được áp dụng: ${staffName(req.fromStaffId)} → ${target.displayName}`,
    body: matchLabel(match),
    link: '/my',
  });
  return { ok: true, value: created, result };
}

/** Target staff answers a pending request. */
export function respondSwap(reqId: ID, accept: boolean): ActionResult<ShiftSwapRequest | Assignment> {
  const r = db.get('shiftSwapRequests', reqId);
  if (!r || r.status !== 'pending') return { ok: false, message: 'Yêu cầu không còn chờ xử lý' };
  if (!accept) {
    db.update('shiftSwapRequests', r.id, { status: 'rejected', resolvedAt: nowISO() });
    notify(r.fromStaffId, { type: 'swap_request', title: `${staffName(r.toStaffId)} đã từ chối nhận ca`, link: '/my' });
    return { ok: true };
  }
  const settings = db.settings();
  if (!settings.requireSwapApproval) {
    // no manager approval needed → apply now unless it causes an error-level conflict
    const res = applySwap(r, { canOverride: false });
    if (res.ok) return res;
  }
  const upd = db.update('shiftSwapRequests', r.id, { status: 'accepted' })!;
  notify(r.fromStaffId, { type: 'swap_request', title: `${staffName(r.toStaffId)} đã đồng ý nhận ca — chờ Manager duyệt`, link: '/my' });
  notify(managerIds(), {
    type: 'swap_request',
    title: `Yêu cầu đổi ca cần duyệt: ${staffName(r.fromStaffId)} → ${staffName(r.toStaffId)}`,
    link: '/board?tab=swaps',
  });
  return { ok: true, value: upd };
}

/** Manager approves / rejects an (accepted or pending) request. */
export function decideSwap(reqId: ID, approve: boolean, opts: { canOverride: boolean; override?: OverrideInput }): ActionResult {
  const r = db.get('shiftSwapRequests', reqId);
  if (!r || (r.status !== 'pending' && r.status !== 'accepted')) return { ok: false, message: 'Yêu cầu không còn chờ xử lý' };
  if (!approve) {
    db.update('shiftSwapRequests', r.id, { status: 'rejected', resolvedAt: nowISO() });
    notify([r.fromStaffId, r.toStaffId], { type: 'swap_request', title: 'Manager đã từ chối yêu cầu đổi ca', link: '/my' });
    return { ok: true };
  }
  return applySwap(r, opts);
}
