import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Ban, CheckCircle2, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { db, useCollection } from '@/data';
import { useAuth } from '@/auth';
import { normalizeVN, SearchInput, FilterBar } from '@/components/shared';
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  Menu,
  Modal,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  useConfirm,
  useToast,
  type SelectOption,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import type { ID, NewEntity } from '@/types';
import { catalogUsage, isHttpsUrl, isUrl, moveId, uniqueKey, type CatalogCollection } from '../lib/usage';

export type FieldType = 'text' | 'number' | 'textarea' | 'select' | 'color' | 'url' | 'multiselect' | 'image' | 'checkbox';

type Row = Record<string, unknown> & { id: ID; sortOrder?: number };

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  options?: SelectOption[];
  min?: number;
  max?: number;
  /** values must be unique (accent/case-insensitive) within the collection */
  unique?: boolean;
  /** only https:// accepted (url fields) */
  httpsOnly?: boolean;
  /** occupy the full row in the 2-col form grid */
  full?: boolean;
  /** custom validation; return error message */
  validate?: (value: unknown, draft: Record<string, unknown>) => string | undefined;
}

export interface ColumnDef {
  key: string;
  label: string;
  render: (row: Row) => ReactNode;
  className?: string;
}

export interface CatalogConfig {
  collection: CatalogCollection;
  /** "môn thể thao" – used in titles / messages */
  singular: string;
  fields: FieldDef[];
  columns: ColumnDef[];
  /** keys to search in (string fields) */
  searchKeys: string[];
  /** default values for new records (without sortOrder/isActive) */
  defaults: () => Record<string, unknown>;
  /** name of the boolean active flag on the entity (default 'isActive') */
  activeKey?: string;
  /** has manual ordering (sortOrder) */
  sortable: boolean;
  /** optional single-select filter by a field */
  filter?: { key: string; label: string; options: SelectOption[] };
  /** managers (not only admins) may edit this catalog */
  managerEditable?: boolean;
  /** entity has no active flag (hide status UI) */
  noActive?: boolean;
  /** extra description above table */
  description?: ReactNode;
}

const STATUS_OPTIONS: SelectOption[] = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'active', label: 'Đang sử dụng' },
  { value: 'inactive', label: 'Ngừng sử dụng' },
];

