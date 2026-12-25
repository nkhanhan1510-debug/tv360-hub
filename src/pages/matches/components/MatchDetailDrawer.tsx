import { useMemo, useState, type ReactNode } from 'react';
import { Copy, ExternalLink, Pencil, Plus, Trash2, UserMinus } from 'lucide-react';
import { useAuth } from '@/auth';
import { CompetitionBadge, ConflictBadge, StaffAvatar, StatusBadge } from '@/components/shared';
import { Badge, Button, Drawer, Select, useConfirm, useToast } from '@/components/ui';
import { db, useCollection, useEntity } from '@/data';
import { isActiveAssignment, maxLevel } from '@/lib/conflicts';
import { formatVN, matchEnd, nightLabel, weekdayLongVN } from '@/lib/time';
import type { ID, Match } from '@/types';
import { ASSIGNMENT_STATUS_LABEL, LINK_KIND_LABEL, MATCH_PRIORITY_LABEL } from '@/types';
import { TASKS_ENABLED } from '@/lib/features';
import { HIGHLIGHT_STATUS_LABEL, MATCH_LINK_SLOT_LIST, expectedPlatform, highlightStatus, isHot } from '@/features/highlights';
import { findMergeCandidates, ignoreSyncKey, mergeMatches } from '@/features/scheduleSync';
import type { MatchPriority } from '@/types';
import { AdBadges, AdBrandSelect, ExclusiveBadge, setBrands } from '@/features/ads';
import { isFootballSport, LiveScorePanel } from '@/features/liveScores';
import type { AdBrand } from '@/types';
import { AdLinkModal } from './AdLinkModal';
import { LinksPanel } from './LinksPanel';
import { useMatchAds } from '../lib/useMatchAds';
import { assignStaff, deleteMatches, generateTasks, templatesFor, unassign } from '../lib/ops';
import { sheetStageName } from '../lib/pure';
import { MatchTitle } from '@/features/teamLogos';

export interface MatchDetailDrawerProps {
  matchId: ID | null;
  onClose: () => void;
  onEdit?: (m: Match) => void;
  onClone?: (m: Match) => void;
}

const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo',
  update: 'Cập nhật',
  delete: 'Xóa',
  override: 'Ghi đè',
  import: 'Import',
  revert: 'Hoàn tác',
  publish: 'Công bố',
};

