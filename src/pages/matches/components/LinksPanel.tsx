import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, AtSign, ExternalLink, Facebook, Globe, ImagePlus, Instagram, Music2, RefreshCw, Youtube } from 'lucide-react';
import { useAuth } from '@/auth';
import { Button, Input, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import type { ContentLink, ContentLinkOwnerType, ContentLinkPlatform, ID } from '@/types';
import { detectPlatform } from '@/features/highlights';
import { isThumbStale, useAutoThumb } from '@/features/thumbnails';
import { LINK_THUMB_BUCKET, uploadImage } from '@/lib/imageUpload';

export interface LinkSlotDef {
  slot: string;
  label: string;
  /** platform this slot expects; null/undefined = any */
  expected?: ContentLinkPlatform | null;
}

export interface LinksPanelProps {
  ownerType: ContentLinkOwnerType;
  ownerId: ID;
  slots: readonly LinkSlotDef[];
  title?: string;
  /** Links already filtered for this owner. When omitted the panel filters the whole collection itself. */
  links?: ContentLink[];
}

export const ownerKey = (ownerType: ContentLinkOwnerType, ownerId: ID) => `${ownerType}:${ownerId}`;

export function groupLinksByOwner(links: readonly ContentLink[]): Map<string, ContentLink[]> {
  const m = new Map<string, ContentLink[]>();
  for (const l of links) {
    const k = ownerKey(l.ownerType, l.ownerId);
    const arr = m.get(k);
    if (arr) arr.push(l);
    else m.set(k, [l]);
  }
  return m;
}

const RETRY_DELAY_MS = 1500;

const PLATFORM_LABEL: Record<ContentLinkPlatform, string> = {
  facebook: 'Facebook',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  threads: 'Threads',
  other: 'Khác',
};

const PLATFORM_ICON = { facebook: Facebook, youtube: Youtube, tiktok: Music2, instagram: Instagram, threads: AtSign, other: Globe } as const;

/** Returns an error message, or null when the url is a valid https URL. */
export function validateHttpsUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || !u.hostname) return 'Link phải bắt đầu bằng https://';
    return null;
  } catch {
    return 'Link không hợp lệ (cần dạng https://...)';
  }
}