/** Generic CRUD table driven by field/column configuration. */
export function CatalogTable({ config }: { config: CatalogConfig }) {
  const { collection, singular, sortable } = config;
  const activeKey = config.activeKey ?? 'isActive';
  const isOn = (r: Row) => !!r[activeKey];
  const rows = useCollection(collection) as unknown as Row[];
  const { can } = useAuth();
  const canEdit = can('manageCatalog') || (!!config.managerEditable && can('manageCompetition'));
  const noActive = !!config.noActive;
  const toast = useToast();
  const confirm = useConfirm();

  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [filterVal, setFilterVal] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);

  const ordered = useMemo(
    () =>
      [...rows].sort((a, b) =>
        sortable ? (a.sortOrder ?? 0) - (b.sortOrder ?? 0) : String(a.name ?? '').localeCompare(String(b.name ?? ''), 'vi'),
      ),
    [rows, sortable],
  );

  const visible = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return ordered.filter((r) => {
      if (status === 'active' && !isOn(r)) return false;
      if (status === 'inactive' && isOn(r)) return false;
      if (config.filter && filterVal && r[config.filter.key] !== filterVal) return false;
      if (nq && !config.searchKeys.some((k) => normalizeVN(String(r[k] ?? '')).includes(nq))) return false;
      return true;
    });
  }, [ordered, q, status, filterVal, config]);

  const filtered = !!q.trim() || status !== 'all' || !!filterVal;

  const move = (id: ID, delta: number) => {
    const ids = ordered.map((r) => r.id);
    const next = moveId(ids, ids.indexOf(id), delta);
    next.forEach((rid, i) => {
      const r = ordered.find((x) => x.id === rid);
      if (r && r.sortOrder !== i) db.update(collection, rid, { sortOrder: i } as never, { action: 'reorder' });
    });
  };

  const toggle = (r: Row) => {
    db.update(collection, r.id, { [activeKey]: !isOn(r) } as never, { action: isOn(r) ? 'deactivate' : 'activate' });
    toast.success(isOn(r) ? `Đã ngừng sử dụng "${r.name}"` : `Đã kích hoạt lại "${r.name}"`);
  };

  const remove = async (r: Row) => {
    const usage = catalogUsage(collection, r.id, db.list);
    if (usage.total > 0) {
      const ok = await confirm({
        title: `Không thể xóa ${singular}`,
        message: (
          <>
            <b>{String(r.name ?? singular)}</b> đang được sử dụng bởi {usage.parts.join(', ')}. Bạn có thể chuyển sang <b>Ngừng sử dụng</b> để ẩn khỏi các lựa
            chọn mới mà vẫn giữ dữ liệu cũ.
          </>
        ),
        confirmText: isOn(r) ? 'Ngừng sử dụng' : 'Đóng',
      });
      if (ok && isOn(r)) toggle(r);
      return;
    }
    const ok = await confirm({
      title: `Xóa ${singular}?`,
      message: `"${String(r.name ?? singular)}" chưa được sử dụng ở đâu. Thao tác này không thể hoàn tác.`,
      danger: true,
      confirmText: 'Xóa vĩnh viễn',
    });
    if (!ok) return;
    db.remove(collection, r.id);
    toast.success(`Đã xóa "${String(r.name ?? singular)}"`);
  };

  return (
    <div>
      {config.description && <div className="mb-3 text-sm text-fg-muted">{config.description}</div>}
      <FilterBar
        actions={
          canEdit && (
            <Button icon={<Plus size={16} />} onClick={() => setEditing('new')}>
              Thêm {singular}
            </Button>
          )
        }
      >
        <SearchInput value={q} onChange={setQ} placeholder={`Tìm ${singular}…`} className="min-w-[220px]" />
        {config.filter && (
          <Select
            value={filterVal}
            onChange={(e) => setFilterVal(e.target.value)}
            options={config.filter.options}
            placeholder={`Tất cả ${config.filter.label.toLowerCase()}`}
          />
        )}
        {!noActive && <Select value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />}
      </FilterBar>

      {visible.length === 0 ? (
        <EmptyState
          title={rows.length ? 'Không tìm thấy kết quả phù hợp' : `Chưa có ${singular} nào`}
          description={rows.length ? 'Thử đổi từ khóa hoặc bộ lọc.' : canEdit ? `Bấm "Thêm ${singular}" để tạo mới.` : undefined}
        />
      ) : (
        <Table>
          <THead>
            <TR>
              {sortable && <TH className="w-20">Thứ tự</TH>}
              {config.columns.map((c) => (
                <TH key={c.key} className={c.className}>
                  {c.label}
                </TH>
              ))}
              {!noActive && <TH className="w-32">Trạng thái</TH>}
              {canEdit && <TH className="w-24 text-right">Thao tác</TH>}
            </TR>
          </THead>
          <TBody>
            {visible.map((r) => {
              const idx = ordered.indexOf(r);
              return (
                <TR key={r.id} className={cn(!isOn(r) && 'opacity-60')}>
                  {sortable && (
                    <TD>
                      <div className="flex items-center gap-0.5">
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-label="Lên"
                          disabled={!canEdit || filtered || idx === 0}
                          onClick={() => move(r.id, -1)}
                          title={filtered ? 'Xóa bộ lọc để sắp xếp' : 'Di chuyển lên'}
                        >
                          <ArrowUp size={14} />
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-label="Xuống"
                          disabled={!canEdit || filtered || idx === ordered.length - 1}
                          onClick={() => move(r.id, 1)}
                          title={filtered ? 'Xóa bộ lọc để sắp xếp' : 'Di chuyển xuống'}
                        >
                          <ArrowDown size={14} />
                        </Button>
                      </div>
                    </TD>
                  )}
                  {config.columns.map((c) => (
                    <TD key={c.key} className={c.className}>
                      {c.render(r)}
                    </TD>
                  ))}
                  {!noActive && <TD>{isOn(r) ? <Badge variant="success" dot>Đang sử dụng</Badge> : <Badge variant="outline">Ngừng sử dụng</Badge>}</TD>}
                  {canEdit && (
                    <TD className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="xs" variant="ghost" aria-label="Sửa" onClick={() => setEditing(r)}>
                          <Pencil size={14} />
                        </Button>
                        <Menu
                          trigger={
                            <Button size="xs" variant="ghost" aria-label="Thêm thao tác">
                              <MoreHorizontal size={14} />
                            </Button>
                          }
                          items={[
                            ...(noActive
                              ? []
                              : [
                                  isOn(r)
                                    ? { label: 'Ngừng sử dụng', icon: <Ban size={14} />, onClick: () => toggle(r) }
                                    : { label: 'Kích hoạt lại', icon: <CheckCircle2 size={14} />, onClick: () => toggle(r) },
                                  'divider' as const,
                                ]),
                            { label: 'Xóa', icon: <Trash2 size={14} />, danger: true, onClick: () => void remove(r) },
                          ]}
                        />
                      </div>
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {sortable && filtered && visible.length > 0 && (
        <p className="mt-2 text-xs text-fg-muted">Đang lọc — xóa bộ lọc/tìm kiếm để thay đổi thứ tự.</p>
      )}
      <div className="mt-2 text-xs text-fg-muted">
        Hiển thị {visible.length}/{rows.length} {singular}
      </div>

      {editing && (
        <CatalogForm
          config={config}
          row={editing === 'new' ? null : editing}
          allRows={rows}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            toast.success(isNew ? `Đã thêm "${name}"` : `Đã cập nhật "${name}"`);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function CatalogForm({
  config,
  row,
  allRows,
  onClose,
  onSaved,
}: {
  config: CatalogConfig;
  row: Row | null;
  allRows: Row[];
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>(() => (row ? { ...row } : config.noActive ? config.defaults() : { ...config.defaults(), [config.activeKey ?? 'isActive']: true }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, v: unknown) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    for (const f of config.fields) {
      const v = draft[f.key];
      const empty = v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
      if (f.required && empty) {
        errs[f.key] = `Vui lòng nhập ${f.label.toLowerCase()}`;
        continue;
      }
      if (f.type === 'number' && !empty) {
        const n = Number(v);
        if (!Number.isFinite(n)) errs[f.key] = 'Giá trị phải là số';
        else if (f.min !== undefined && n < f.min) errs[f.key] = `Tối thiểu ${f.min}`;
        else if (f.max !== undefined && n > f.max) errs[f.key] = `Tối đa ${f.max}`;
      }
      if ((f.type === 'url' || f.type === 'image') && !empty && !isUrl(String(v))) errs[f.key] = 'URL không hợp lệ (cần bắt đầu bằng http:// hoặc https://)';
      if (f.type === 'url' && f.httpsOnly && !empty && !isHttpsUrl(String(v))) errs[f.key] = 'Link TVC phải bắt đầu bằng https://';
      if (f.type === 'color' && !empty && !/^#[0-9a-fA-F]{6}$/.test(String(v))) errs[f.key] = 'Mã màu dạng #RRGGBB';
      if (f.unique && !empty) {
        const key = uniqueKey(String(v));
        const dup = allRows.find((r) => r.id !== row?.id && uniqueKey(String(r[f.key] ?? '')) === key);
        if (dup) errs[f.key] = `${f.label} đã tồn tại`;
      }
      const custom = f.validate?.(v, draft);
      if (custom) errs[f.key] = custom;
    }
    setErrors(errs);
    return Object.values(errs).every((e) => !e);
  };

  const save = () => {
    if (!validate()) return;
    const payload: Record<string, unknown> = {};
    for (const f of config.fields) {
      let v = draft[f.key];
      if (typeof v === 'string') v = v.trim();
      if (f.type === 'number') v = v === '' || v === undefined || v === null ? 0 : Number(v);
      if (f.httpsOnly && v === '') v = null;
      payload[f.key] = v;
    }
    const activeKey = config.activeKey ?? 'isActive';
    if (!config.noActive) payload[activeKey] = draft[activeKey] !== false;
    if (row) {
      db.update(config.collection, row.id, payload as never);
    } else {
      if (config.sortable) payload.sortOrder = allRows.reduce((m, r) => Math.max(m, (r.sortOrder ?? 0) + 1), 0);
      db.insert(config.collection, payload as unknown as NewEntity<typeof config.collection>);
    }
    onSaved(String(payload.name ?? ''), !row);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={row ? `Sửa ${config.singular}` : `Thêm ${config.singular}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>{row ? 'Lưu thay đổi' : 'Thêm mới'}</Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {config.fields.map((f) => (
          <div key={f.key} className={cn((f.full || f.type === 'textarea' || f.type === 'multiselect') && 'sm:col-span-2')}>
            <FieldControl field={f} value={draft[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)} />
          </div>
        ))}
        {!config.noActive && (
        <div className="sm:col-span-2">
          <Checkbox
            label="Đang sử dụng"
            description="Bỏ chọn để ẩn khỏi các lựa chọn mới (dữ liệu cũ vẫn giữ nguyên)."
            checked={draft[config.activeKey ?? 'isActive'] !== false}
            onChange={(e) => set(config.activeKey ?? 'isActive', e.target.checked)}
          />
        </div>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function FieldControl({ field: f, value, error, onChange }: { field: FieldDef; value: unknown; error?: string; onChange: (v: unknown) => void }) {
  const common = { label: f.label, hint: f.hint, error, required: f.required, placeholder: f.placeholder };
  switch (f.type) {
    case 'checkbox':
      return <Checkbox label={f.label} checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
    case 'textarea':
      return <Textarea {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
      return (
        <Input {...common} type="number" min={f.min} max={f.max} value={value === undefined || value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value)} />
      );
    case 'select':
      return <Select {...common} value={String(value ?? '')} options={f.options} placeholder={f.placeholder ?? '— Chọn —'} onChange={(e) => onChange(e.target.value)} />;
    case 'color':
      return (
        <div className="flex items-end gap-2">
          <input
            type="color"
            aria-label={f.label}
            value={/^#[0-9a-fA-F]{6}$/.test(String(value ?? '')) ? String(value) : '#000000'}
            onChange={(e) => onChange(e.target.value)}
            className="h-9 w-12 shrink-0 cursor-pointer rounded border border-border bg-surface p-0.5"
          />
          <Input {...common} wrapperClassName="flex-1" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    case 'multiselect': {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">{f.label}</span>
          <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-border p-2">
            {f.options?.length ? (
              f.options.map((o) => (
                <Checkbox
                  key={o.value}
                  label={o.label}
                  checked={arr.includes(o.value)}
                  onChange={(e) => onChange(e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value))}
                />
              ))
            ) : (
              <span className="text-xs text-fg-muted">Chưa có lựa chọn</span>
            )}
          </div>
          {error ? <p className="text-xs text-danger">{error}</p> : f.hint ? <p className="text-xs text-fg-muted">{f.hint}</p> : null}
        </div>
      );
    }
    case 'image': {
      const url = String(value ?? '');
      return (
        <div className="flex items-end gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded border border-border bg-bg-muted">
            {url && isUrl(url) ? <img src={url} alt="" className="h-full w-full object-contain" /> : <span className="text-[10px] text-fg-muted">Logo</span>}
          </div>
          <Input {...common} wrapperClassName="flex-1" type="url" value={url} onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    }
    default:
      return <Input {...common} type={f.type === 'url' ? 'url' : 'text'} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
  }
}
