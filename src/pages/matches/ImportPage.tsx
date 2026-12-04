import { useMemo, useRef, useState } from 'react';
import { TASKS_ENABLED } from '@/lib/features';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardPaste, FileUp, Link2, Save, SkipForward, Trash2, Undo2 } from 'lucide-react';
import { useAuth } from '@/auth';
import { CompetitionBadge } from '@/components/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Input,
  PageHeader,
  Select,
  StatCard,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Tabs,
  Textarea,
  useConfirm,
  useToast,
} from '@/components/ui';
import { db, useCollection } from '@/data';
import { cn } from '@/lib/cn';
import { formatVN, nightLabel } from '@/lib/time';
import type { ImportBatch } from '@/types';
import { commitImport, undoImport, type CommitResult } from './import/commit';
import { ImportHistory } from './import/ImportHistory';
import {
  applyMapping,
  autoDetectMapping,
  collectMissing,
  googleSheetCsvUrl,
  IMPORT_FIELDS,
  parseDelimited,
  parseWorkbook,
  summarize,
  validateRows,
  type ColumnMapping,
  type ImportField,
  type ImportOptions,
  type RawRow,
  type SheetTable,
} from './import/parser';

type Step = 1 | 2 | 3 | 4;
type SourceKind = 'file' | 'paste' | 'gsheet';

const STEPS = ['Nguồn dữ liệu', 'Ghép cột', 'Xem trước & kiểm tra', 'Kết quả'];