function Thumb({ link }: { link?: ContentLink }) {
  const Icon = PLATFORM_ICON[link?.platform ?? 'other'];
  return (
    <div className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-border bg-bg-muted text-fg-muted" data-testid="link-thumb">
      {link?.thumbnailUrl && !validateHttpsUrl(link.thumbnailUrl) ? <img src={link.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <Icon size={16} aria-hidden />}
    </div>
  );
}

function SlotRow({ def, link, ownerType, ownerId, canEdit }: { def: LinkSlotDef; link?: ContentLink; ownerType: ContentLinkOwnerType; ownerId: ID; canEdit: boolean }) {
  const toast = useToast();
  const saved = link?.url ?? '';
  const savedUnsafe = !!saved && validateHttpsUrl(saved) !== null;
  const [value, setValue] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(saved), [saved]);
  const auto = useAutoThumb();
  const fetchWithRetry = async (l: ContentLink) => {
    await auto.run(l);
    // The insert persists in the background; the Edge Function may not find the row yet. Retry once.
    if (!db.get('contentLinks', l.id)?.fetchError) return;
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    const cur = db.get('contentLinks', l.id);
    if (cur && cur.thumbSource !== 'manual') await auto.run(cur, true);
  };
  const fileRef = useRef<HTMLInputElement>(null);

  const commit = () => {
    const url = value.trim();
    if (url === saved) return setError(null);
    if (!url) {
      if (link) db.remove('contentLinks', link.id);
      setError(null);
      return;
    }
    const err = validateHttpsUrl(url);
    if (err) return setError(err);
    setError(null);
    const platform = detectPlatform(url);
    let created: ContentLink | undefined;
    if (link) {
      const manual = link.thumbSource === 'manual';
      created = db.update('contentLinks', link.id, manual ? { url, platform } : { url, platform, thumbnailUrl: null, thumbSource: null, fetchedAt: null, fetchError: null });
    } else {
      created = db.insert('contentLinks', { ownerType, ownerId, slot: def.slot, url, platform, createdBy: db.actorId() });
    }
    toast.success('Đã lưu link');
    if (created) void fetchWithRetry(created);
  };

  const setManualThumb = async (file: File | null | undefined) => {
    if (!file || !link) return;
    try {
      const thumbnailUrl = await uploadImage(file, 'manual', link.id, LINK_THUMB_BUCKET);
      db.update('contentLinks', link.id, { thumbnailUrl, thumbSource: 'manual', fetchedAt: new Date().toISOString(), fetchError: null });
      toast.success('Đã cập nhật ảnh');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được ảnh');
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!canEdit || !link) return;
    const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (file) {
      e.preventDefault();
      void setManualThumb(file);
    }
  };

  const shownUrl = canEdit ? value : saved;
  const platform = shownUrl.trim() && !validateHttpsUrl(shownUrl) ? detectPlatform(shownUrl) : null;
  const mismatch = !!platform && !!def.expected && platform !== def.expected;
  const needsRefresh = !!link && link.thumbSource !== 'manual' && (!!link.fetchError || isThumbStale(link));

  return (
    <div className="flex items-start gap-2" onPaste={onPaste}>
      <Thumb link={link} />
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex items-center gap-2 text-xs">
          <label htmlFor={`link-${def.slot}`} className="font-medium">{def.label}</label>
          {platform && <span className="text-fg-muted">{PLATFORM_LABEL[platform]}</span>}
        </div>
        <Input
          id={`link-${def.slot}`}
          aria-label={def.label}
          value={shownUrl}
          readOnly={!canEdit}
          placeholder={canEdit ? 'https://...' : '—'}
          onChange={(e) => setValue(e.target.value)}
          onBlur={canEdit ? commit : undefined}
          onKeyDown={(e) => e.key === 'Enter' && canEdit && commit()}
        />
        {error && <div role="alert" className="mt-0.5 text-xs text-danger">{error}</div>}
        {link?.fetchError && <div role="status" className="mt-0.5 text-xs text-danger">Lỗi ảnh xem trước: {link.fetchError}</div>}
        {canEdit && link && saved && (
          <div className="mt-1 flex items-center gap-1">
            {needsRefresh && (
              <Button variant="ghost" size="xs" type="button" disabled={auto.busy} onClick={() => void auto.run(link, true)}>
                <RefreshCw size={12} /> Làm mới
              </Button>
            )}
            <Button variant="ghost" size="xs" type="button" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={12} /> Tải ảnh
            </Button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="thumb-file" onChange={(e) => { void setManualThumb(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}
        {mismatch && !error && (
          <div role="status" className="mt-0.5 flex items-center gap-1 text-xs text-warning">
            <AlertTriangle size={12} /> Link {PLATFORM_LABEL[platform]} nhưng ô này cần {PLATFORM_LABEL[def.expected!]}
          </div>
        )}
      </div>
      {saved && savedUnsafe && (
        <span role="alert" className="mt-5 flex items-center gap-1 text-xs text-warning" title="Link đã lưu không an toàn nên không thể mở">
          <AlertTriangle size={12} /> Link không hợp lệ
        </span>
      )}
      {saved && !savedUnsafe && (
        <a href={saved} target="_blank" rel="noreferrer" title="Mở link" aria-label={`Mở ${def.label}`} className="mt-5">
          <Button variant="ghost" size="xs" type="button" tabIndex={-1}>
            <ExternalLink size={14} />
          </Button>
        </a>
      )}
    </div>
  );
}

function SelfFilteredPanel(props: LinksPanelProps) {
  const all = useCollection('contentLinks');
  const mine = useMemo(() => all.filter((l) => l.ownerType === props.ownerType && l.ownerId === props.ownerId), [all, props.ownerType, props.ownerId]);
  return <PanelView {...props} links={mine} />;
}

export function LinksPanel(props: LinksPanelProps) {
  return props.links ? <PanelView {...props} links={props.links} /> : <SelfFilteredPanel {...props} />;
}

function PanelView({ ownerType, ownerId, slots, title = 'Link nội dung', links: mine }: LinksPanelProps & { links: ContentLink[] }) {
  const { role } = useAuth();
  const canEdit = !!role && role !== 'viewer';
  const bySlot = new Map(mine.map((l) => [l.slot, l]));
  const done = slots.filter((s) => bySlot.get(s.slot)?.url.trim()).length;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs text-fg-muted">{done}/{slots.length} link</span>
      </div>
      <div className="space-y-2.5">
        {slots.map((def) => (
          <SlotRow key={def.slot} def={def} link={bySlot.get(def.slot)} ownerType={ownerType} ownerId={ownerId} canEdit={canEdit} />
        ))}
      </div>
    </section>
  );
}