export function MatchDetailDrawer({ matchId, onClose, onEdit, onClone }: MatchDetailDrawerProps) {
  const { can, isManager } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const match = useEntity('matches', matchId);
  const competition = useEntity('competitions', match?.competitionId);
  const season = useEntity('seasons', match?.seasonId);
  const stage = useEntity('stages', match?.stageId);
  const channels = useCollection('broadcastChannels');
  const platforms = useCollection('socialPlatforms');
  const roles = useCollection('assignmentRoles');
  const staff = useCollection('staff');
  const assignments = useCollection('assignments');
  const tasks = useCollection('tasks');
  const taskTypes = useCollection('taskTypes');
  const links = useCollection('competitionLinks');
  const logs = useCollection('activityLogs');
  const sports = useCollection('sports');
  const contentLinks = useCollection('contentLinks');
  const allMatches = useCollection('matches');
  const [addStaff, setAddStaff] = useState('');
  const [addRole, setAddRole] = useState('');
  const [linkBrand, setLinkBrand] = useState<AdBrand | null>(null);
  const ads = useMatchAds();

  const mine = useMemo(() => assignments.filter((a) => a.matchId === matchId), [assignments, matchId]);
  const active = mine.filter(isActiveAssignment);
  const myTasks = useMemo(() => tasks.filter((t) => t.matchId === matchId).sort((a, b) => (a.deadlineAt ?? '').localeCompare(b.deadlineAt ?? '')), [tasks, matchId]);
  const compLinks = links.filter(
    (l) => l.competitionId === match?.competitionId && l.isActive !== false && l.url && (!l.seasonId || l.seasonId === match?.seasonId),
  );
  const history = useMemo(() => {
    if (!matchId) return [];
    const related = new Set<ID>([matchId, ...mine.map((a) => a.id), ...myTasks.map((t) => t.id)]);
    return logs.filter((l) => related.has(l.entityId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 40);
  }, [logs, matchId, mine, myTasks]);

  const mergeCands = useMemo(() => (match ? findMergeCandidates(match, allMatches) : []), [match, allMatches]);

  if (!matchId) return null;
  if (!match)
    return (
      <Drawer open onClose={onClose} title="Chi tiết trận">
        <div className="text-sm text-fg-muted">Không tìm thấy trận (có thể đã bị xóa).</div>
      </Drawer>
    );

  const night = nightLabel(match.startAt);
  const sport = sports.find((s) => s.id === competition?.sportId);
  const level = maxLevel(active.flatMap((a) => (a.conflictDetails ?? []).map((i) => i.level)));
  const staffName = (id?: ID | null) => staff.find((s) => s.id === id)?.displayName ?? '—';

  const hlStatus = highlightStatus(match, contentLinks);
  const overrideValue = match.priorityOverride ?? 'auto';
  const setOverride = (v: string) => {
    const priorityOverride: MatchPriority | null = v === 'big' ? 'big' : v === 'normal' ? 'normal' : null;
    db.update('matches', match.id, { priorityOverride });
  };
  const setPublished = (on: boolean) =>
    db.update('matches', match.id, on ? { publishedAt: new Date().toISOString(), publishedBy: db.actorId() } : { publishedAt: null, publishedBy: null }, { action: on ? 'publish' : 'update' });
  const sheetEntries = Object.entries(match.sheetMeta ?? {});

  const doAssign = async () => {
    if (!addStaff) return;
    let out = assignStaff(match, addStaff, { roleId: addRole || undefined, canOverride: can('override') });
    if (!out.ok && out.requiresOverride && can('override')) {
      const reason = await confirm({
        title: 'Xung đột lịch',
        message: <div className="whitespace-pre-line">{(out.result?.issues ?? []).map((i) => '• ' + i.message).join('\n')}</div>,
        danger: true,
        confirmText: 'Ghi đè',
        input: { label: 'Lý do ghi đè', required: true },
      });
      if (!reason || typeof reason !== 'string') return;
      out = assignStaff(match, addStaff, { roleId: addRole || undefined, overrideReason: reason, canOverride: true });
    }
    if (!out.ok) return toast.error('Không phân công được', out.message);
    toast[out.result?.level === 'ok' ? 'success' : 'warning']('Đã phân công ' + staffName(addStaff), out.result?.issues.map((i) => i.message).join('; '));
    setAddStaff('');
  };

  const genMissingTasks = () => {
    const have = new Set(myTasks.map((t) => t.taskTypeId));
    const ids = templatesFor(match.competitionId, match.stageId).map((t) => t.taskTypeId).filter((id) => !have.has(id));
    if (!ids.length) return toast.info('Đã đủ đầu việc theo mẫu');
    const n = generateTasks(match, ids, active[0]?.staffId ?? null).length;
    toast.success(`Đã tạo ${n} đầu việc`);
  };

  const isSheet = match.source === 'sheet';
  const linkCount = contentLinks.filter((l) => l.ownerType === 'match' && l.ownerId === match.id && l.url.trim()).length;
  const deleteBlockedReason =
    active.length > 0 || linkCount > 0
      ? `Không thể xóa: trận còn ${active.length} phân công và ${linkCount} link nội dung. Hãy gỡ hết trước.`
      : null;

  const remove = async () => {
    if (deleteBlockedReason) return;
    if (!(await confirm({ title: 'Xóa trận?', message: `Xóa "${match.title}" cùng phân công và đầu việc liên quan.`, danger: true, confirmText: 'Xóa' }))) return;
    deleteMatches([match.id]);
    // Sheet rows are re-read every sync; tombstone the key so the match isn't recreated.
    if (match.source === 'sheet') ignoreSyncKey(match.syncKey);
    toast.success('Đã xóa trận');
    onClose();
  };

  const doMerge = async (fromId: ID, fromTitle: string) => {
    if (!(await confirm({ title: 'Gộp trận?', message: `Chuyển phân công và link từ "${fromTitle}" sang "${match.title}", rồi xóa trận cũ.`, confirmText: 'Gộp' }))) return;
    const r = mergeMatches(fromId, match.id);
    const msg = `Đã chuyển ${r.movedAssignments} phân công, ${r.movedLinks} link`;
    if (r.linkConflicts.length) toast.warning(msg, `Giữ link của trận này ở slot: ${r.linkConflicts.join(', ')}`);
    else toast.success(msg);
  };

  const Row = ({ k, children }: { k: string; children: ReactNode }) => (
    <div className="flex gap-3 py-1 text-sm">
      <div className="w-32 shrink-0 text-fg-muted">{k}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );

  return (
    <Drawer
      open
      onClose={onClose}
      widthClass="w-full sm:max-w-xl"
      title={<MatchTitle match={match} size="md" />}
      description={`${weekdayLongVN(match.startAt)}, ${formatVN(match.startAt, "dd/MM/yyyy 'lúc' HH:mm")}`}
      footer={
        can('editMatch') ? (
          <>
            <Button variant="ghost" icon={<Trash2 size={14} />} onClick={remove} disabled={!!deleteBlockedReason} title={deleteBlockedReason ?? undefined} className="mr-auto text-danger">
              Xóa
            </Button>
            {onClone && (
              <Button variant="outline" icon={<Copy size={14} />} onClick={() => onClone(match)}>
                Nhân bản
              </Button>
            )}
            {onEdit && (
              <Button icon={<Pencil size={14} />} onClick={() => onEdit(match)}>
                Sửa
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <CompetitionBadge competition={competition} full />
            <StatusBadge kind="match" status={match.status} />
            {match.priority !== 'normal' && <StatusBadge kind="priority" status={match.priority} />}
            <Badge variant={hlStatus === 'published' ? 'success' : hlStatus === 'awaiting' ? 'warning' : hlStatus === 'live' ? 'danger' : 'default'} data-testid="hl-status">
              {HIGHLIGHT_STATUS_LABEL[hlStatus]}
            </Badge>
            {isHot(match) && <Badge variant="warning">HOT</Badge>}
            {match.isExclusive && <ExclusiveBadge />}
            {active.length > 0 && level !== 'ok' && <ConflictBadge level={level} issues={active.flatMap((a) => a.conflictDetails ?? [])} />}
          </div>
          {isSheet && (
            <div role="note" className="mb-2 rounded-md bg-bg-muted px-3 py-1.5 text-xs text-fg-muted">
              Ngày/giờ, giải và tên trận đồng bộ từ Google Sheet — sửa trong Sheet.
            </div>
          )}
          {night && <div className="mb-2 rounded-md bg-warning-soft px-3 py-1.5 text-xs font-medium">{night}</div>}
          {isFootballSport(sport?.name) && <LiveScorePanel match={match} canManage={isManager} />}
          <Row k="Môn / Mùa">
            {sport?.name ?? '—'} {season ? `· ${season.name}` : ''}
          </Row>
          <Row k="Vòng/Bảng">{stage?.name || sheetStageName(match) || '—'}</Row>
          <Row k="Thời gian">
            {formatVN(match.startAt, 'HH:mm dd/MM')} → {formatVN(matchEnd(match), 'HH:mm dd/MM')} ({match.durationMin} phút)
            {(match.bufferBeforeMin || match.bufferAfterMin) > 0 && (
              <span className="text-fg-muted"> · trực trước {match.bufferBeforeMin}' / sau {match.bufferAfterMin}'</span>
            )}
          </Row>
          <Row k="Kênh">
            <div className="flex flex-wrap gap-1">
              {match.channelIds.length ? match.channelIds.map((id) => <Badge key={id}>{channels.find((c) => c.id === id)?.name ?? '?'}</Badge>) : '—'}
            </div>
          </Row>
          <Row k="Nền tảng">
            <div className="flex flex-wrap gap-1">
              {match.platformIds.length ? match.platformIds.map((id) => <Badge key={id} variant="outline">{platforms.find((c) => c.id === id)?.name ?? '?'}</Badge>) : '—'}
            </div>
          </Row>
          <Row k="Nhân sự cần">{match.requiredStaff}</Row>
          <Row k="Ưu tiên">{MATCH_PRIORITY_LABEL[match.priority]}</Row>
          <Row k="Nguồn">
            {match.source === 'import' ? `Import${match.sourceFileName ? ` – ${match.sourceFileName}` : ''}` : match.source === 'seed' ? 'Dữ liệu mẫu' : 'Thủ công'}
            {match.createdBy && ` · ${staffName(match.createdBy)}`}
          </Row>
          {match.note && <Row k="Ghi chú">{match.note}</Row>}
          <Row k="Quảng cáo">
            <div className="space-y-1">
              {isManager && (
                <AdBrandSelect brands={ads.brands} value={ads.idsByMatch.get(match.id) ?? []} onChange={(ids) => setBrands('match', match.id, ids)} manageHref="/admin/catalog?tab=adBrands" />
              )}
              <AdBadges brands={ads.byMatch.get(match.id) ?? []} canEdit={isManager} onAddLink={setLinkBrand} />
              {!isManager && !ads.byMatch.get(match.id)?.length && '—'}
            </div>
          </Row>
          <AdLinkModal brand={linkBrand} onClose={() => setLinkBrand(null)} />
        </section>

        {isManager &&
          mergeCands.map(({ match: cand }) => (
            <div key={cand.id} role="note" data-testid="merge-banner" className="flex flex-wrap items-center gap-2 rounded-md bg-yellow-50 px-3 py-2 text-sm dark:bg-yellow-400/10">
              <span className="min-w-0 flex-1">
                Có thể trùng trận «{cand.title}» (đã biến mất khỏi Sheet) — có {assignments.filter((a) => a.matchId === cand.id && isActiveAssignment(a)).length} phân công,{' '}
                {contentLinks.filter((l) => l.ownerType === 'match' && l.ownerId === cand.id && l.url.trim()).length} link.
              </span>
              <Button size="sm" variant="outline" onClick={() => doMerge(cand.id, cand.title)}>
                Gộp vào trận này
              </Button>
            </div>
          ))}

        {isManager && (
          <section className="space-y-2">
            <Select
              label="HOT"
              value={overrideValue}
              onChange={(e) => setOverride(e.target.value)}
              options={[
                { value: 'auto', label: 'Tự động theo Sheet' },
                { value: 'big', label: 'Bật HOT' },
                { value: 'normal', label: 'Tắt HOT' },
              ]}
            />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!match.publishedAt} onChange={(e) => setPublished(e.target.checked)} />
              Đã public
              {match.publishedAt && <span className="text-xs text-fg-muted">({formatVN(match.publishedAt, 'HH:mm dd/MM')}{match.publishedBy ? ` · ${staffName(match.publishedBy)}` : ''})</span>}
            </label>
          </section>
        )}

        {(sheetEntries.length > 0 || match.sheetRow) && (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Thông tin từ Sheet</h3>
            {match.sheetRow && <Row k="Dòng Sheet">{match.sheetRow}</Row>}
            {sheetEntries.map(([k, v]) => (
              <Row key={k} k={k}>{v}</Row>
            ))}
            {match.sheetMeta?.dateInferred && <div className="text-xs text-fg-muted">Ngày được suy luận từ dòng trước.</div>}
          </section>
        )}

        <LinksPanel ownerType="match" ownerId={match.id} slots={MATCH_LINK_SLOT_LIST.map((s) => ({ ...s, expected: expectedPlatform(s.slot) }))} title="Link highlight" />

        {compLinks.length > 0 && (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Bộ nhận diện & tài nguyên</h3>
            <div className="flex flex-wrap gap-2">
              {compLinks.map((l) => (
                <a
                  key={l.id}
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-bg-muted"
                  title={l.note}
                >
                  <ExternalLink size={12} /> {l.title} <span className="text-fg-muted">({LINK_KIND_LABEL[l.kind]})</span>
                </a>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3 className="mb-2 text-sm font-semibold">
            Phân công ({active.length}/{match.requiredStaff})
          </h3>
          {mine.length === 0 && <div className="text-xs text-fg-muted">Chưa phân công.</div>}
          <div className="space-y-1.5">
            {mine.map((a) => {
              const issues = a.conflictDetails ?? [];
              const lv = maxLevel(issues.map((i) => i.level));
              return (
                <div key={a.id} className={`flex items-center gap-2 rounded-md border border-border px-2 py-1.5 ${isActiveAssignment(a) ? '' : 'opacity-50'}`}>
                  <StaffAvatar staffId={a.staffId} showName />
                  <Badge variant="outline">{roles.find((r) => r.id === a.roleId)?.name ?? '—'}</Badge>
                  <StatusBadge kind="assignment" status={a.status} />
                  {isActiveAssignment(a) && issues.length > 0 && <ConflictBadge level={lv} issues={issues} compact={lv === 'warn'} />}
                  {a.overrideReason && <span className="truncate text-[11px] text-fg-muted" title={a.overrideReason}>Ghi đè: {a.overrideReason}</span>}
                  {can('assign') && isActiveAssignment(a) && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="ml-auto"
                      title="Gỡ phân công"
                      onClick={async () => {
                        if (await confirm({ title: 'Gỡ phân công?', message: `Gỡ ${staffName(a.staffId)} khỏi trận này.`, danger: true, confirmText: 'Gỡ' })) {
                          unassign(a);
                          toast.success('Đã gỡ phân công');
                        }
                      }}
                    >
                      <UserMinus size={14} />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          {can('assign') && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <Select
                value={addStaff}
                onChange={(e) => setAddStaff(e.target.value)}
                placeholder="— Chọn người —"
                options={staff
                  .filter((s) => s.status === 'active' && s.systemRole !== 'viewer' && !active.some((a) => a.staffId === s.id))
                  .map((s) => ({ value: s.id, label: s.displayName }))}
                className="w-40"
              />
              <Select
                value={addRole}
                onChange={(e) => setAddRole(e.target.value)}
                placeholder="Vai trò mặc định"
                options={roles.filter((r) => r.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => ({ value: r.id, label: r.name }))}
                className="w-40"
              />
              <Button size="sm" icon={<Plus size={14} />} disabled={!addStaff} onClick={doAssign}>
                Phân công
              </Button>
            </div>
          )}
        </section>

        {TASKS_ENABLED && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Đầu việc ({myTasks.length})</h3>
            {can('editMatch') && (
              <Button size="xs" variant="outline" onClick={genMissingTasks}>
                Sinh theo mẫu
              </Button>
            )}
          </div>
          {myTasks.length === 0 && <div className="text-xs text-fg-muted">Chưa có đầu việc.</div>}
          <div className="space-y-1">
            {myTasks.map((t) => {
              const tt = taskTypes.find((x) => x.id === t.taskTypeId);
              const overdue = t.deadlineAt && t.status !== 'done' && t.status !== 'skipped' && t.deadlineAt < new Date().toISOString();
              return (
                <div key={t.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tt?.color ?? '#9CA3AF' }} />
                  <span className="min-w-0 flex-1 truncate">{tt?.name ?? t.title}</span>
                  <span className={`text-xs ${overdue ? 'font-semibold text-danger' : 'text-fg-muted'}`}>{formatVN(t.deadlineAt, 'HH:mm dd/MM')}</span>
                  {t.assigneeId && <StaffAvatar staffId={t.assigneeId} size="xs" />}
                  <StatusBadge kind="task" status={t.status} />
                </div>
              );
            })}
          </div>
        </section>
        )}

        <section>
          <h3 className="mb-2 text-sm font-semibold">Lịch sử hoạt động</h3>
          {history.length === 0 && <div className="text-xs text-fg-muted">Chưa có.</div>}
          <ol className="space-y-1.5 border-l border-border pl-3">
            {history.map((l) => (
              <li key={l.id} className="text-xs">
                <span className="text-fg-muted">{formatVN(l.createdAt, 'HH:mm dd/MM')}</span> · <b>{staffName(l.actorId)}</b> {ACTION_LABEL[l.action] ?? l.action}{' '}
                {l.entity === 'matches' ? 'trận' : l.entity === 'assignments' ? 'phân công' : l.entity === 'tasks' ? 'đầu việc' : l.entity}
                {l.entity === 'assignments' && describeAssignment(l.after ?? l.before, staffName)}
                {l.note && <span className="text-fg-muted"> — {l.note}</span>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Drawer>
  );
}

function describeAssignment(row: unknown, staffName: (id?: ID | null) => string) {
  const r = row as { staffId?: ID; status?: keyof typeof ASSIGNMENT_STATUS_LABEL } | undefined;
  if (!r?.staffId) return null;
  return (
    <span>
      {' '}
      ({staffName(r.staffId)}
      {r.status ? ` · ${ASSIGNMENT_STATUS_LABEL[r.status]}` : ''})
    </span>
  );
}
