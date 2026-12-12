import { TASKS_ENABLED } from '@/lib/features';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, BellRing, Database, Download, Moon, Palette, Plug, RotateCcw, Save, Settings2, Sun, Upload } from 'lucide-react';
import { db, isSupabaseMode, useCollection, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { setTheme, useTheme } from '@/layout/theme';
import { Badge, Button, Card, CardBody, CardFooter, CardHeader, Checkbox, Input, PageHeader, Select, Switch, Tabs, useConfirm, useToast } from '@/components/ui';
import { DEFAULT_SETTINGS } from '@/data/store';
import { downloadText } from '@/lib/csv';
import { localDateStr } from '@/lib/time';
import type { AppSettings, NotificationType } from '@/types';
import {
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_LABEL,
  browserPermission,
  clearSentReminders,
  requestBrowserPermission,
  runReminderPass,
  showBrowserNotification,
  usePrefs,
} from '@/features/reminders';
import { SheetAliasesCard } from './SheetAliasesCard';
import { RetentionCard } from './RetentionCard';
import { DEFAULT_SHIFT_MINUTES, MAX_CORE_STAFF, MAX_SLOTS, normalizeSlots, validateNewsletterSettings, type NewsletterSettingsForm } from './lib/newsletterSettings';
import { buildBackup, parseBackup, restoreBackup, type ParsedBackup } from './lib/backup';

type Tab = 'general' | 'notifications' | 'appearance' | 'data' | 'integrations';
const TABS: Tab[] = ['general', 'notifications', 'appearance', 'data', 'integrations'];

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : 'general');
  const changeTab = (t: Tab) => {
    setTab(t);
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set('tab', t);
      return n;
    }, { replace: true });
  };

  return (
    <div className="max-w-4xl">
      <PageHeader title="Cài đặt" description="Cấu hình hệ thống, thông báo cá nhân, giao diện và dữ liệu">
        <Tabs<Tab>
          value={tab}
          onChange={changeTab}
          items={[
            { value: 'general', label: 'Chung', icon: <Settings2 size={15} /> },
            { value: 'notifications', label: 'Thông báo cá nhân', icon: <Bell size={15} /> },
            { value: 'appearance', label: 'Giao diện', icon: <Palette size={15} /> },
            { value: 'data', label: 'Dữ liệu', icon: <Database size={15} /> },
            { value: 'integrations', label: 'Tích hợp', icon: <Plug size={15} /> },
          ]}
        />
      </PageHeader>
      {tab === 'general' && <GeneralTab />}
      {tab === 'notifications' && <NotificationsTab />}
      {tab === 'appearance' && <AppearanceTab />}
      {tab === 'data' && <DataTab />}
      {tab === 'integrations' && <IntegrationsTab />}
    </div>
  );
}

// ---------------------------------------------------------------- Chung
type GeneralForm = Pick<
  AppSettings,
  'maxParallelMatches' | 'busyDeadlineWeekday' | 'busyDeadlineHour' | 'reminderHour' | 'reminderBeforeMin' | 'minRestHours' | 'highWorkloadPct' | 'requireSwapApproval'
>;

const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));

const pick = (s: AppSettings): GeneralForm => ({
  maxParallelMatches: s.maxParallelMatches,
  busyDeadlineWeekday: s.busyDeadlineWeekday,
  busyDeadlineHour: s.busyDeadlineHour,
  reminderHour: s.reminderHour,
  reminderBeforeMin: s.reminderBeforeMin,
  minRestHours: s.minRestHours,
  highWorkloadPct: s.highWorkloadPct,
  requireSwapApproval: s.requireSwapApproval,
});

