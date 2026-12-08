import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/auth';
import { isManagerRole } from '@/auth/permissions';
import { Input } from '@/components/ui';
import { db, useCollection } from '@/data';
import { formatMSS, missingInfo, ownerOf, parseMSS, resolveCategory } from '@/features/products';
import type { MissingField } from '@/features/products';
import type { ContentLink, ProductCategory } from '@/types';

/** auto_fields keys as written by the link-preview Edge Function (snake_case); camelCase also accepted. */
export const AUTO_KEY = { title: ['title'], duration: ['duration_sec', 'durationSec'], date: ['published_at', 'publishedAt'] } as const;
type AutoGroup = keyof typeof AUTO_KEY;

export const MISSING_LABEL: Record<MissingField, string> = { duration: 'thời lượng', date: 'ngày public', image: 'ảnh' };

export const isAutoField = (link: Pick<ContentLink, 'autoFields'>, g: AutoGroup): boolean => AUTO_KEY[g].some((k) => link.autoFields?.includes(k));

/** Category of a link, memoised on the fields that drive it. */
export function useLinkCategory(link?: Pick<ContentLink, 'ownerType' | 'slot' | 'categoryId'>): ProductCategory | null {
  const maps = useCollection('slotCategoryMap');
  const categories = useCollection('productCategories');
  const ownerType = link?.ownerType;
  const slot = link?.slot;
  const categoryId = link?.categoryId;
  return useMemo(
    () => (ownerType && slot !== undefined ? resolveCategory({ ownerType, slot, categoryId: categoryId ?? null }, maps, categories) : null),
    [ownerType, slot, categoryId, maps, categories],
  );
}

export function useMissing(link?: ContentLink): MissingField[] {
  const cat = useLinkCategory(link);
  return useMemo(() => (link?.url?.trim() ? missingInfo(link, cat) : []), [link, cat]);
}

/** Patch removing the edited field (all key spellings) from autoFields. */
export function patchEdited(link: ContentLink, g: AutoGroup, patch: Partial<ContentLink>): Partial<ContentLink> {
  const drop = new Set<string>(AUTO_KEY[g]);
  return { ...patch, autoFields: (link.autoFields ?? []).filter((k) => !drop.has(k)) };
}

const AutoTag = () => <span className="ml-1 rounded bg-bg-muted px-1 text-[10px] font-normal text-fg-muted">tự động</span>;

export function ProductFields({ link, canEdit }: { link: ContentLink; canEdit: boolean }) {
  const { role } = useAuth();
  const staff = useCollection('staff');
  const cat = useLinkCategory(link);
  const [title, setTitle] = useState(link.title ?? '');
  const [dur, setDur] = useState(formatMSS(link.durationSec));
  const [durErr, setDurErr] = useState(false);
  useEffect(() => setTitle(link.title ?? ''), [link.title]);
  useEffect(() => { setDur(formatMSS(link.durationSec)); setDurErr(false); }, [link.durationSec]);

  const [date, setDate] = useState(link.publishedAt ?? '');
  useEffect(() => setDate(link.publishedAt ?? ''), [link.publishedAt]);

  // Latest drafts + link, so an unmount (drawer closed while focused) can still flush unsaved edits.
  const latest = useRef({ link, title, dur });
  latest.current = { link, title, dur };
  useEffect(() => () => {
    const { link: l, title: t, dur: d } = latest.current;
    const tt = t.trim();
    if (tt !== (l.title ?? '')) db.update('contentLinks', l.id, patchEdited(l, 'title', { title: tt || null }));
    const sec = parseMSS(d.trim());
    if (d.trim() && sec != null && sec !== l.durationSec) db.update('contentLinks', l.id, patchEdited(l, 'duration', { durationSec: sec }));
  }, []);
  const owner = ownerOf(link) ?? '';
  const canPickOwner = canEdit && isManagerRole(role);

  const saveTitle = () => {
    const t = title.trim();
    if (t === (link.title ?? '')) return;
    db.update('contentLinks', link.id, patchEdited(link, 'title', { title: t || null }));
  };
  const saveDur = () => {
    const raw = dur.trim();
    if (!raw) {
      if (link.durationSec != null) db.update('contentLinks', link.id, patchEdited(link, 'duration', { durationSec: null }));
      return setDurErr(false);
    }
    const sec = parseMSS(raw);
    if (sec == null) return setDurErr(true);
    setDurErr(false);
    if (sec !== link.durationSec) db.update('contentLinks', link.id, patchEdited(link, 'duration', { durationSec: sec }));
  };
  const saveDate = () => {
    if (date && date !== link.publishedAt) db.update('contentLinks', link.id, patchEdited(link, 'date', { publishedAt: date }));
  };
  const enter = (fn: () => void) => (e: React.KeyboardEvent) => e.key === 'Enter' && fn();

  return (
    <div className="mt-1 flex flex-wrap items-end gap-2 text-xs" data-testid="product-fields">
      <label className="min-w-[10rem] flex-1">
        <span className="text-fg-muted">Tiêu đề{isAutoField(link, 'title') && <AutoTag />}</span>
        <Input aria-label="Tiêu đề" value={title} readOnly={!canEdit} onChange={(e) => setTitle(e.target.value)} onBlur={canEdit ? saveTitle : undefined} onKeyDown={enter(saveTitle)} />
      </label>
      {cat?.isVideo && (
        <label className="w-24">
          <span className="text-fg-muted">Thời lượng{isAutoField(link, 'duration') && <AutoTag />}</span>
          <Input aria-label="Thời lượng" placeholder="m:ss" value={dur} readOnly={!canEdit} aria-invalid={durErr} onChange={(e) => setDur(e.target.value)} onBlur={canEdit ? saveDur : undefined} onKeyDown={enter(saveDur)} />
        </label>
      )}
      <label>
        <span className="text-fg-muted">Ngày public{isAutoField(link, 'date') && <AutoTag />}</span>
        <Input aria-label="Ngày public" type="date" placeholder="dd/mm/yyyy" value={date} readOnly={!canEdit} onChange={(e) => setDate(e.target.value)} onBlur={canEdit ? saveDate : undefined} onKeyDown={enter(saveDate)} />
      </label>
      <label className="w-36">
        <span className="text-fg-muted">Người làm</span>
        <select aria-label="Người làm" className="h-9 w-full rounded border border-border bg-bg px-2 text-sm" value={owner} disabled={!canPickOwner} onChange={(e) => db.update('contentLinks', link.id, { ownerStaffId: e.target.value || null })}>
          <option value="">—</option>
          {staff.filter((s) => s.id === owner || s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}
        </select>
      </label>
    </div>
  );
}
