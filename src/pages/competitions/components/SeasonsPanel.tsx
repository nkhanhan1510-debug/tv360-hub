import { useMemo, useState } from 'react';
import { TASKS_ENABLED } from '@/lib/features';
import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { db, useCollection } from '@/data';
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, Input, Modal, Select, useConfirm, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatVN } from '@/lib/time';
import { STAGE_KIND_LABEL, type Competition, type Season, type Stage, type StageKind } from '@/types';
import { cloneSeason, setCurrentSeason } from '../lib/helpers';

const STAGE_OPTIONS = (Object.keys(STAGE_KIND_LABEL) as StageKind[]).map((k) => ({ value: k, label: STAGE_KIND_LABEL[k] }));
const fmtDate = (d: string) => (d ? formatVN(`${d}T12:00:00+07:00`, 'dd/MM/yyyy') : '—');

export function SeasonsPanel({ competition, canEdit }: { competition: Competition; canEdit: boolean }) {
  const allSeasons = useCollection('seasons');
  const allStages = useCollection('stages');
  const matches = useCollection('matches');
  const toast = useToast();
  const confirm = useConfirm();

  const seasons = useMemo(
    () => allSeasons.filter((s) => s.competitionId === competition.id).sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || b.startDate.localeCompare(a.startDate)),
    [allSeasons, competition.id],
  );
  const [selId, setSelId] = useState<string | null>(null);
  const sel = seasons.find((s) => s.id === selId) ?? seasons[0];
  const stages = useMemo(() => (sel ? allStages.filter((s) => s.seasonId === sel.id).sort((a, b) => a.sortOrder - b.sortOrder) : []), [allStages, sel]);

  const [seasonModal, setSeasonModal] = useState<Season | 'new' | null>(null);
  const [cloneFrom, setCloneFrom] = useState<Season | null>(null);
  const [stageModal, setStageModal] = useState<Stage | 'new' | null>(null);

  const removeSeason = async (s: Season) => {
    const n = matches.filter((m) => m.seasonId === s.id).length;
    if (n) return toast.error('Không thể xóa mùa giải', `Đang có ${n} trận thuộc mùa ${s.name}.`);
    if (s.isCurrent) return toast.error('Không thể xóa mùa giải hiện tại', 'Hãy đặt mùa khác làm hiện tại trước.');
    if (!(await confirm({ title: `Xóa mùa ${s.name}?`, message: 'Các bảng/vòng đấu và mẫu đầu việc theo bảng của mùa này cũng sẽ bị xóa.', danger: true, confirmText: 'Xóa' }))) return;
    const stageIds = allStages.filter((x) => x.seasonId === s.id).map((x) => x.id);
    const tplIds = db.list('taskTemplates').filter((t) => t.stageId && stageIds.includes(t.stageId)).map((t) => t.id);
    if (tplIds.length) db.removeMany('taskTemplates', tplIds, { log: false });
    if (stageIds.length) db.removeMany('stages', stageIds, { log: false });
    db.list('competitionLinks')
      .filter((l) => l.seasonId === s.id)
      .forEach((l) => db.update('competitionLinks', l.id, { seasonId: null }, { log: false }));
    db.remove('seasons', s.id);
    setSelId(null);
    toast.success(`Đã xóa mùa ${s.name}`);
  };

  const moveStage = (st: Stage, delta: number) => {
    const ids = stages.map((s) => s.id);
    const i = ids.indexOf(st.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    ids.forEach((id, k) => {
      const s = stages.find((x) => x.id === id)!;
      if (s.sortOrder !== k) db.update('stages', id, { sortOrder: k }, { action: 'reorder' });
    });
  };

  const removeStage = async (st: Stage) => {
    const n = matches.filter((m) => m.stageId === st.id).length;
    if (n) return toast.error('Không thể xóa', `Đang có ${n} trận thuộc "${st.name}".`);
    if (!(await confirm({ title: `Xóa "${st.name}"?`, message: 'Mẫu đầu việc riêng của bảng/vòng này cũng sẽ bị xóa.', danger: true, confirmText: 'Xóa' }))) return;
    const tplIds = db.list('taskTemplates').filter((t) => t.stageId === st.id).map((t) => t.id);
    if (tplIds.length) db.removeMany('taskTemplates', tplIds, { log: false });
    db.remove('stages', st.id);
    toast.success(`Đã xóa "${st.name}"`);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Card>
        <CardHeader
          title="Mùa giải"
          actions={
            canEdit && (
              <Button size="sm" icon={<Plus size={14} />} onClick={() => setSeasonModal('new')}>
                Thêm mùa
              </Button>
            )
          }
        />
        <div className="flex flex-col divide-y divide-border">
          {seasons.length === 0 && <EmptyState className="m-4" title="Chưa có mùa giải" />}
          {seasons.map((s) => {
            const nStages = allStages.filter((x) => x.seasonId === s.id).length;
            const nMatches = matches.filter((m) => m.seasonId === s.id).length;
            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelId(s.id)}
                onKeyDown={(e) => e.key === 'Enter' && setSelId(s.id)}
                className={cn('cursor-pointer px-4 py-3 hover:bg-bg-muted', sel?.id === s.id && 'bg-primary-soft/60')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      Mùa {s.name}
                      {s.isCurrent && (
                        <Badge variant="primary">
                          <Star size={11} /> Hiện tại
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-fg-muted">
                      {fmtDate(s.startDate)} – {fmtDate(s.endDate)} · {nStages} bảng/vòng · {nMatches} trận
                    </div>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 gap-0.5" onClick={(e) => e.stopPropagation()}>
                      {!s.isCurrent && (
                        <Button
                          size="xs"
                          variant="ghost"
                          title="Đặt làm hiện tại"
                          aria-label="Đặt làm hiện tại"
                          onClick={() => {
                            setCurrentSeason(competition.id, s.id);
                            toast.success(`Mùa ${s.name} là mùa hiện tại`);
                          }}
                        >
                          <Star size={14} />
                        </Button>
                      )}
                      <Button size="xs" variant="ghost" title="Nhân bản mùa giải" aria-label="Nhân bản mùa giải" onClick={() => setCloneFrom(s)}>
                        <Copy size={14} />
                      </Button>
                      <Button size="xs" variant="ghost" title="Sửa" aria-label="Sửa" onClick={() => setSeasonModal(s)}>
                        <Pencil size={14} />
                      </Button>
                      <Button size="xs" variant="ghost" title="Xóa" aria-label="Xóa" onClick={() => void removeSeason(s)}>
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={sel ? `Bảng / Vòng / Chặng — mùa ${sel.name}` : 'Bảng / Vòng / Chặng'}
          actions={
            canEdit &&
            sel && (
              <>
                <Button size="sm" variant="outline" icon={<Copy size={14} />} onClick={() => setCloneFrom(sel)}>
                  Nhân bản mùa giải
                </Button>
                <Button size="sm" icon={<Plus size={14} />} onClick={() => setStageModal('new')}>
                  Thêm
                </Button>
              </>
            )
          }
        />
        <div className="p-4">
          {!sel ? (
            <EmptyState title="Hãy tạo mùa giải trước" />
          ) : stages.length === 0 ? (
            <EmptyState title="Chưa có bảng/vòng đấu" description="VD: Bảng A1, Vòng 1/8, Chặng Monaco GP…" />
          ) : (
            <ul className="flex flex-col gap-1.5">
              {stages.map((st, i) => {
                const n = matches.filter((m) => m.stageId === st.id).length;
                return (
                  <li key={st.id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                    <Badge variant="outline">{STAGE_KIND_LABEL[st.kind]}</Badge>
                    <span className="flex-1 font-medium">{st.name}</span>
                    <span className="text-xs text-fg-muted">{n} trận</span>
                    {canEdit && (
                      <div className="flex gap-0.5">
                        <Button size="xs" variant="ghost" aria-label="Lên" disabled={i === 0} onClick={() => moveStage(st, -1)}>
                          <ArrowUp size={13} />
                        </Button>
                        <Button size="xs" variant="ghost" aria-label="Xuống" disabled={i === stages.length - 1} onClick={() => moveStage(st, 1)}>
                          <ArrowDown size={13} />
                        </Button>
                        <Button size="xs" variant="ghost" aria-label="Sửa" onClick={() => setStageModal(st)}>
                          <Pencil size={13} />
                        </Button>
                        <Button size="xs" variant="ghost" aria-label="Xóa" onClick={() => void removeStage(st)}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {seasonModal && (
        <SeasonModal
          competition={competition}
          season={seasonModal === 'new' ? null : seasonModal}
          existing={seasons}
          onClose={() => setSeasonModal(null)}
          onSaved={(s, isNew) => {
            setSeasonModal(null);
            setSelId(s.id);
            toast.success(isNew ? `Đã thêm mùa ${s.name}` : `Đã cập nhật mùa ${s.name}`);
          }}
        />
      )}
      {cloneFrom && (
        <CloneModal
          source={cloneFrom}
          existing={seasons}
          onClose={() => setCloneFrom(null)}
          onDone={(s, msg) => {
            setCloneFrom(null);
            setSelId(s.id);
            toast.success(`Đã nhân bản sang mùa ${s.name}`, msg);
          }}
        />
      )}
      {stageModal && sel && (
        <StageModal
          season={sel}
          stage={stageModal === 'new' ? null : stageModal}
          existing={stages}
          onClose={() => setStageModal(null)}
          onSaved={(name, isNew) => {
            setStageModal(null);
            toast.success(isNew ? `Đã thêm "${name}"` : `Đã cập nhật "${name}"`);
          }}
        />
      )}
    </div>
  );
}

type SeasonFields = { name: string; startDate: string; endDate: string };
function validateSeason(f: SeasonFields, existing: Season[], selfId?: string): string {
  if (!f.name.trim()) return 'Vui lòng nhập tên mùa giải';
  if (existing.some((s) => s.id !== selfId && s.name.trim().toLowerCase() === f.name.trim().toLowerCase())) return 'Tên mùa giải đã tồn tại';
  if (!f.startDate || !f.endDate) return 'Vui lòng chọn ngày bắt đầu và kết thúc';
  if (f.endDate < f.startDate) return 'Ngày kết thúc phải sau ngày bắt đầu';
  return '';
}

function SeasonDatesFields({ f, set }: { f: SeasonFields; set: (f: SeasonFields) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Input label="Tên mùa giải" required value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} placeholder="2027/28" />
      <Input label="Bắt đầu" type="date" value={f.startDate} onChange={(e) => set({ ...f, startDate: e.target.value })} />
      <Input label="Kết thúc" type="date" value={f.endDate} onChange={(e) => set({ ...f, endDate: e.target.value })} />
    </div>
  );
}

function SeasonModal({
  competition,
  season,
  existing,
  onClose,
  onSaved,
}: {
  competition: Competition;
  season: Season | null;
  existing: Season[];
  onClose: () => void;
  onSaved: (s: Season, isNew: boolean) => void;
}) {
  const [f, setF] = useState<SeasonFields>({ name: season?.name ?? '', startDate: season?.startDate ?? '', endDate: season?.endDate ?? '' });
  const [current, setCurrent] = useState(season?.isCurrent ?? existing.length === 0);
  const [err, setErr] = useState('');
  const save = () => {
    const e = validateSeason(f, existing, season?.id);
    if (e) return setErr(e);
    const payload = { name: f.name.trim(), startDate: f.startDate, endDate: f.endDate };
    let s: Season;
    if (season) s = db.update('seasons', season.id, payload) ?? season;
    else s = db.insert('seasons', { ...payload, competitionId: competition.id, isCurrent: false });
    if (current && !s.isCurrent) setCurrentSeason(competition.id, s.id);
    onSaved(s, !season);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={season ? `Sửa mùa ${season.name}` : 'Thêm mùa giải'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>Lưu</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SeasonDatesFields f={f} set={(x) => (setF(x), setErr(''))} />
        {!season?.isCurrent && <Checkbox label="Đặt làm mùa giải hiện tại" checked={current} onChange={(e) => setCurrent(e.target.checked)} />}
        {err && <p className="text-xs text-danger">{err}</p>}
      </div>
    </Modal>
  );
}

function nextSeasonFields(s: Season): SeasonFields {
  const m = /^(\d{4})\/(\d{2})$/.exec(s.name.trim());
  const shiftYear = (d: string) => (d ? `${Number(d.slice(0, 4)) + 1}${d.slice(4)}` : '');
  const name = m ? `${Number(m[1]) + 1}/${String((Number(m[2]) + 1) % 100).padStart(2, '0')}` : /^\d{4}$/.test(s.name.trim()) ? String(Number(s.name) + 1) : `${s.name} (bản sao)`;
  return { name, startDate: shiftYear(s.startDate), endDate: shiftYear(s.endDate) };
}

function CloneModal({ source, existing, onClose, onDone }: { source: Season; existing: Season[]; onClose: () => void; onDone: (s: Season, msg: string) => void }) {
  const [f, setF] = useState<SeasonFields>(() => nextSeasonFields(source));
  const [opts, setOpts] = useState({ stages: true, templates: true, links: true, makeCurrent: false });
  const [err, setErr] = useState('');
  const run = () => {
    const e = validateSeason(f, existing);
    if (e) return setErr(e);
    const r = cloneSeason(source, { name: f.name.trim(), startDate: f.startDate, endDate: f.endDate }, { ...opts, templates: TASKS_ENABLED && opts.templates && opts.stages });
    onDone(r.season, `${r.stages} bảng/vòng · ${r.templates} mẫu đầu việc theo bảng · ${r.links} link`);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Nhân bản mùa giải ${source.name}`}
      description="Sao chép cấu hình sang mùa mới. Trận đấu và phân công không được sao chép."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button icon={<Copy size={14} />} onClick={run}>
            Nhân bản
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SeasonDatesFields f={f} set={(x) => (setF(x), setErr(''))} />
        <div className="flex flex-col gap-2 rounded-md border border-border p-3">
          <Checkbox label="Bảng / Vòng / Chặng" checked={opts.stages} onChange={(e) => setOpts({ ...opts, stages: e.target.checked })} />
          {TASKS_ENABLED && (
          <Checkbox
            label="Mẫu đầu việc theo bảng/vòng"
            description="Mẫu áp dụng chung cho cả giải luôn được giữ nguyên."
            disabled={!opts.stages}
            checked={opts.templates && opts.stages}
            onChange={(e) => setOpts({ ...opts, templates: e.target.checked })}
          />
          )}
          <Checkbox label="Link tài nguyên gắn với mùa này" checked={opts.links} onChange={(e) => setOpts({ ...opts, links: e.target.checked })} />
          <Checkbox label="Đặt mùa mới làm mùa hiện tại" checked={opts.makeCurrent} onChange={(e) => setOpts({ ...opts, makeCurrent: e.target.checked })} />
        </div>
        {err && <p className="text-xs text-danger">{err}</p>}
      </div>
    </Modal>
  );
}

function StageModal({
  season,
  stage,
  existing,
  onClose,
  onSaved,
}: {
  season: Season;
  stage: Stage | null;
  existing: Stage[];
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
}) {
  const [name, setName] = useState(stage?.name ?? '');
  const [kind, setKind] = useState<StageKind>(stage?.kind ?? 'group');
  const [err, setErr] = useState('');
  const save = () => {
    if (!name.trim()) return setErr('Vui lòng nhập tên');
    if (existing.some((s) => s.id !== stage?.id && s.name.trim().toLowerCase() === name.trim().toLowerCase())) return setErr('Tên đã tồn tại trong mùa này');
    if (stage) db.update('stages', stage.id, { name: name.trim(), kind });
    else db.insert('stages', { seasonId: season.id, name: name.trim(), kind, sortOrder: existing.reduce((m, s) => Math.max(m, s.sortOrder + 1), 0) });
    onSaved(name.trim(), !stage);
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={stage ? 'Sửa bảng/vòng' : `Thêm bảng/vòng — mùa ${season.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>Lưu</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Input label="Tên" required value={name} error={err} onChange={(e) => (setName(e.target.value), setErr(''))} placeholder="VD: Bảng A1, Vòng 1/8" autoFocus />
        <Select label="Loại" value={kind} options={STAGE_OPTIONS} onChange={(e) => setKind(e.target.value as StageKind)} />
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