function validate(f: GeneralForm): Partial<Record<keyof GeneralForm, string>> {
  const e: Partial<Record<keyof GeneralForm, string>> = {};
  if (!Number.isInteger(f.maxParallelMatches) || f.maxParallelMatches < 1 || f.maxParallelMatches > 10) e.maxParallelMatches = 'Từ 1 đến 10';
  if (!Number.isFinite(f.reminderBeforeMin) || f.reminderBeforeMin < 0 || f.reminderBeforeMin > 1440) e.reminderBeforeMin = 'Từ 0 đến 1440 phút';
  if (!Number.isFinite(f.minRestHours) || f.minRestHours < 0 || f.minRestHours > 48) e.minRestHours = 'Từ 0 đến 48 giờ';
  if (!Number.isFinite(f.highWorkloadPct) || f.highWorkloadPct < 0 || f.highWorkloadPct > 500) e.highWorkloadPct = 'Từ 0 đến 500%';
  return e;
}

function GeneralTab() {
  const { isManager } = useAuth();
  const toast = useToast();
  const settings = useSettings();
  const [form, setForm] = useState<GeneralForm>(() => pick(settings));
  const saved = useMemo(() => pick(settings), [settings]);
  const nlSaved = useMemo<NewsletterSettingsForm>(() => {
    const n = settings.newsletter ?? DEFAULT_SETTINGS.newsletter;
    return { defaultSlots: [...(n?.defaultSlots ?? [])], durationMin: n?.durationMin ?? 60, shiftMinutes: n?.shiftMinutes ?? DEFAULT_SHIFT_MINUTES, coreStaffIds: [...(n?.coreStaffIds ?? [])] };
  }, [settings.newsletter]);
  const [nl, setNl] = useState<NewsletterSettingsForm>(nlSaved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved) || JSON.stringify(nl) !== JSON.stringify(nlSaved);
  const errors = validate(form);
  const nlErrors = validateNewsletterSettings(nl);
  const hasErr = Object.keys(errors).length > 0 || Object.keys(nlErrors).length > 0;

  // sync when settings change remotely and the form is untouched
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (JSON.stringify(form) === JSON.stringify(lastSaved.current)) setForm(saved);
    lastSaved.current = saved;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const set = <K extends keyof GeneralForm>(k: K, v: GeneralForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const num = (k: keyof GeneralForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set(k, (e.target.value === '' ? NaN : Number(e.target.value)) as never);
  const ro = !isManager;

  const save = () => {
    if (hasErr) return toast.error('Vui lòng sửa các trường không hợp lệ');
    db.updateSettings({ ...form, newsletter: { defaultSlots: normalizeSlots(nl.defaultSlots), durationMin: nl.durationMin, shiftMinutes: nl.shiftMinutes, coreStaffIds: nl.coreStaffIds } });
    toast.success('Đã lưu cài đặt');
  };

  return (
    <Card>
      <CardHeader
        title="Cài đặt chung"
        description="Áp dụng cho toàn bộ hệ thống: kiểm tra xung đột, hạn chốt đăng ký bận, nhắc lịch."
        actions={ro ? <Badge variant="warning">Chỉ Admin/Manager được sửa</Badge> : undefined}
      />
      <CardBody className="space-y-6">
        <section>
          <h4 className="mb-2 text-sm font-semibold">Phân công & xung đột</h4>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label="Số trận song song tối đa"
              type="number"
              min={1}
              max={10}
              value={Number.isNaN(form.maxParallelMatches) ? '' : form.maxParallelMatches}
              onChange={num('maxParallelMatches')}
              disabled={ro}
              error={errors.maxParallelMatches}
              hint="1 người trực nhiều trận cùng khung giờ"
            />
            <Input
              label="Nghỉ tối thiểu giữa 2 ca (giờ)"
              type="number"
              min={0}
              step={0.5}
              value={Number.isNaN(form.minRestHours) ? '' : form.minRestHours}
              onChange={num('minRestHours')}
              disabled={ro}
              error={errors.minRestHours}
              hint="0 = tắt kiểm tra"
            />
            <Input
              label="Ngưỡng tải cao (% trên TB team)"
              type="number"
              min={0}
              value={Number.isNaN(form.highWorkloadPct) ? '' : form.highWorkloadPct}
              onChange={num('highWorkloadPct')}
              disabled={ro}
              error={errors.highWorkloadPct}
              hint="Cảnh báo khi số giờ vượt TB team bao nhiêu %"
            />
          </div>
          <div className="mt-4">
            <Switch
              checked={form.requireSwapApproval}
              onChange={(v) => set('requireSwapApproval', v)}
              disabled={ro}
              label="Đổi ca cần Manager duyệt (sau khi người nhận đồng ý)"
            />
          </div>
        </section>

        <section>
          <h4 className="mb-2 text-sm font-semibold">Hạn chốt đăng ký lịch bận tuần sau</h4>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label="Ngày (của tuần trước)"
              value={String(form.busyDeadlineWeekday)}
              onChange={num('busyDeadlineWeekday')}
              disabled={ro}
              options={WEEKDAYS.map((w, i) => ({ value: String(i), label: w }))}
            />
            <Select label="Giờ" value={String(form.busyDeadlineHour)} onChange={num('busyDeadlineHour')} disabled={ro} options={HOURS} />
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            Ví dụ: {WEEKDAYS[form.busyDeadlineWeekday]} {String(form.busyDeadlineHour).padStart(2, '0')}:00 tuần này là hạn chót đăng ký bận cho tuần sau. Sau hạn,
            đăng ký sẽ bị đánh dấu "muộn" và báo Manager.
          </p>
        </section>

        <section>
          <h4 className="mb-2 text-sm font-semibold">Nhắc lịch</h4>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label="Giờ gửi tóm tắt ca trực hằng ngày"
              value={String(form.reminderHour)}
              onChange={num('reminderHour')}
              disabled={ro}
              options={HOURS}
              hint="Tóm tắt các ca trong 24h tới (kể cả trận đêm)"
            />
            <Input
              label="Nhắc trước mỗi ca (phút)"
              type="number"
              min={0}
              value={Number.isNaN(form.reminderBeforeMin) ? '' : form.reminderBeforeMin}
              onChange={num('reminderBeforeMin')}
              disabled={ro}
              error={errors.reminderBeforeMin}
              hint="0 = tắt nhắc ca sắp bắt đầu"
            />
          </div>
          <p className="mt-1 text-xs text-fg-muted">Thứ Bảy 10:00: hệ thống nhắc những người chưa xác nhận lịch bận tuần sau.</p>
        </section>

        <NewsletterGroup value={nl} onChange={setNl} errors={nlErrors} readOnly={ro} />
      </CardBody>
      {!ro && (
        <CardFooter>
          <Button variant="ghost" onClick={() => { setForm(saved); setNl(nlSaved); }} disabled={!dirty}>
            Hoàn tác
          </Button>
          <Button icon={<Save size={15} />} onClick={save} disabled={!dirty || hasErr}>
            Lưu cài đặt
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

interface NewsletterGroupProps {
  value: NewsletterSettingsForm;
  onChange: (v: NewsletterSettingsForm) => void;
  errors: { slots?: string; durationMin?: string; shiftMinutes?: string; coreStaff?: string };
  readOnly: boolean;
}

function NewsletterGroup({ value, onChange, errors, readOnly }: NewsletterGroupProps) {
  const setSlot = (i: number, v: string) => onChange({ ...value, defaultSlots: value.defaultSlots.map((s, j) => (j === i ? v : s)) });
  const remove = (i: number) => onChange({ ...value, defaultSlots: value.defaultSlots.filter((_, j) => j !== i) });
  const add = () => onChange({ ...value, defaultSlots: [...value.defaultSlots, '12:00'] });
  const staff = useCollection('staff');
  const active = staff.filter((s) => s.status !== 'left' || value.coreStaffIds.includes(s.id));
  const toggleCore = (id: string, on: boolean) =>
    onChange({ ...value, coreStaffIds: on ? [...value.coreStaffIds, id] : value.coreStaffIds.filter((x) => x !== id) });
  return (
    <section>
      <h4 className="mb-2 text-sm font-semibold">Bản tin</h4>
      <div className="space-y-2">
        {value.defaultSlots.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input aria-label={`Giờ bản tin ${i + 1}`} type="time" value={s} onChange={(e) => setSlot(i, e.target.value)} disabled={readOnly} className="w-32" />
            {!readOnly && (
              <Button variant="ghost" onClick={() => remove(i)} disabled={value.defaultSlots.length <= 1}>
                Xóa
              </Button>
            )}
          </div>
        ))}
        {errors.slots && <p className="text-xs text-red-500">{errors.slots}</p>}
        {!readOnly && (
          <Button variant="ghost" onClick={add} disabled={value.defaultSlots.length >= MAX_SLOTS}>
            Thêm khung giờ
          </Button>
        )}
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <Input
          label="Thời lượng mỗi bản tin (phút)"
          type="number"
          min={15}
          max={240}
          value={Number.isNaN(value.durationMin) ? '' : value.durationMin}
          onChange={(e) => onChange({ ...value, durationMin: e.target.value === '' ? NaN : Number(e.target.value) })}
          disabled={readOnly}
          error={errors.durationMin}
        />
        <Input
          label="Thời lượng ca bản tin (phút, tính ngược từ giờ lên sóng)"
          type="number"
          min={15}
          max={240}
          value={Number.isNaN(value.shiftMinutes) ? '' : value.shiftMinutes}
          onChange={(e) => onChange({ ...value, shiftMinutes: e.target.value === '' ? NaN : Number(e.target.value) })}
          disabled={readOnly}
          error={errors.shiftMinutes}
        />
      </div>
      <p className="mt-1 text-xs text-fg-muted">Ca = [giờ bản tin − N phút, giờ bản tin]. Ví dụ bản tin 07:00, N = 60 thì ca là 06:00–07:00.</p>
      <p className="mt-1 text-xs text-fg-muted">Thay đổi chỉ áp dụng cho những ngày chưa được tạo bản tin.</p>
      <div className="mt-4">
        <p className="text-xs font-medium">Nhân sự bản tin chính</p>
        <p className="mb-1 text-xs text-fg-muted">
          Hiện sẵn ô tick ở 4 đầu việc (Viết, Đọc, Dựng bản ngang, Dựng bản dọc). Người khác chọn qua nút "Thêm". Tối đa {MAX_CORE_STAFF} người.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {active.map((s) => {
            const on = value.coreStaffIds.includes(s.id);
            return (
              <Checkbox
                key={s.id}
                label={s.displayName}
                checked={on}
                disabled={readOnly || (!on && value.coreStaffIds.length >= MAX_CORE_STAFF)}
                onChange={(e) => toggleCore(s.id, e.target.checked)}
              />
            );
          })}
        </div>
        {errors.coreStaff && <p className="text-xs text-red-500">{errors.coreStaff}</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Thông báo cá nhân
const GROUPS: { title: string; types: NotificationType[] }[] = [
  { title: 'Phân công & lịch', types: ['assignment_new', 'assignment_removed', 'assignment_changed', 'schedule_published', 'swap_request', 'conflict'] },
  { title: 'Trận đấu', types: ['match_changed', 'match_postponed', 'match_cancelled'] },
  { title: 'Nhắc lịch', types: ['daily_summary', 'shift_reminder', 'busy_reminder', 'late_busy'] },
  ...(TASKS_ENABLED ? [{ title: 'Đầu việc', types: ['task_due', 'task_overdue'] as NotificationType[] }] : []),
  { title: 'Khác', types: ['system'] },
];

function NotificationsTab() {
  const { currentStaff } = useAuth();
  const toast = useToast();
  const [prefs, setPrefs] = usePrefs(currentStaff?.id);
  const [perm, setPerm] = useState(browserPermission());
  const covered = new Set([...GROUPS.flatMap((g) => g.types), ...(TASKS_ENABLED ? [] : (['task_due', 'task_overdue'] as NotificationType[]))]);
  const groups = [...GROUPS];
  const rest = NOTIFICATION_TYPES.filter((t) => !covered.has(t));
  if (rest.length) groups.push({ title: 'Khác', types: rest });

  const toggle = (kind: 'inApp' | 'browser', t: NotificationType, v: boolean) => setPrefs({ ...prefs, [kind]: { ...prefs[kind], [t]: v } });
  const setAll = (kind: 'inApp' | 'browser', v: boolean) =>
    setPrefs({ ...prefs, [kind]: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, v])) });

  const ask = async () => {
    const p = await requestBrowserPermission();
    setPerm(p);
    if (p === 'granted') {
      toast.success('Đã bật thông báo trình duyệt');
      showBrowserNotification('TV360 Sports Content Hub', 'Thông báo trình duyệt đã được bật.');
    } else if (p === 'denied') toast.error('Trình duyệt đã chặn thông báo', 'Hãy cho phép thông báo trong cài đặt trang của trình duyệt.');
  };

  const runNow = () => {
    const created = runReminderPass(currentStaff?.id ?? null);
    toast.info(created.length ? `Đã tạo ${created.length} nhắc lịch` : 'Không có nhắc lịch nào đến hạn');
  };

  const permBadge =
    perm === 'granted' ? (
      <Badge variant="success">Đã cho phép</Badge>
    ) : perm === 'denied' ? (
      <Badge variant="danger">Bị chặn</Badge>
    ) : perm === 'unsupported' ? (
      <Badge>Không hỗ trợ</Badge>
    ) : (
      <Badge variant="warning">Chưa cấp quyền</Badge>
    );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Thông báo trình duyệt" description="Hiện thông báo hệ điều hành khi có thông báo mới (khi ứng dụng đang mở)." actions={permBadge} />
        <CardBody className="flex flex-wrap items-center gap-2">
          <Button icon={<BellRing size={15} />} onClick={() => void ask()} disabled={perm === 'granted' || perm === 'unsupported'}>
            Cho phép thông báo trình duyệt
          </Button>
          <Button variant="outline" onClick={() => showBrowserNotification('Thông báo thử', 'Đây là thông báo thử từ TV360 Sports Content Hub.')} disabled={perm !== 'granted'}>
            Gửi thử
          </Button>
          <Button variant="ghost" onClick={runNow}>
            Kiểm tra nhắc lịch ngay
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Loại thông báo"
          description="Tắt loại nào thì bạn sẽ không nhận loại đó. Lưu trên trình duyệt này."
          actions={
            <>
              <Button size="xs" variant="ghost" onClick={() => setAll('inApp', true)}>
                Bật tất cả
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setAll('browser', false)}>
                Tắt hết trình duyệt
              </Button>
            </>
          }
        />
        <CardBody className="space-y-5">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="mb-1 grid grid-cols-[1fr_80px_80px] gap-2 text-xs font-semibold text-fg-muted">
                <span>{g.title}</span>
                <span className="text-center">Trong app</span>
                <span className="text-center">Trình duyệt</span>
              </div>
              <div className="divide-y divide-border rounded-md border border-border">
                {g.types.map((t) => {
                  const inApp = prefs.inApp[t] !== false;
                  return (
                    <div key={t} className="grid grid-cols-[1fr_80px_80px] items-center gap-2 px-3 py-2">
                      <span className="text-sm">{NOTIFICATION_TYPE_LABEL[t]}</span>
                      <span className="flex justify-center">
                        <Checkbox aria-label={`${NOTIFICATION_TYPE_LABEL[t]} trong app`} checked={inApp} onChange={(e) => toggle('inApp', t, e.target.checked)} />
                      </span>
                      <span className="flex justify-center">
                        <Checkbox
                          aria-label={`${NOTIFICATION_TYPE_LABEL[t]} trình duyệt`}
                          checked={inApp && prefs.browser[t] !== false}
                          disabled={!inApp}
                          onChange={(e) => toggle('browser', t, e.target.checked)}
                        />
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="text-xs text-fg-muted">
            Ghi chú: tuỳ chọn "Trong app" hiện áp dụng cho các nhắc lịch tự động (tóm tắt ngày, ca sắp bắt đầu, nhắc lịch bận, đầu việc đến hạn/quá hạn). Thông báo sự kiện
            (phân công, đổi giờ trận…) vẫn được lưu để bạn không bỏ lỡ, nhưng sẽ không bật thông báo trình duyệt nếu bạn tắt.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Giao diện
function AppearanceTab() {
  const [theme] = useTheme();
  return (
    <Card>
      <CardHeader title="Giao diện" description="Chế độ sáng/tối được lưu trên trình duyệt này." />
      <CardBody className="space-y-4">
        <Switch checked={theme === 'dark'} onChange={(v) => setTheme(v ? 'dark' : 'light')} label="Chế độ tối (Dark mode)" />
        <div className="grid max-w-md grid-cols-2 gap-3">
          {(['light', 'dark'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`flex flex-col items-center gap-2 rounded-lg border-2 p-4 text-sm transition-colors ${theme === t ? 'border-primary' : 'border-border hover:border-fg-muted'}`}
            >
              {t === 'light' ? <Sun size={22} /> : <Moon size={22} />}
              {t === 'light' ? 'Sáng' : 'Tối'}
            </button>
          ))}
        </div>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Dữ liệu
function DataTab() {
  const { isAdmin, isManager } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ParsedBackup | null>(null);

  const exportJson = () => {
    const b = buildBackup();
    downloadText(JSON.stringify(b, null, 2), `tv360-hub-backup-${localDateStr(new Date())}.json`, 'application/json;charset=utf-8');
    const total = Object.values(b.data).reduce((s, rows) => s + (rows?.length ?? 0), 0);
    toast.success('Đã xuất bản sao lưu', `${total} bản ghi`);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const parsed = parseBackup(JSON.parse(await f.text()));
      setPending(parsed);
    } catch (e) {
      toast.error('Không đọc được file sao lưu', e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doImport = async () => {
    if (!pending) return;
    const total = pending.counts.reduce((s, c) => s + c.count, 0);
    const ok = await confirm({
      title: 'Khôi phục từ bản sao lưu?',
      message: `Dữ liệu hiện tại của ${pending.counts.length} collection sẽ được THAY THẾ bằng ${total} bản ghi trong file. Không thể hoàn tác (hãy xuất bản sao lưu hiện tại trước).`,
      danger: true,
      confirmText: 'Khôi phục',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = restoreBackup(pending.backup);
      clearSentReminders();
      toast.success('Đã khôi phục dữ liệu', `Thêm ${r.inserted}, cập nhật ${r.updated}, xóa ${r.removed}`);
      setPending(null);
    } catch (e) {
      toast.error('Khôi phục thất bại', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doReset = async () => {
    const ok = await confirm({
      title: 'Khôi phục dữ liệu demo?',
      message: 'TOÀN BỘ dữ liệu (trận, phân công, nhân sự, đầu việc, thông báo…) sẽ bị xóa và thay bằng dữ liệu mẫu. Gõ RESET để xác nhận.',
      danger: true,
      confirmText: 'Xóa & khôi phục',
      input: { label: 'Gõ RESET', placeholder: 'RESET', required: true },
    });
    if (ok === false) return;
    if (typeof ok === 'string' && ok.trim().toUpperCase() !== 'RESET') return toast.warning('Chưa xác nhận', 'Bạn cần gõ đúng chữ RESET');
    setBusy(true);
    try {
      const { resetAllData } = await import('@/data/seed');
      await resetAllData();
      clearSentReminders();
      toast.success('Đã khôi phục dữ liệu demo');
    } catch (e) {
      toast.error('Khôi phục thất bại', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Chế độ lưu trữ"
          actions={isSupabaseMode ? <Badge variant="success">Supabase</Badge> : <Badge variant="warning">Local (demo)</Badge>}
        />
        <CardBody className="space-y-2 text-sm">
          {isSupabaseMode ? (
            <p>Ứng dụng đang kết nối Supabase: dữ liệu dùng chung cho cả team, đồng bộ realtime, đăng nhập bằng tài khoản thật.</p>
          ) : (
            <>
              <p>
                Ứng dụng đang chạy ở <b>chế độ demo</b>: dữ liệu chỉ lưu trong <code>localStorage</code> của trình duyệt này (đồng bộ giữa các tab), không chia sẻ với
                người khác.
              </p>
              <p className="text-fg-muted">Để dùng Supabase, tạo file <code>.env.local</code> ở thư mục gốc rồi chạy lại <code>npm run dev</code> / build lại:</p>
              <pre className="overflow-x-auto rounded-md border border-border bg-bg-muted p-3 text-xs">
                {`VITE_SUPABASE_URL=https://<project-ref>.supabase.co\nVITE_SUPABASE_ANON_KEY=<anon-public-key>`}
              </pre>
              <p className="text-xs text-fg-muted">Chạy migration SQL trong thư mục supabase/ để tạo bảng, RLS và trigger trước khi kết nối.</p>
            </>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sao lưu & khôi phục" description="Xuất toàn bộ dữ liệu (mọi collection) ra file JSON hoặc khôi phục từ file." />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button icon={<Download size={15} />} onClick={exportJson}>
              Xuất sao lưu JSON
            </Button>
            {isManager && (
              <>
                <Button variant="outline" icon={<Upload size={15} />} onClick={() => fileRef.current?.click()} disabled={busy}>
                  Nhập từ file JSON…
                </Button>
                <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
              </>
            )}
          </div>
          {!isManager && <p className="text-xs text-fg-muted">Chỉ Admin/Manager được khôi phục dữ liệu.</p>}
          {pending && (
            <div className="rounded-md border border-warning/50 bg-warning-soft p-3 text-sm">
              <div className="mb-1 font-medium">
                File sao lưu{pending.backup.exportedAt ? ` xuất lúc ${new Date(pending.backup.exportedAt).toLocaleString('vi-VN')}` : ''}:
              </div>
              <div className="flex flex-wrap gap-1">
                {pending.counts.map((c) => (
                  <Badge key={c.collection} variant="outline">
                    {c.collection}: {c.count}
                  </Badge>
                ))}
              </div>
              {pending.unknown.length > 0 && <div className="mt-1 text-xs text-fg-muted">Bỏ qua: {pending.unknown.join(', ')}</div>}
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="danger" onClick={() => void doImport()} loading={busy}>
                  Khôi phục
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                  Hủy
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <RetentionCard />

      {isSupabaseMode && isAdmin ? (
        <Card>
          <CardHeader title="Khôi phục dữ liệu demo" description="Không khả dụng ở chế độ Supabase." />
          <CardBody className="text-sm text-fg-muted">
            Dữ liệu đang dùng chung cho cả team nên không thể xóa & nạp lại từ ứng dụng (sẽ xóa cả tài khoản thành viên). Để nạp dữ liệu mẫu, chạy{' '}
            <code>supabase/seed.sql</code> trong SQL Editor của Supabase (xem <code>docs/DEPLOY.md</code>).
          </CardBody>
        </Card>
      ) : !isSupabaseMode && (isAdmin || isManager) ? (
        <Card className="border-danger/40">
          <CardHeader title="Khôi phục dữ liệu demo" description="Xóa toàn bộ dữ liệu và nạp lại dữ liệu mẫu (UNL, Premier League, F1…)." />
          <CardBody>
            <Button variant="danger" icon={<RotateCcw size={15} />} onClick={() => void doReset()} loading={busy}>
              Xóa & khôi phục dữ liệu demo
            </Button>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Tích hợp
function IntegrationsTab() {
  const rows: { name: string; vars: string; note: string }[] = [
    { name: 'Email (Resend)', vars: 'RESEND_API_KEY, REMINDER_FROM_EMAIL', note: 'Gửi tóm tắt ca trực & nhắc ca qua email nhân sự.' },
    { name: 'Email (SMTP)', vars: 'SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, REMINDER_FROM_EMAIL', note: 'Thay thế cho Resend.' },
    { name: 'Telegram Bot', vars: 'TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID', note: 'Gửi vào nhóm Telegram của team.' },
    { name: 'Discord / Google Chat / Zalo OA', vars: 'DISCORD_WEBHOOK_URL, GOOGLE_CHAT_WEBHOOK_URL, ZALO_OA_TOKEN', note: 'Tùy chọn, webhook.' },
    { name: 'Bắt buộc cho Edge Function', vars: 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_URL', note: 'Đọc dữ liệu & tạo link trong thông báo.' },
  ];
  return (
    <div className="space-y-4">
      <SheetAliasesCard />
      <Card>
        <CardHeader title="Kênh gửi nhắc lịch" />
        <CardBody className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">In-app: đang hoạt động</Badge>
            <Badge variant={isSupabaseMode ? 'info' : 'warning'}>Email / Telegram: {isSupabaseMode ? 'cấu hình ở Edge Function' : 'chưa cấu hình'}</Badge>
          </div>
          <p>
            Nhắc lịch trong app (tóm tắt 24h lúc giờ đã cài, ca sắp bắt đầu, nhắc xác nhận lịch bận Thứ Bảy 10:00, đầu việc sắp đến hạn/quá hạn) chạy ngay trên trình duyệt mỗi
            phút khi ứng dụng đang mở, có chống gửi trùng.
          </p>
          <p className="text-fg-muted">
            Để gửi qua <b>Email / Telegram</b> kể cả khi không ai mở app, cần triển khai Supabase Edge Function <code>supabase/functions/daily-reminders</code> và lên lịch bằng
            pg_cron (VD mỗi 5 phút). Function ghi log vào bảng <code>notification_deliveries</code> để tránh gửi trùng. Nếu chưa cấu hình kênh ngoài, hệ thống chỉ gửi in-app.
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Biến môi trường (Supabase → Edge Functions → Secrets)" />
        <CardBody className="space-y-2">
          <div className="divide-y divide-border rounded-md border border-border text-sm">
            {rows.map((r) => (
              <div key={r.name} className="grid gap-1 px-3 py-2 sm:grid-cols-[200px_1fr]">
                <div className="font-medium">{r.name}</div>
                <div>
                  <code className="text-xs">{r.vars}</code>
                  <div className="text-xs text-fg-muted">{r.note}</div>
                </div>
              </div>
            ))}
          </div>
          <pre className="overflow-x-auto rounded-md border border-border bg-bg-muted p-3 text-xs">
            {`supabase secrets set RESEND_API_KEY=... REMINDER_FROM_EMAIL=lich@tv360.vn \\\n  TELEGRAM_BOT_TOKEN=... TELEGRAM_CHAT_ID=... APP_URL=https://hub.tv360.vn\nsupabase functions deploy daily-reminders\n-- pg_cron (SQL):\nselect cron.schedule('daily-reminders', '*/5 * * * *',\n  $$select net.http_post(url := '<SUPABASE_URL>/functions/v1/daily-reminders',\n    headers := '{"Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb)$$);`}
          </pre>
        </CardBody>
      </Card>
    </div>
  );
}
