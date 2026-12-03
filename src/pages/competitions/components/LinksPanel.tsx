import { useMemo, useState } from 'react';
import { Copy, ExternalLink, Eye, EyeOff, FolderOpen, Info, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { db, useCollection, useLookup } from '@/data';
import { StaffAvatar } from '@/components/shared';
import { Badge, Button, Card, CardHeader, EmptyState, Input, Modal, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatVN } from '@/lib/time';
import { LINK_KIND_LABEL, type Competition, type CompetitionLink, type CompetitionLinkKind } from '@/types';
import { copyText, isDriveUrl, isUrl } from '../lib/helpers';

const KIND_OPTIONS = (Object.keys(LINK_KIND_LABEL) as CompetitionLinkKind[]).map((k) => ({ value: k, label: LINK_KIND_LABEL[k] }));
const KIND_VARIANT: Record<CompetitionLinkKind, 'primary' | 'info' | 'success' | 'warning' | 'default'> = {
  brand_assets: 'primary',
  content_archive: 'info',
  guideline: 'success',
  template: 'warning',
  other: 'default',
};

export function useLinkActions() {
  const toast = useToast();
  return {
    open: (l: CompetitionLink) => {
      const w = window.open(l.url, '_blank', 'noopener,noreferrer');
      if (!w) toast.warning('Trình duyệt đã chặn cửa sổ mới', 'Hãy cho phép pop-up hoặc dùng "Sao chép link".');
    },
    copy: async (l: CompetitionLink) => {
      const ok = await copyText(l.url);
      if (ok) toast.success('Đã sao chép link', l.title);
      else toast.error('Không sao chép được', 'Trình duyệt không cho phép truy cập clipboard.');
    },
  };
}

/** Full CRUD list of competition resource links. */
export function LinksPanel({ competition, canEdit, compact }: { competition: Competition; canEdit: boolean; compact?: boolean }) {
  const all = useCollection('competitionLinks');
  const seasons = useCollection('seasons');
  const seasonById = useLookup('seasons');
  const toast = useToast();
  const confirm = useConfirm();
  const actions = useLinkActions();
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<CompetitionLink | 'new' | null>(null);

  const links = useMemo(
    () =>
      all
        .filter((l) => l.competitionId === competition.id)
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title, 'vi')),
    [all, competition.id],
  );
  const visible = links.filter((l) => showHidden || l.isActive);
  const hidden = links.length - links.filter((l) => l.isActive).length;
  const compSeasons = seasons.filter((s) => s.competitionId === competition.id).sort((a, b) => b.startDate.localeCompare(a.startDate));

  const toggle = (l: CompetitionLink) => {
    db.update('competitionLinks', l.id, { isActive: !l.isActive, updatedBy: db.actorId() }, { action: l.isActive ? 'hide' : 'show' });
    toast.success(l.isActive ? `Đã ẩn "${l.title}"` : `Đã hiện lại "${l.title}"`);
  };
  const remove = async (l: CompetitionLink) => {
    if (!(await confirm({ title: 'Xóa link?', message: `Xóa vĩnh viễn "${l.title}"? Có thể dùng "Ẩn" nếu chỉ muốn tạm ẩn.`, danger: true, confirmText: 'Xóa' }))) return;
    db.remove('competitionLinks', l.id);
    toast.success('Đã xóa link');
  };

  return (
    <Card className="overflow-hidden" style={{ borderTop: `3px solid ${competition.primaryColor}` }}>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <FolderOpen size={16} style={{ color: competition.primaryColor }} /> Bộ nhận diện & Tài nguyên
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1">
            <Info size={12} /> Quyền truy cập phụ thuộc vào cài đặt chia sẻ trên Google Drive.
          </span>
        }
        actions={
          <>
            {hidden > 0 && (
              <Button size="xs" variant="ghost" icon={showHidden ? <EyeOff size={14} /> : <Eye size={14} />} onClick={() => setShowHidden((v) => !v)}>
                {showHidden ? 'Ẩn link đã ẩn' : `Hiện link đã ẩn (${hidden})`}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" icon={<Plus size={14} />} onClick={() => setEditing('new')}>
                Thêm link
              </Button>
            )}
          </>
        }
      />
      <div className="p-4">
        {visible.length === 0 ? (
          <EmptyState
            icon={<FolderOpen size={28} strokeWidth={1.5} />}
            title="Chưa có link tài nguyên"
            description="Thêm link Google Drive cho Brand Assets, Kho sản phẩm, Brand Guideline, Template…"
            action={
              canEdit ? (
                <Button size="sm" icon={<Plus size={14} />} onClick={() => setEditing('new')}>
                  Thêm link
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className={cn('grid gap-3', compact ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1 lg:grid-cols-2')}>
            {visible.map((l) => {
              const season = l.seasonId ? seasonById.get(l.seasonId) : null;
              return (
                <div key={l.id} className={cn('flex flex-col gap-2 rounded-lg border border-border p-3', !l.isActive && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={KIND_VARIANT[l.kind]}>{LINK_KIND_LABEL[l.kind]}</Badge>
                        {season && <Badge variant="outline">Mùa {season.name}</Badge>}
                        {!l.isActive && <Badge variant="outline">Đã ẩn</Badge>}
                        {!isDriveUrl(l.url) && (
                          <Badge variant="warning" title="Không phải link Google Drive/Docs">
                            <TriangleAlert size={11} /> Ngoài Drive
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1 font-medium">{l.title}</div>
                      <a href={l.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-primary hover:underline" title={l.url}>
                        {l.url}
                      </a>
                      {l.note && !compact && <p className="mt-1 whitespace-pre-line text-xs text-fg-muted">{l.note}</p>}
                    </div>
                  </div>
                  {!compact && (
                    <div className="flex items-center gap-1.5 text-[11px] text-fg-muted">
                      {l.updatedBy && <StaffAvatar staffId={l.updatedBy} size="xs" showName />}
                      <span>Cập nhật {formatVN(l.updatedAt)}</span>
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap gap-1.5">
                    <Button size="xs" icon={<ExternalLink size={13} />} onClick={() => actions.open(l)}>
                      Mở Google Drive
                    </Button>
                    <Button size="xs" variant="outline" icon={<Copy size={13} />} onClick={() => void actions.copy(l)}>
                      Sao chép link
                    </Button>
                    {canEdit && (
                      <>
                        <Button size="xs" variant="ghost" icon={<Pencil size={13} />} onClick={() => setEditing(l)}>
                          Sửa
                        </Button>
                        <Button size="xs" variant="ghost" icon={l.isActive ? <EyeOff size={13} /> : <Eye size={13} />} onClick={() => toggle(l)}>
                          {l.isActive ? 'Ẩn' : 'Hiện'}
                        </Button>
                        {!l.isActive && (
                          <Button size="xs" variant="ghost" className="text-danger" icon={<Trash2 size={13} />} onClick={() => void remove(l)}>
                            Xóa
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {editing && (
        <LinkModal
          competition={competition}
          link={editing === 'new' ? null : editing}
          seasonOptions={compSeasons.map((s) => ({ value: s.id, label: `${s.name}${s.isCurrent ? ' (hiện tại)' : ''}` }))}
          onClose={() => setEditing(null)}
          onSaved={(isNew) => {
            toast.success(isNew ? 'Đã thêm link' : 'Đã cập nhật link');
            setEditing(null);
          }}
        />
      )}
    </Card>
  );
}

function LinkModal({
  competition,
  link,
  seasonOptions,
  onClose,
  onSaved,
}: {
  competition: Competition;
  link: CompetitionLink | null;
  seasonOptions: { value: string; label: string }[];
  onClose: () => void;
  onSaved: (isNew: boolean) => void;
}) {
  const [title, setTitle] = useState(link?.title ?? '');
  const [kind, setKind] = useState<CompetitionLinkKind>(link?.kind ?? 'brand_assets');
  const [url, setUrl] = useState(link?.url ?? '');
  const [seasonId, setSeasonId] = useState(link?.seasonId ?? '');
  const [note, setNote] = useState(link?.note ?? '');
  const [err, setErr] = useState<{ title?: string; url?: string }>({});

  const save = () => {
    const e: typeof err = {};
    if (!title.trim()) e.title = 'Vui lòng nhập tiêu đề';
    if (!url.trim()) e.url = 'Vui lòng nhập URL';
    else if (!isUrl(url)) e.url = 'URL không hợp lệ (cần bắt đầu bằng http:// hoặc https://)';
    setErr(e);
    if (Object.keys(e).length) return;
    const payload = { title: title.trim(), kind, url: url.trim(), seasonId: seasonId || null, note: note.trim(), updatedBy: db.actorId() };
    if (link) db.update('competitionLinks', link.id, payload);
    else db.insert('competitionLinks', { ...payload, competitionId: competition.id, isActive: true });
    onSaved(!link);
  };

  const warn = isUrl(url) && !isDriveUrl(url);
  return (
    <Modal
      open
      onClose={onClose}
      title={link ? 'Sửa link tài nguyên' : 'Thêm link tài nguyên'}
      description={competition.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>{link ? 'Lưu' : 'Thêm'}</Button>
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
        <Input label="Tiêu đề" required value={title} error={err.title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Brand Assets UNL 2026/27" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label="Loại" value={kind} options={KIND_OPTIONS} onChange={(e) => setKind(e.target.value as CompetitionLinkKind)} />
          <Select label="Mùa giải áp dụng" value={seasonId} placeholder="Tất cả mùa giải" options={seasonOptions} onChange={(e) => setSeasonId(e.target.value)} />
        </div>
        <Input
          label="URL"
          required
          type="url"
          value={url}
          error={err.url}
          onChange={(e) => {
            setUrl(e.target.value);
            setErr((x) => ({ ...x, url: undefined }));
          }}
          placeholder="https://drive.google.com/drive/folders/…"
        />
        {warn && (
          <p className="-mt-1 flex items-center gap-1 rounded-md bg-warning-soft px-2 py-1.5 text-xs">
            <TriangleAlert size={13} className="text-warning" /> Link không thuộc drive.google.com / docs.google.com — vẫn có thể lưu.
          </p>
        )}
        <Textarea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-xs text-fg-muted">Lưu ý: quyền truy cập phụ thuộc cài đặt chia sẻ trên Google Drive.</p>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
