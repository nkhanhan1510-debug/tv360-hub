import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Repeat } from 'lucide-react';
import { useAuth } from '@/auth';
import { ConflictBadge } from '@/components/shared';
import { Button, Checkbox, Input, Modal, Select, Tabs, Textarea, useConfirm, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import { addDaysStr, formatVN, fromLocalInput, localDateStr, localTimeStr, matchEnd, nightLabel } from '@/lib/time';
import type { ID, Match, MatchPriority, MatchStatus, NewEntity } from '@/types';
import { MATCH_PRIORITY_LABEL, MATCH_STATUS_LABEL } from '@/types';
import { TASKS_ENABLED } from '@/lib/features';
import { assignStaff, checkFor, generateTasksForNewMatch, templatesFor, updateMatch } from '../lib/ops';
import { findDuplicates, norm, sheetStageName } from '../lib/pure';
import { ChipMulti, ParticipantInput } from './pickers';

export interface MatchFormModalProps {
  open: boolean;
  onClose: () => void;
  /** edit this match */
  match?: Match | null;
  /** prefill from this match (clone) — creates a new match */
  cloneFrom?: Match | null;
  /** defaults for new match */
  defaults?: { date?: string; time?: string; competitionId?: ID };
  onSaved?: (m: Match) => void;
}

interface FormState {
  competitionId: ID;
  seasonId: ID;
  stageId: ID;
  homeName: string;
  homeId: ID | null;
  awayName: string;
  awayId: ID | null;
  title: string;
  titleTouched: boolean;
  date: string;
  time: string;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  channelIds: ID[];
  platformIds: ID[];
  requiredStaff: number;
  priority: MatchPriority;
  status: MatchStatus;
  note: string;
}

const emptyForm = (): FormState => ({
  competitionId: '',
  seasonId: '',
  stageId: '',
  homeName: '',
  homeId: null,
  awayName: '',
  awayId: null,
  title: '',
  titleTouched: false,
  date: localDateStr(new Date()),
  time: '20:00',
  durationMin: 120,
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  channelIds: [],
  platformIds: [],
  requiredStaff: 1,
  priority: 'normal',
  status: 'scheduled',
  note: '',
});

function fromMatch(m: Match): FormState {
  const p = (id?: ID | null) => (id ? db.get('participants', id)?.name ?? '' : '');
  const auto = m.homeParticipantId && m.awayParticipantId ? `${p(m.homeParticipantId)} vs ${p(m.awayParticipantId)}` : '';
  return {
    competitionId: m.competitionId,
    seasonId: m.seasonId ?? '',
    stageId: m.stageId ?? '',
    homeName: p(m.homeParticipantId),
    homeId: m.homeParticipantId ?? null,
    awayName: p(m.awayParticipantId),
    awayId: m.awayParticipantId ?? null,
    title: m.title,
    titleTouched: !!auto && auto !== m.title,
    date: localDateStr(m.startAt),
    time: localTimeStr(m.startAt),
    durationMin: m.durationMin,
    bufferBeforeMin: m.bufferBeforeMin ?? 0,
    bufferAfterMin: m.bufferAfterMin ?? 0,
    channelIds: [...m.channelIds],
    platformIds: [...m.platformIds],
    requiredStaff: m.requiredStaff || 1,
    priority: m.priority,
    status: m.status,
    note: m.note ?? '',
  };
}

export function MatchFormModal({ open, onClose, match, cloneFrom, defaults, onSaved }: MatchFormModalProps) {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const competitions = useCollection('competitions');
  const sports = useCollection('sports');
  const seasons = useCollection('seasons');
  const stages = useCollection('stages');
  const participants = useCollection('participants');
  const channels = useCollection('broadcastChannels');
  const platforms = useCollection('socialPlatforms');
  const taskTypes = useCollection('taskTypes');
  const staff = useCollection('staff');
  const allMatches = useCollection('matches');
  useCollection('assignments'); // re-render conflict preview when assignments change

  const isEdit = !!match;
  const sheetLocked = match?.source === 'sheet';
  const [mode, setMode] = useState<'quick' | 'full'>('quick');
  const [f, setF] = useState<FormState>(emptyForm);
  const [taskTypeIds, setTaskTypeIds] = useState<ID[]>([]);
  const [staffIds, setStaffIds] = useState<ID[]>([]);
  const [repeatCount, setRepeatCount] = useState(1);
  const [repeatDays, setRepeatDays] = useState(7);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const applyCompetition = (cid: ID, base: FormState): FormState => {
    const c = competitions.find((x) => x.id === cid);
    if (!c) return { ...base, competitionId: cid };
    const sport = sports.find((s) => s.id === c.sportId);
    const own = seasons.filter((s) => s.competitionId === cid);
    const season = own.find((s) => s.isCurrent) ?? [...own].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    return {
      ...base,
      competitionId: cid,
      seasonId: season?.id ?? '',
      stageId: '',
      durationMin: c.defaultDurationMin || sport?.defaultDurationMin || 120,
      channelIds: [...c.defaultChannelIds],
      platformIds: [...c.defaultPlatformIds],
    };
  };

  // init on open
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setRepeatCount(1);
    setRepeatDays(7);
    setStaffIds([]);
    if (match) {
      setF(fromMatch(match));
      setMode('full');
    } else if (cloneFrom) {
      setF({ ...fromMatch(cloneFrom), status: 'scheduled' });
      setMode('full');
    } else {
      let s = emptyForm();
      if (defaults?.date) s.date = defaults.date;
      if (defaults?.time) s.time = defaults.time;
      const cid = defaults?.competitionId ?? competitions.filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id;
      if (cid) s = applyCompetition(cid, s);
      setF(s);
      setMode('quick');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, match?.id, cloneFrom?.id]);

  const comp = competitions.find((c) => c.id === f.competitionId);
  const sport = sports.find((s) => s.id === comp?.sportId);
  const eventKind = sport?.eventKind ?? 'head_to_head';
  const h2h = eventKind === 'head_to_head';
  const compSeasons = seasons.filter((s) => s.competitionId === f.competitionId).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const seasonStages = stages.filter((s) => s.seasonId === f.seasonId).sort((a, b) => a.sortOrder - b.sortOrder);
  const sportParticipants = participants.filter((p) => p.isActive !== false && (!comp || p.sportId === comp.sportId));
  const templateRows = useCollection('taskTemplates');
  const templates = useMemo(() => templatesFor(f.competitionId, f.stageId || null), [f.competitionId, f.stageId, templateRows]); // eslint-disable-line react-hooks/exhaustive-deps

  // default-selected templates whenever competition/stage changes (create only)
  useEffect(() => {
    if (!open || isEdit) return;
    setTaskTypeIds(templates.filter((t) => t.isDefaultSelected).map((t) => t.taskTypeId));
  }, [open, isEdit, templates]);

  // auto title
  const autoTitle = h2h && f.homeName.trim() && f.awayName.trim() ? `${f.homeName.trim()} vs ${f.awayName.trim()}` : '';
  const title = h2h && !f.titleTouched ? autoTitle || f.title : f.title;

  const startAt = f.date && /^\d{1,2}:\d{2}$/.test(f.time) ? fromLocalInput(f.date, f.time) : '';
  const draft: Match | null = startAt
    ? {
        ...(match ?? ({} as Match)),
        id: match?.id ?? '__draft__',
        competitionId: f.competitionId,
        title: title || '(chưa đặt tên)',
        startAt,
        durationMin: f.durationMin,
        bufferBeforeMin: f.bufferBeforeMin,
        bufferAfterMin: f.bufferAfterMin,
        priority: f.priority,
        status: f.status,
        requiredStaff: f.requiredStaff,
        channelIds: f.channelIds,
        platformIds: f.platformIds,
      }
    : null;

  const duplicates = useMemo(() => {
    if (!draft || !f.competitionId) return [];
    return findDuplicates(
      { competitionId: f.competitionId, startAt: draft.startAt, homeParticipantId: f.homeId, awayParticipantId: f.awayId, title },
      allMatches,
      match ? [match.id] : [],
    );
  }, [draft?.startAt, f.competitionId, f.homeId, f.awayId, title, allMatches, match]); // eslint-disable-line react-hooks/exhaustive-deps

  const staffChecks = useMemo(
    () => (draft ? staffIds.map((id) => ({ id, r: checkFor(draft, id) })) : []),
    [draft?.startAt, draft?.durationMin, draft?.bufferBeforeMin, draft?.bufferAfterMin, staffIds], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!f.competitionId) e.competitionId = 'Chọn giải đấu';
    if (!f.date) e.date = 'Chọn ngày';
    if (!/^\d{1,2}:\d{2}$/.test(f.time)) e.time = 'Giờ không hợp lệ';
    if (h2h) {
      if (!f.homeName.trim()) e.home = 'Nhập đội nhà';
      if (!f.awayName.trim()) e.away = 'Nhập đội khách';
      if (f.homeName.trim() && norm(f.homeName) === norm(f.awayName)) e.away = 'Hai đội trùng nhau';
    }
    if (!title.trim()) e.title = 'Nhập tiêu đề';
    if (!(f.durationMin > 0)) e.durationMin = 'Thời lượng phải > 0';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const ensureParticipant = (name: string, id: ID | null): ID | null => {
    if (id) return id;
    const n = name.trim();
    if (!n || !comp) return null;
    const existing = participants.find((p) => p.sportId === comp.sportId && norm(p.name) === norm(n));
    if (existing) return existing.id;
    return db.insert('participants', { sportId: comp.sportId, name: n, shortName: '', logoUrl: '', country: '', isActive: true }).id;
  };

  const save = async () => {
    if (!can('editMatch')) return toast.error('Bạn không có quyền sửa lịch thi đấu');
    if (!validate() || !draft) return;
    if (duplicates.length) {
      const ok = await confirm({
        title: 'Có thể trùng trận',
        message: `Đã có ${duplicates.length} trận cùng giải, cùng đội, cùng ngày: ${duplicates.map((d) => `${d.title} (${formatVN(d.startAt)})`).join('; ')}. Vẫn lưu?`,
        confirmText: 'Vẫn lưu',
      });
      if (!ok) return;
    }
    const blocked = staffChecks.filter((c) => c.r && (c.r.level === 'error' || c.r.level === 'blocked'));
    let overrideReason: string | undefined;
    if (blocked.length) {
      if (!can('override')) return toast.error('Có xung đột lịch, bạn không có quyền ghi đè');
      const r = await confirm({
        title: 'Phân công có xung đột',
        message: (
          <div className="whitespace-pre-line">
            {blocked.map((b) => `${db.get('staff', b.id)?.displayName}: ${b.r!.issues.filter((i) => i.level !== 'warn').map((i) => i.message).join('; ')}`).join('\n')}
          </div>
        ),
        danger: true,
        confirmText: 'Ghi đè & lưu',
        input: { label: 'Lý do ghi đè', required: true },
      });
      if (!r || typeof r !== 'string') return;
      overrideReason = r;
    }

    const homeId = h2h ? ensureParticipant(f.homeName, f.homeId) : null;
    const awayId = h2h ? ensureParticipant(f.awayName, f.awayId) : null;
    const payload = {
      competitionId: f.competitionId,
      seasonId: f.seasonId || null,
      stageId: f.stageId || null,
      homeParticipantId: homeId,
      awayParticipantId: awayId,
      title: title.trim(),
      durationMin: Number(f.durationMin),
      bufferBeforeMin: Number(f.bufferBeforeMin) || 0,
      bufferAfterMin: Number(f.bufferAfterMin) || 0,
      channelIds: f.channelIds,
      platformIds: f.platformIds,
      requiredStaff: Math.max(1, Number(f.requiredStaff) || 1),
      priority: f.priority,
      status: f.status,
      note: f.note,
    };

    if (isEdit && match) {
      const { match: saved, conflicts } = updateMatch(match.id, { ...payload, startAt: draft.startAt });
      if (conflicts) toast.warning('Đã lưu — có xung đột lịch', `${conflicts} phân công bị xung đột sau khi đổi giờ, đã thông báo người phụ trách`);
      else toast.success('Đã lưu trận');
      if (saved) onSaved?.(saved);
      onClose();
      return;
    }

    const count = Math.max(1, Math.min(52, repeatCount));
    const created: Match[] = [];
    let taskCount = 0;
    let warnAssign = 0;
    for (let i = 0; i < count; i++) {
      const date = addDaysStr(f.date, i * repeatDays);
      const row: NewEntity<'matches'> = {
        ...payload,
        startAt: fromLocalInput(date, f.time),
        source: 'manual',
        importBatchId: null,
        createdBy: db.actorId(),
      };
      const m = db.insert('matches', row);
      created.push(m);
      const assigneeIds: ID[] = [];
      for (const sid of staffIds) {
        const out = assignStaff(m, sid, { overrideReason, canOverride: can('override') });
        if (out.ok) {
          assigneeIds.push(sid);
          if (out.result?.level === 'warn') warnAssign++;
        } else toast.error(`Không phân công được ${db.get('staff', sid)?.displayName}`, out.message);
      }
      taskCount += generateTasksForNewMatch(m, taskTypeIds, assigneeIds[0] ?? null).length;
    }
    toast.success(
      count > 1 ? `Đã tạo ${count} trận` : 'Đã tạo trận',
      [taskCount ? `${taskCount} đầu việc` : '', staffIds.length ? `${staffIds.length} người phụ trách` : '', warnAssign ? `${warnAssign} cảnh báo` : '']
        .filter(Boolean)
        .join(' · '),
    );
    onSaved?.(created[0]);
    onClose();
  };

  const night = startAt ? nightLabel(startAt) : null;
  const activeComps = competitions.filter((c) => c.isActive || c.id === f.competitionId).sort((a, b) => a.sortOrder - b.sortOrder);
  const staffOptions = staff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer');

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isEdit ? 'Sửa trận / sự kiện' : cloneFrom ? 'Nhân bản trận' : 'Thêm trận / sự kiện'}
      description={isEdit ? `Nguồn: ${match!.source === 'import' ? `Import${match!.sourceFileName ? ` (${match!.sourceFileName})` : ''}` : match!.source === 'seed' ? 'Dữ liệu mẫu' : 'Thủ công'}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save} disabled={!can('editMatch')}>
            {isEdit ? 'Lưu thay đổi' : repeatCount > 1 ? `Tạo ${repeatCount} trận` : 'Tạo trận'}
          </Button>
        </>
      }
    >
      {!isEdit && (
        <Tabs
          variant="pills"
          className="mb-4"
          value={mode}
          onChange={setMode}
          items={[
            { value: 'quick', label: 'Tạo nhanh' },
            { value: 'full', label: 'Đầy đủ' },
          ]}
        />
      )}
      {sheetLocked && (
        <div role="note" className="mb-3 rounded-md bg-bg-muted px-3 py-1.5 text-xs text-fg-muted">
          Trận đồng bộ từ Google Sheet: giải, tên trận, ngày và giờ chỉ sửa được trong Sheet.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label="Giải đấu"
          required
          value={f.competitionId}
          error={errors.competitionId}
          placeholder="— Chọn giải —"
          disabled={sheetLocked}
          options={activeComps.map((c) => ({ value: c.id, label: `${c.shortName} – ${c.name}` }))}
          onChange={(e) => setF((s) => applyCompetition(e.target.value, s))}
        />
        <Select
          label="Vòng/Bảng"
          value={f.stageId}
          placeholder={match && sheetStageName(match) ? `Theo Sheet: ${sheetStageName(match)}` : '— Không —'}
          options={seasonStages.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(e) => set('stageId', e.target.value)}
        />
        {mode === 'full' && (
          <Select
            label="Mùa giải"
            value={f.seasonId}
            placeholder="— Không —"
            options={compSeasons.map((s) => ({ value: s.id, label: s.name + (s.isCurrent ? ' (hiện tại)' : '') }))}
            onChange={(e) => setF((s) => ({ ...s, seasonId: e.target.value, stageId: '' }))}
          />
        )}
        {h2h ? (
          <>
            <ParticipantInput
              label="Đội nhà *"
              value={f.homeName}
              participants={sportParticipants}
              error={errors.home}
              placeholder="VD: Hà Lan"
              onChange={(name, id) => setF((s) => ({ ...s, homeName: name, homeId: id }))}
            />
            <ParticipantInput
              label="Đội khách *"
              value={f.awayName}
              participants={sportParticipants}
              error={errors.away}
              placeholder="VD: Đức"
              onChange={(name, id) => setF((s) => ({ ...s, awayName: name, awayId: id }))}
            />
          </>
        ) : null}
        <Input
          wrapperClassName="sm:col-span-2"
          label={h2h ? 'Tiêu đề (tự sinh, có thể sửa)' : 'Tên sự kiện'}
          required={!h2h}
          value={title}
          disabled={sheetLocked}
          error={errors.title}
          placeholder={h2h ? 'Hà Lan vs Đức' : 'VD: F1 – Monaco GP – Đua chính'}
          onChange={(e) => setF((s) => ({ ...s, title: e.target.value, titleTouched: true }))}
        />
        <Input label="Ngày" type="date" required disabled={sheetLocked} value={f.date} error={errors.date} onChange={(e) => set('date', e.target.value)} />
        <Input
          label="Giờ bắt đầu (GMT+7)"
          type="time"
          required
          disabled={sheetLocked}
          value={f.time}
          error={errors.time}
          hint={night ?? (draft ? `Kết thúc dự kiến ${formatVN(matchEnd(draft), 'HH:mm dd/MM')}` : undefined)}
          onChange={(e) => set('time', e.target.value)}
        />
        {night && (
          <div className="rounded-md bg-warning-soft px-3 py-2 text-xs sm:col-span-2">
            Trận đêm: <b>{night}</b> — {formatVN(startAt, "HH:mm 'ngày' dd/MM/yyyy")}. Kết thúc dự kiến {draft && formatVN(matchEnd(draft), 'HH:mm dd/MM')}.
          </div>
        )}
        <Input
          label="Thời lượng trực (phút)"
          type="number"
          min={1}
          value={f.durationMin}
          error={errors.durationMin}
          onChange={(e) => set('durationMin', Number(e.target.value))}
        />
        {mode === 'full' && (
          <>
            <Select
              label="Trạng thái"
              value={f.status}
              options={Object.entries(MATCH_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
              onChange={(e) => set('status', e.target.value as MatchStatus)}
            />
            <Input label="Trực trước trận (phút)" type="number" min={0} value={f.bufferBeforeMin} onChange={(e) => set('bufferBeforeMin', Number(e.target.value))} />
            <Input label="Trực sau trận (phút)" type="number" min={0} value={f.bufferAfterMin} onChange={(e) => set('bufferAfterMin', Number(e.target.value))} />
            <Select
              label="Ưu tiên"
              value={f.priority}
              options={Object.entries(MATCH_PRIORITY_LABEL).map(([value, label]) => ({ value, label }))}
              onChange={(e) => set('priority', e.target.value as MatchPriority)}
            />
            <Input label="Số nhân sự cần" type="number" min={1} value={f.requiredStaff} onChange={(e) => set('requiredStaff', Number(e.target.value))} />
          </>
        )}
        <div className="sm:col-span-2">
          <ChipMulti
            label="Kênh phát sóng"
            options={channels.filter((c) => c.isActive || f.channelIds.includes(c.id)).sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.id, label: c.name }))}
            value={f.channelIds}
            onChange={(v) => set('channelIds', v)}
          />
        </div>
        {mode === 'full' && (
          <>
            <div className="sm:col-span-2">
              <ChipMulti
                label="Nền tảng Social cần đăng"
                options={platforms.filter((p) => p.isActive || f.platformIds.includes(p.id)).sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ value: p.id, label: p.name }))}
                value={f.platformIds}
                onChange={(v) => set('platformIds', v)}
              />
            </div>
            <Textarea wrapperClassName="sm:col-span-2" label="Ghi chú" value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} />
          </>
        )}
      </div>

      {duplicates.length > 0 && (
        <div className="mt-3 flex gap-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-xs">
          <AlertTriangle size={16} className="shrink-0 text-warning" />
          <div>
            <b>Có thể trùng trận:</b>{' '}
            {duplicates.map((d) => `${d.title} (${formatVN(d.startAt)})`).join('; ')}
          </div>
        </div>
      )}

      {!isEdit && (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          {can('assign') && (
            <div>
              <ChipMulti
                label="Phân công ngay (tùy chọn)"
                options={staffOptions.map((s) => ({ value: s.id, label: s.displayName, color: s.color }))}
                value={staffIds}
                onChange={setStaffIds}
              />
              {staffChecks.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {staffChecks.map(({ id, r }) =>
                    r ? (
                      <span key={id} className="inline-flex items-center gap-1 text-xs">
                        {db.get('staff', id)?.displayName}: <ConflictBadge level={r.level} issues={r.issues} />
                      </span>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          )}
          {TASKS_ENABLED && (
          <div>
            <div className="mb-1 text-xs font-medium">Tự sinh đầu việc theo mẫu của giải</div>
            {templates.length === 0 ? (
              <div className="text-xs text-fg-muted">Giải này chưa có mẫu đầu việc.</div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {templates.map((t) => {
                  const tt = taskTypes.find((x) => x.id === t.taskTypeId);
                  if (!tt) return null;
                  const off = tt.deadlineOffsetMin;
                  const when = `${Math.abs(off)}' ${off < 0 ? 'trước' : 'sau'} ${tt.deadlineAnchor === 'start' ? 'giờ bắt đầu' : 'giờ kết thúc'}`;
                  return (
                    <Checkbox
                      key={t.id}
                      label={tt.name}
                      description={`Hạn: ${when}`}
                      checked={taskTypeIds.includes(tt.id)}
                      onChange={(e) => setTaskTypeIds((s) => (e.target.checked ? [...s, tt.id] : s.filter((x) => x !== tt.id)))}
                    />
                  );
                })}
              </div>
            )}
          </div>
          )}
          {mode === 'full' && (
            <div className="flex flex-wrap items-end gap-3">
              <Repeat size={16} className="mb-2 text-fg-muted" />
              <Input
                label="Tạo lặp (số trận)"
                type="number"
                min={1}
                max={52}
                value={repeatCount}
                onChange={(e) => setRepeatCount(Math.max(1, Number(e.target.value) || 1))}
                wrapperClassName="w-36"
              />
              <Input
                label="Cách nhau (ngày)"
                type="number"
                min={1}
                value={repeatDays}
                onChange={(e) => setRepeatDays(Math.max(1, Number(e.target.value) || 1))}
                wrapperClassName="w-36"
              />
              {repeatCount > 1 && (
                <span className="mb-2 text-xs text-fg-muted">
                  <Copy size={12} className="mr-1 inline" />
                  {repeatCount} trận: {formatVN(fromLocalInput(f.date, '12:00'), 'dd/MM')} → {formatVN(fromLocalInput(addDaysStr(f.date, (repeatCount - 1) * repeatDays), '12:00'), 'dd/MM/yyyy')}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