export default function ImportPage() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  // live catalog (re-validate when catalog changes)
  const sports = useCollection('sports');
  const competitions = useCollection('competitions');
  const seasons = useCollection('seasons');
  const stages = useCollection('stages');
  const participants = useCollection('participants');
  const channels = useCollection('broadcastChannels');
  const staff = useCollection('staff');
  const matches = useCollection('matches');
  const mappings = useCollection('importMappings');

  const [step, setStep] = useState<Step>(1);
  const [srcKind, setSrcKind] = useState<SourceKind>('file');
  const [pasteText, setPasteText] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [corsFailed, setCorsFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tables, setTables] = useState<SheetTable[]>([]);
  const [tableIdx, setTableIdx] = useState(0);
  const [fileName, setFileName] = useState('');
  const [source, setSource] = useState<ImportBatch['source']>('csv');
  const fileRef = useRef<HTMLInputElement>(null);

  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [templateName, setTemplateName] = useState('');
  const [defaultCompetitionId, setDefaultCompetitionId] = useState('');
  const [seasonId, setSeasonId] = useState('');

  const [raw, setRaw] = useState<RawRow[]>([]);
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<'create' | 'update'>('create');
  const [createCatalog, setCreateCatalog] = useState({ participants: true, stages: true, channels: false });
  const [genTasks, setGenTasks] = useState(TASKS_ENABLED);
  const [rowFilter, setRowFilter] = useState<'all' | 'error' | 'warn' | 'ok'>('all');
  const [editCell, setEditCell] = useState<{ row: number; field: ImportField } | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);

  const table = tables[tableIdx];

  // ---------- step 1 ----------
  const loadTables = (ts: SheetTable[], name: string, src: ImportBatch['source']) => {
    const valid = ts.filter((t) => t.rows.length > 0);
    if (!valid.length) return toast.error('Không đọc được dữ liệu', 'File / nội dung trống hoặc không có dòng dữ liệu.');
    setTables(valid);
    setTableIdx(0);
    setFileName(name);
    setSource(src);
    setMapping(autoDetectMapping(valid[0].headers));
    toast.success(`Đã đọc ${valid.length} sheet`, `${valid[0].rows.length} dòng ở sheet "${valid[0].name}"`);
  };

  const onFile = async (f: File) => {
    setLoading(true);
    try {
      const isCsv = /\.(csv|tsv|txt)$/i.test(f.name);
      if (isCsv) loadTables([parseDelimited(await f.text(), f.name)], f.name, 'csv');
      else loadTables(parseWorkbook(await f.arrayBuffer()), f.name, 'xlsx');
    } catch (e) {
      toast.error('Không đọc được file', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onPaste = () => {
    if (!pasteText.trim()) return toast.warning('Chưa có dữ liệu', 'Dán bảng từ Google Sheets / Excel (gồm dòng tiêu đề).');
    loadTables([parseDelimited(pasteText, 'Dữ liệu dán')], `Dán dữ liệu ${formatVN(new Date(), 'dd/MM HH:mm')}`, 'paste');
  };

  const onSheetUrl = async () => {
    const url = googleSheetCsvUrl(sheetUrl.trim());
    if (!url) return toast.error('Link không hợp lệ', 'Cần link dạng https://docs.google.com/spreadsheets/d/…');
    setLoading(true);
    setCorsFailed(false);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (/^\s*<!doctype html|<html/i.test(text)) throw new Error('Sheet chưa được chia sẻ công khai');
      loadTables([parseDelimited(text, 'Google Sheet')], `Google Sheet (gid ${url.split('gid=')[1]})`, 'gsheet');
    } catch (e) {
      setCorsFailed(true);
      toast.error('Không tải được Google Sheet', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // ---------- step 2 ----------
  const compSeasons = seasons.filter((s) => s.competitionId === defaultCompetitionId).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key]);
  const needsCompetition = !mapping.competition && !defaultCompetitionId;
  const needsTitle = !mapping.title && !(mapping.home && mapping.away);

  const saveTemplate = () => {
    const name = templateName.trim();
    if (!name) return toast.warning('Nhập tên mẫu import');
    const m = Object.fromEntries(Object.entries(mapping).filter(([, v]) => !!v)) as Record<string, string>;
    if (defaultCompetitionId) m.__defaultCompetitionId = defaultCompetitionId;
    const existing = mappings.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) db.update('importMappings', existing.id, { mapping: m });
    else db.insert('importMappings', { name, mapping: m });
    toast.success(existing ? 'Đã cập nhật mẫu import' : 'Đã lưu mẫu import');
  };

  const loadTemplate = (id: string) => {
    const t = mappings.find((x) => x.id === id);
    if (!t || !table) return;
    const next: ColumnMapping = {};
    const missing: string[] = [];
    for (const f of IMPORT_FIELDS) {
      const h = t.mapping[f.key];
      if (!h) continue;
      if (table.headers.includes(h)) next[f.key] = h;
      else missing.push(h);
    }
    setMapping(next);
    if (t.mapping.__defaultCompetitionId) setDefaultCompetitionId(t.mapping.__defaultCompetitionId);
    setTemplateName(t.name);
    if (missing.length) toast.warning('Một số cột trong mẫu không có trong file', missing.join(', '));
    else toast.success(`Đã áp dụng mẫu "${t.name}"`);
  };

  const goPreview = () => {
    if (!table) return;
    if (missingRequired.length) return toast.error('Thiếu cột bắt buộc', missingRequired.map((f) => f.label).join(', '));
    if (needsCompetition) return toast.error('Chọn cột Giải đấu hoặc giải mặc định');
    if (needsTitle) return toast.error('Chọn cột Trận đấu (hoặc cả Đội nhà + Đội khách)');
    setRaw(applyMapping(table, mapping));
    setSkipped(new Set());
    setStep(3);
  };

  // ---------- step 3 ----------
  const options: ImportOptions = {
    mode,
    defaultCompetitionId: defaultCompetitionId || null,
    seasonId: seasonId || null,
    createParticipants: createCatalog.participants,
    createStages: createCatalog.stages,
    createChannels: createCatalog.channels,
  };
  const rows = useMemo(
    () => (step === 3 ? validateRows(raw, { sports, competitions, seasons, stages, participants, channels, staff, matches }, options, skipped) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, raw, skipped, mode, defaultCompetitionId, seasonId, createCatalog, sports, competitions, seasons, stages, participants, channels, staff, matches],
  );
  const stats = summarize(rows);
  const missingCat = collectMissing(rows);
  const visibleRows = rows.filter((r) =>
    rowFilter === 'all' ? true : rowFilter === 'error' ? r.action === 'error' : rowFilter === 'warn' ? r.action !== 'error' && r.action !== 'skip' && r.warnings.length > 0 : r.action === 'create' || r.action === 'update',
  );
  const usedFields = IMPORT_FIELDS.filter((f) => mapping[f.key]);

  const setCell = (row: number, field: ImportField, value: string) => setRaw((rs) => rs.map((r, i) => (i === row ? { ...r, [field]: value } : r)));
  const toggleSkip = (i: number) =>
    setSkipped((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const skipAllErrors = () => setSkipped((s) => new Set([...s, ...rows.filter((r) => r.action === 'error').map((r) => r.index)]));

  const doImport = async () => {
    if (!can('import')) return toast.error('Bạn không có quyền import');
    const n = stats.create + stats.update;
    if (!n) return toast.warning('Không có dòng hợp lệ để import');
    const catLines = [
      missingCat.participants.length ? `${missingCat.participants.length} đội: ${missingCat.participants.slice(0, 10).join(', ')}${missingCat.participants.length > 10 ? '…' : ''}` : '',
      missingCat.stages.length ? `${missingCat.stages.length} bảng/vòng: ${missingCat.stages.join(', ')}` : '',
      missingCat.channels.length ? `${missingCat.channels.length} kênh: ${missingCat.channels.join(', ')}` : '',
    ].filter(Boolean);
    const ok = await confirm({
      title: 'Xác nhận import',
      message: (
        <div className="space-y-2">
          <p>
            Tạo mới <b>{stats.create}</b> trận, cập nhật <b>{stats.update}</b> trận
            {stats.error + stats.skip > 0 && (
              <>
                , bỏ qua <b>{stats.error + stats.skip}</b> dòng (lỗi / đã bỏ qua)
              </>
            )}
            .
          </p>
          {catLines.length > 0 && (
            <div>
              <p className="font-medium text-fg">Sẽ tạo mới danh mục:</p>
              <ul className="list-disc pl-5">
                {catLines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          <p>Phân công từ cột "Phụ trách" sẽ được công bố (vai trò Trực chính){TASKS_ENABLED && genTasks ? ' và tự sinh đầu việc theo mẫu của giải' : ''}.</p>
        </div>
      ),
      confirmText: 'Import',
    });
    if (!ok) return;
    setLoading(true);
    try {
      const r = commitImport({
        raw,
        skipped,
        options,
        fileName,
        source,
        mapping: Object.fromEntries(Object.entries(mapping).filter(([, v]) => !!v)) as Record<string, string>,
        generateTasks: TASKS_ENABLED && genTasks,
      });
      setResult(r);
      setStep(4);
      toast.success('Import thành công', `${r.created} trận tạo mới, ${r.updated} cập nhật`);
    } catch (e) {
      toast.error('Import thất bại', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setStep(1);
    setTables([]);
    setRaw([]);
    setResult(null);
    setPasteText('');
    setSkipped(new Set());
  };

  // ---------- render ----------
  const headerOpts = (table?.headers ?? []).map((h) => ({ value: h, label: h }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Import lịch thi đấu"
        description="Nhập hàng loạt từ Excel, CSV, Google Sheet hoặc dán trực tiếp."
        actions={
          <Link to="/matches">
            <Button variant="outline" icon={<ArrowLeft size={15} />}>
              Lịch thi đấu
            </Button>
          </Link>
        }
      />

      <ol className="flex flex-wrap gap-2">
        {STEPS.map((s, i) => {
          const n = (i + 1) as Step;
          return (
            <li
              key={s}
              className={cn(
                'flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
                n === step ? 'border-primary bg-primary-soft text-primary' : n < step ? 'border-success/40 text-success' : 'border-border text-fg-muted',
              )}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-current/10">{n < step ? <CheckCircle2 size={14} /> : n}</span>
              {s}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <Card>
          <CardHeader title="1. Tải file / dán dữ liệu" description="Dòng đầu tiên phải là tiêu đề cột (Ngày, Thứ, Giải đấu, Bảng, Trận đấu, Thời gian, Phụ trách, Kênh…)." />
          <CardBody className="space-y-4">
            <Tabs
              variant="pills"
              value={srcKind}
              onChange={setSrcKind}
              items={[
                { value: 'file', label: 'File .xlsx / .csv', icon: <FileUp size={14} /> },
                { value: 'paste', label: 'Dán từ Sheet', icon: <ClipboardPaste size={14} /> },
                { value: 'gsheet', label: 'Link Google Sheet', icon: <Link2 size={14} /> },
              ]}
            />
            {srcKind === 'file' && (
              <div
                className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-8 text-center"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f) void onFile(f);
                }}
              >
                <FileUp size={32} className="text-fg-muted" />
                <div className="text-sm">Kéo thả file vào đây hoặc</div>
                <Button loading={loading} onClick={() => fileRef.current?.click()}>
                  Chọn file
                </Button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
                <div className="text-xs text-fg-muted">Hỗ trợ .xlsx, .xls, .csv</div>
              </div>
            )}
            {srcKind === 'paste' && (
              <div className="space-y-2">
                <Textarea
                  rows={10}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'Bôi đen vùng dữ liệu trong Google Sheets (gồm dòng tiêu đề) → Ctrl+C → dán vào đây'}
                  className="font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={onPaste}>Đọc dữ liệu</Button>
                  <Button variant="ghost" onClick={() => void import('@/data/unlSample').then((m) => setPasteText(m.UNL_SAMPLE_CSV))}>
                    Dùng dữ liệu mẫu UNL 2026/27
                  </Button>
                </div>
              </div>
            )}
            {srcKind === 'gsheet' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-end gap-2">
                  <Input
                    label="Link Google Sheet"
                    wrapperClassName="flex-1 min-w-[260px]"
                    placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0"
                    value={sheetUrl}
                    onChange={(e) => setSheetUrl(e.target.value)}
                    hint={googleSheetCsvUrl(sheetUrl) ? `Sẽ tải: ${googleSheetCsvUrl(sheetUrl)}` : 'Sheet cần chia sẻ "Bất kỳ ai có đường liên kết" hoặc Publish to web.'}
                  />
                  <Button loading={loading} onClick={onSheetUrl}>
                    Tải dữ liệu
                  </Button>
                </div>
                {corsFailed && (
                  <div className="rounded-md border border-warning/40 bg-warning-soft p-3 text-xs">
                    <b>Trình duyệt không tải được Sheet trực tiếp</b> (chưa chia sẻ công khai hoặc bị chặn CORS). Cách khác:
                    <ol className="mt-1 list-decimal pl-5">
                      <li>Mở Google Sheet, bôi đen vùng lịch (gồm dòng tiêu đề), nhấn Ctrl+C.</li>
                      <li>
                        Chuyển sang tab{' '}
                        <button className="font-semibold text-primary underline" onClick={() => setSrcKind('paste')}>
                          Dán từ Sheet
                        </button>{' '}
                        và dán (Ctrl+V).
                      </li>
                      <li>Hoặc chọn Tệp → Tải xuống → Microsoft Excel (.xlsx) rồi tải file lên.</li>
                    </ol>
                    {googleSheetCsvUrl(sheetUrl) && (
                      <a className="mt-1 inline-block text-primary underline" href={googleSheetCsvUrl(sheetUrl)!} target="_blank" rel="noreferrer">
                        Mở link CSV để tải về
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {tables.length > 0 && table && (
              <div className="space-y-2 border-t border-border pt-4">
                <div className="flex flex-wrap items-end gap-3">
                  {tables.length > 1 && (
                    <Select
                      label="Chọn sheet / tab"
                      value={String(tableIdx)}
                      onChange={(e) => {
                        const i = Number(e.target.value);
                        setTableIdx(i);
                        setMapping(autoDetectMapping(tables[i].headers));
                      }}
                      options={tables.map((t, i) => ({ value: String(i), label: `${t.name} (${t.rows.length} dòng)` }))}
                    />
                  )}
                  <div className="text-sm">
                    <b>{fileName}</b> · sheet "{table.name}" · {table.rows.length} dòng · {table.headers.length} cột
                  </div>
                </div>
                <Table wrapperClassName="max-h-60 overflow-y-auto">
                  <THead>
                    <TR>
                      {table.headers.map((h) => (
                        <TH key={h}>{h}</TH>
                      ))}
                    </TR>
                  </THead>
                  <TBody>
                    {table.rows.slice(0, 8).map((r, i) => (
                      <TR key={i}>
                        {r.map((c, j) => (
                          <TD key={j} className="whitespace-nowrap text-xs">
                            {c}
                          </TD>
                        ))}
                      </TR>
                    ))}
                  </TBody>
                </Table>
                {table.rows.length > 8 && <div className="text-xs text-fg-muted">… và {table.rows.length - 8} dòng nữa</div>}
                <div className="flex justify-end">
                  <Button icon={<ArrowRight size={15} />} onClick={() => setStep(2)}>
                    Tiếp: Ghép cột
                  </Button>
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {step === 2 && table && (
        <Card>
          <CardHeader title="2. Ghép cột" description="Đã tự nhận diện tiêu đề tiếng Việt thường gặp — kiểm tra và chỉnh lại nếu cần." />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-end gap-2 rounded-md bg-bg-muted p-3">
              <Select
                label="Dùng mẫu import đã lưu"
                value=""
                onChange={(e) => e.target.value && loadTemplate(e.target.value)}
                placeholder={mappings.length ? '— Chọn mẫu —' : 'Chưa có mẫu'}
                options={mappings.map((m) => ({ value: m.id, label: m.name }))}
                wrapperClassName="min-w-[200px]"
              />
              <Button variant="ghost" size="sm" onClick={() => setMapping(autoDetectMapping(table.headers))}>
                Tự nhận diện lại
              </Button>
              <div className="ml-auto flex items-end gap-2">
                <Input label="Lưu thành mẫu" placeholder="VD: Lịch UNL (Sheet team)" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                <Button variant="outline" icon={<Save size={14} />} onClick={saveTemplate}>
                  Lưu mẫu
                </Button>
                {mappings.some((m) => m.name === templateName.trim()) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Xóa mẫu"
                    onClick={async () => {
                      const m = mappings.find((x) => x.name === templateName.trim());
                      if (m && (await confirm({ title: 'Xóa mẫu import?', message: m.name, danger: true, confirmText: 'Xóa' }))) {
                        db.remove('importMappings', m.id);
                        setTemplateName('');
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((f) => {
                const h = mapping[f.key];
                const sample = h ? table.rows.slice(0, 3).map((r) => r[table.headers.indexOf(h)]).filter(Boolean).join(' · ') : '';
                return (
                  <Select
                    key={f.key}
                    label={f.label}
                    required={f.required}
                    value={h ?? ''}
                    placeholder="— Không dùng —"
                    options={headerOpts}
                    hint={sample ? `VD: ${sample}` : f.hint}
                    error={f.required && !h ? 'Bắt buộc' : undefined}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value || undefined }))}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
              <Select
                label="Giải mặc định (khi không có cột / ô trống)"
                value={defaultCompetitionId}
                placeholder="— Không —"
                options={competitions.filter((c) => c.isActive).map((c) => ({ value: c.id, label: `${c.shortName} – ${c.name}` }))}
                error={needsCompetition ? 'Cần cột Giải đấu hoặc giải mặc định' : undefined}
                onChange={(e) => {
                  setDefaultCompetitionId(e.target.value);
                  setSeasonId('');
                }}
              />
              <Select
                label="Mùa giải (để xác định năm khi ngày chỉ có dd/MM)"
                value={seasonId}
                disabled={!defaultCompetitionId}
                placeholder="Tự động (theo tên giải hoặc mùa hiện tại)"
                options={compSeasons.map((s) => ({ value: s.id, label: s.name + (s.isCurrent ? ' (hiện tại)' : '') }))}
                hint="Tháng 8–12 lấy năm bắt đầu mùa, tháng 1–7 lấy năm sau."
                onChange={(e) => setSeasonId(e.target.value)}
              />
            </div>
            {needsTitle && <div className="text-xs text-danger">Cần cột "Trận đấu" hoặc cả "Đội nhà" và "Đội khách".</div>}

            <div className="flex justify-between">
              <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={() => setStep(1)}>
                Quay lại
              </Button>
              <Button icon={<ArrowRight size={15} />} onClick={goPreview}>
                Tiếp: Xem trước
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader
            title="3. Xem trước & kiểm tra"
            description="Dòng đỏ là lỗi (sẽ không được import). Bấm vào ô để sửa trực tiếp."
            actions={
              <div className="flex flex-wrap gap-1">
                <Badge variant="success">{stats.create} tạo mới</Badge>
                {stats.update > 0 && <Badge variant="info">{stats.update} cập nhật</Badge>}
                <Badge variant="warning">{stats.warn} cảnh báo</Badge>
                <Badge variant="danger">{stats.error} lỗi</Badge>
                {stats.skip > 0 && <Badge>{stats.skip} bỏ qua</Badge>}
              </div>
            }
          />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-end gap-4 rounded-md bg-bg-muted p-3">
              <Select
                label="Chế độ"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'create' | 'update')}
                options={[
                  { value: 'create', label: 'Chỉ tạo mới (trùng = lỗi)' },
                  { value: 'update', label: 'Cập nhật nếu đã tồn tại' },
                ]}
              />
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">Tạo mới danh mục còn thiếu</span>
                <div className="flex flex-wrap gap-3">
                  <Checkbox label="Đội / VĐV" checked={createCatalog.participants} onChange={(e) => setCreateCatalog((c) => ({ ...c, participants: e.target.checked }))} />
                  <Checkbox label="Bảng / vòng" checked={createCatalog.stages} onChange={(e) => setCreateCatalog((c) => ({ ...c, stages: e.target.checked }))} />
                  <Checkbox
                    label="Kênh phát sóng"
                    disabled={!can('manageCatalog') && !can('import')}
                    checked={createCatalog.channels}
                    onChange={(e) => setCreateCatalog((c) => ({ ...c, channels: e.target.checked }))}
                  />
                </div>
              </div>
              {TASKS_ENABLED && <Checkbox label="Tự sinh đầu việc theo mẫu của giải" checked={genTasks} onChange={(e) => setGenTasks(e.target.checked)} />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Tabs
                variant="pills"
                value={rowFilter}
                onChange={setRowFilter}
                items={[
                  { value: 'all', label: 'Tất cả', count: rows.length },
                  { value: 'ok', label: 'Hợp lệ', count: stats.create + stats.update },
                  { value: 'warn', label: 'Cảnh báo', count: stats.warn },
                  { value: 'error', label: 'Lỗi', count: stats.error },
                ]}
              />
              {stats.error > 0 && (
                <Button size="sm" variant="outline" icon={<SkipForward size={14} />} onClick={skipAllErrors}>
                  Bỏ qua tất cả dòng lỗi
                </Button>
              )}
            </div>

            <Table wrapperClassName="max-h-[60vh] overflow-y-auto">
              <THead>
                <TR>
                  <TH>#</TH>
                  <TH>Trạng thái</TH>
                  {usedFields.map((f) => (
                    <TH key={f.key}>{f.label}</TH>
                  ))}
                  <TH>Kết quả</TH>
                  <TH>Lỗi / cảnh báo</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {visibleRows.map((r) => (
                  <TR
                    key={r.index}
                    className={cn(
                      r.action === 'error' && 'bg-danger-soft/70 hover:bg-danger-soft',
                      r.action === 'skip' && 'opacity-50',
                      r.action !== 'error' && r.action !== 'skip' && r.warnings.length > 0 && 'bg-warning-soft/40',
                    )}
                  >
                    <TD className="text-xs text-fg-muted">{r.index + 1}</TD>
                    <TD>
                      {r.action === 'create' && <Badge variant="success">Tạo mới</Badge>}
                      {r.action === 'update' && <Badge variant="info">Cập nhật</Badge>}
                      {r.action === 'error' && <Badge variant="danger">Lỗi</Badge>}
                      {r.action === 'skip' && <Badge>Bỏ qua</Badge>}
                    </TD>
                    {usedFields.map((f) => {
                      const editing = editCell?.row === r.index && editCell.field === f.key;
                      return (
                        <TD key={f.key} className="whitespace-nowrap text-xs" onClick={() => !editing && setEditCell({ row: r.index, field: f.key })}>
                          {editing ? (
                            <input
                              autoFocus
                              className="field h-7 min-w-[100px] px-1 text-xs"
                              defaultValue={r.raw[f.key] ?? ''}
                              onBlur={(e) => {
                                setCell(r.index, f.key, e.target.value);
                                setEditCell(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                if (e.key === 'Escape') setEditCell(null);
                              }}
                            />
                          ) : (
                            <span className="cursor-text rounded px-0.5 hover:bg-bg-muted">{r.raw[f.key] || <span className="text-fg-muted">—</span>}</span>
                          )}
                        </TD>
                      );
                    })}
                    <TD className="whitespace-nowrap text-xs">
                      {r.startAt && (
                        <div>
                          <span className="font-medium">{formatVN(r.startAt, 'dd/MM/yyyy HH:mm')}</span>
                          {nightLabel(r.startAt) && <div className="text-[10px] text-warning">{nightLabel(r.startAt)}</div>}
                        </div>
                      )}
                      {r.competitionId && <CompetitionBadge competitionId={r.competitionId} />}
                      {r.staffIds.length > 0 && <div className="text-[11px] text-fg-muted">→ {r.staffIds.map((id) => staff.find((s) => s.id === id)?.displayName).join(', ')}</div>}
                    </TD>
                    <TD className="min-w-[220px] text-xs">
                      {r.errors.map((e) => (
                        <div key={e} className="font-medium text-danger">
                          • {e}
                        </div>
                      ))}
                      {r.warnings.map((w) => (
                        <div key={w} className="text-[rgb(180,83,9)] dark:text-warning">
                          • {w}
                        </div>
                      ))}
                    </TD>
                    <TD>
                      <Button size="xs" variant="ghost" onClick={() => toggleSkip(r.index)} title={r.action === 'skip' ? 'Bỏ chọn bỏ qua' : 'Bỏ qua dòng này'}>
                        {r.action === 'skip' ? <Undo2 size={13} /> : <SkipForward size={13} />}
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>

            {(missingCat.participants.length > 0 || missingCat.stages.length > 0 || missingCat.channels.length > 0) && (
              <div className="rounded-md border border-border p-3 text-xs">
                <b>Danh mục sẽ được tạo mới khi xác nhận:</b>
                {missingCat.participants.length > 0 && <div>Đội ({missingCat.participants.length}): {missingCat.participants.join(', ')}</div>}
                {missingCat.stages.length > 0 && <div>Bảng / vòng: {missingCat.stages.join(', ')}</div>}
                {missingCat.channels.length > 0 && <div>Kênh: {missingCat.channels.join(', ')}</div>}
              </div>
            )}

            <div className="flex justify-between">
              <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={() => setStep(2)}>
                Quay lại
              </Button>
              <Button loading={loading} disabled={stats.create + stats.update === 0 || !can('import')} onClick={doImport}>
                Import {stats.create + stats.update} trận
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 4 && result && (
        <Card>
          <CardHeader title="4. Kết quả import" description={result.batch.fileName} />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Trận tạo mới" value={result.created} tone="success" />
              <StatCard label="Cập nhật" value={result.updated} />
              <StatCard label="Bỏ qua" value={result.skipped + result.errors} />
              <StatCard label="Xung đột lịch" value={result.conflicts} tone={result.conflicts ? 'danger' : undefined} />
            </div>
            <div className="text-sm text-fg-muted">
              {result.assignments} phân công ·{TASKS_ENABLED ? ` ${result.tasks} đầu việc ·` : ''} danh mục mới: {result.catalog.participants} đội, {result.catalog.stages} bảng/vòng, {result.catalog.channels} kênh
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => navigate(`/matches?all=1${result.conflicts ? '&filter=conflict' : ''}`)}>Xem lịch thi đấu</Button>
              <Button variant="outline" onClick={reset}>
                Import tiếp
              </Button>
              <Button
                variant="ghost"
                icon={<Undo2 size={14} />}
                onClick={async () => {
                  if (await confirm({ title: 'Hoàn tác lần import này?', danger: true, confirmText: 'Hoàn tác' })) {
                    try {
                      const r = await undoImport(result.batch.id);
                      toast.success('Đã hoàn tác', `Xóa ${r.removedMatches} trận, khôi phục ${r.restored} trận`);
                      reset();
                    } catch (e) {
                      toast.error('Không thể hoàn tác', e instanceof Error ? e.message : String(e));
                    }
                  }
                }}
              >
                Hoàn tác
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      <ImportHistory />
    </div>
  );
}
