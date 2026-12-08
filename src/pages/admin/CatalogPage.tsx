import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth';
import { Badge, PageHeader, Tabs } from '@/components/ui';
import { useCollection, useLookup } from '@/data';
import { isSafeTvcUrl } from '@/features/ads';
import { EVENT_KIND_LABEL, type EventKind } from '@/types';
import { CatalogTable, type CatalogConfig } from './components/CatalogTable';
import { deadlineLabel, uniqueKey, type CatalogCollection } from './lib/usage';

const TAB_LABEL: Record<CatalogCollection, string> = {
  sports: 'Môn thể thao',
  broadcastChannels: 'Kênh phát sóng',
  socialPlatforms: 'Nền tảng Social',
  taskTypes: 'Loại đầu việc',
  assignmentRoles: 'Vai trò ca trực',
  participants: 'Đội / VĐV',
  posterTypes: 'Loại poster',
  newsletterTypes: 'Loại bản tin',
  adBrands: 'Nhãn hàng quảng cáo',
  productCategories: 'Hạng mục sản phẩm',
  slotCategoryMap: 'Ghép ô link → hạng mục',
};
const TAB_ORDER = Object.keys(TAB_LABEL) as CatalogCollection[];
/** Managers (no manageCatalog) only maintain the ad-brand catalog. */
const MANAGER_TABS: CatalogCollection[] = ['adBrands'];

const OWNER_OPTIONS = [
  { value: 'match', label: 'Trận' },
  { value: 'poster', label: 'Poster' },
  { value: 'newsletter', label: 'Bản tin' },
  { value: 'clip', label: 'Clip' },
];

const Muted = ({ children }: { children?: ReactNode }) => <span className="text-fg-muted">{children || '—'}</span>;

/** Poster / newsletter type catalogs share the same shape (name, color, active, sortOrder). */
function typeConfig(collection: 'posterTypes' | 'newsletterTypes', singular: string, placeholder: string): CatalogConfig {
  return {
    collection,
    singular,
    activeKey: 'active',
    sortable: true,
    searchKeys: ['name'],
    defaults: () => ({ name: '', color: '#E30613' }),
    fields: [
      { key: 'name', label: `Tên ${singular}`, type: 'text', required: true, unique: true, full: true, placeholder },
      { key: 'color', label: 'Màu', type: 'color', required: true },
    ],
    columns: [
      {
        key: 'name',
        label: 'Tên',
        render: (r) => (
          <span className="inline-flex items-center gap-2 font-medium">
            {r.color ? <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: String(r.color) }} /> : null}
            {String(r.name)}
          </span>
        ),
      },
    ],
  };
}

export default function CatalogPage() {
  const { can } = useAuth();
  const tabs = useMemo<CatalogCollection[]>(() => (can('manageCatalog') ? TAB_ORDER : MANAGER_TABS), [can]);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as CatalogCollection | null;
  const [tab, setTabState] = useState<CatalogCollection>(tabParam && tabs.includes(tabParam) ? tabParam : tabs[0]);
  const setTab = (t: CatalogCollection) => {
    setTabState(t);
    const p = new URLSearchParams(params);
    p.set('tab', t);
    setParams(p, { replace: true });
  };

  const sports = useCollection('sports');
  const platforms = useCollection('socialPlatforms');
  const channels = useCollection('broadcastChannels');
  const taskTypes = useCollection('taskTypes');
  const roles = useCollection('assignmentRoles');
  const participants = useCollection('participants');
  const posterTypes = useCollection('posterTypes');
  const newsletterTypes = useCollection('newsletterTypes');
  const adBrands = useCollection('adBrands');
  const productCategories = useCollection('productCategories');
  const slotMaps = useCollection('slotCategoryMap');
  const sportById = useLookup('sports');
  const platformById = useLookup('socialPlatforms');

  const counts: Record<CatalogCollection, number> = {
    sports: sports.length,
    broadcastChannels: channels.length,
    socialPlatforms: platforms.length,
    taskTypes: taskTypes.length,
    assignmentRoles: roles.length,
    participants: participants.length,
    posterTypes: posterTypes.length,
    newsletterTypes: newsletterTypes.length,
    adBrands: adBrands.length,
    productCategories: productCategories.length,
    slotCategoryMap: slotMaps.length,
  };

  const configs = useMemo<Record<CatalogCollection, CatalogConfig>>(() => {
    const sportOptions = [...sports]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({ value: s.id, label: `${s.icon ? s.icon + ' ' : ''}${s.name}${s.isActive ? '' : ' (ngừng)'}` }));
    const platformOptions = [...platforms]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((p) => p.isActive)
      .map((p) => ({ value: p.id, label: p.name }));
    const eventKindOptions = (Object.keys(EVENT_KIND_LABEL) as EventKind[]).map((k) => ({ value: k, label: EVENT_KIND_LABEL[k] }));

    const categoryOptions = [...productCategories].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.id, label: c.name }));
    const categoryById = new Map(productCategories.map((c) => [c.id, c]));
    return {
      sports: {
        collection: 'sports',
        singular: 'môn thể thao',
        sortable: true,
        searchKeys: ['name'],
        defaults: () => ({ name: '', icon: '', eventKind: 'head_to_head', defaultDurationMin: 120 }),
        fields: [
          { key: 'name', label: 'Tên môn', type: 'text', required: true, unique: true, placeholder: 'VD: Bóng đá' },
          { key: 'icon', label: 'Icon (emoji)', type: 'text', placeholder: '⚽' },
          { key: 'eventKind', label: 'Loại sự kiện', type: 'select', required: true, options: eventKindOptions },
          { key: 'defaultDurationMin', label: 'Thời lượng trực mặc định (phút)', type: 'number', required: true, min: 1, max: 1440 },
        ],
        columns: [
          {
            key: 'name',
            label: 'Tên môn',
            render: (r) => (
              <span className="font-medium">
                {r.icon ? <span className="mr-1.5">{String(r.icon)}</span> : null}
                {String(r.name)}
              </span>
            ),
          },
          { key: 'eventKind', label: 'Loại sự kiện', render: (r) => EVENT_KIND_LABEL[r.eventKind as EventKind] ?? String(r.eventKind) },
          { key: 'duration', label: 'Thời lượng', render: (r) => `${Number(r.defaultDurationMin)} phút` },
        ],
      },
      broadcastChannels: {
        collection: 'broadcastChannels',
        singular: 'kênh phát sóng',
        sortable: true,
        searchKeys: ['name', 'code', 'note'],
        defaults: () => ({ name: '', code: '', note: '' }),
        fields: [
          { key: 'name', label: 'Tên kênh', type: 'text', required: true, unique: true, placeholder: 'VD: TV360+ 4' },
          { key: 'code', label: 'Mã kênh', type: 'text', placeholder: 'TV360+4' },
          { key: 'note', label: 'Ghi chú', type: 'textarea' },
        ],
        columns: [
          { key: 'name', label: 'Tên kênh', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          { key: 'code', label: 'Mã', render: (r) => <Muted>{String(r.code ?? '')}</Muted> },
          { key: 'note', label: 'Ghi chú', render: (r) => <Muted>{String(r.note ?? '')}</Muted> },
        ],
      },
      socialPlatforms: {
        collection: 'socialPlatforms',
        singular: 'nền tảng',
        sortable: true,
        searchKeys: ['name', 'icon', 'pageUrl'],
        defaults: () => ({ name: '', icon: '', pageUrl: '' }),
        fields: [
          { key: 'name', label: 'Tên trang / nền tảng', type: 'text', required: true, unique: true, placeholder: 'VD: Fanpage TV360 Thể Thao' },
          { key: 'icon', label: 'Icon', type: 'text', placeholder: 'facebook / youtube / tiktok / instagram…' },
          { key: 'pageUrl', label: 'URL trang', type: 'url', full: true, placeholder: 'https://…' },
        ],
        columns: [
          { key: 'name', label: 'Tên', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          { key: 'icon', label: 'Icon', render: (r) => <Muted>{String(r.icon ?? '')}</Muted> },
          {
            key: 'pageUrl',
            label: 'URL trang',
            render: (r) =>
              r.pageUrl ? (
                <a href={String(r.pageUrl)} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">
                  {String(r.pageUrl)}
                </a>
              ) : (
                <Muted />
              ),
          },
        ],
      },
      taskTypes: {
        collection: 'taskTypes',
        singular: 'loại đầu việc',
        sortable: true,
        searchKeys: ['name'],
        description: 'Thời hạn mặc định tính tương đối so với giờ trận: số âm = trước mốc, số dương = sau mốc.',
        defaults: () => ({ name: '', icon: '', color: '#E30613', deadlineAnchor: 'start', deadlineOffsetMin: -60, defaultPlatformIds: [] }),
        fields: [
          { key: 'name', label: 'Tên loại đầu việc', type: 'text', required: true, unique: true, placeholder: 'VD: Poster trước trận' },
          { key: 'icon', label: 'Icon', type: 'text', placeholder: 'image / film / trophy…' },
          { key: 'color', label: 'Màu', type: 'color', required: true },
          {
            key: 'deadlineAnchor',
            label: 'Mốc thời hạn',
            type: 'select',
            required: true,
            options: [
              { value: 'start', label: 'Giờ bắt đầu trận' },
              { value: 'end', label: 'Giờ kết thúc trận' },
            ],
          },
          {
            key: 'deadlineOffsetMin',
            label: 'Lệch so với mốc (phút)',
            type: 'number',
            min: -10080,
            max: 10080,
            hint: 'VD: -60 = 60 phút trước; 30 = 30 phút sau',
          },
          { key: 'defaultPlatformIds', label: 'Nền tảng mặc định', type: 'multiselect', options: platformOptions },
        ],
        columns: [
          {
            key: 'name',
            label: 'Tên',
            render: (r) => (
              <span className="inline-flex items-center gap-2 font-medium">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: String(r.color) }} />
                {String(r.name)}
              </span>
            ),
          },
          {
            key: 'deadline',
            label: 'Thời hạn mặc định',
            render: (r) => deadlineLabel(r.deadlineAnchor as 'start' | 'end', Number(r.deadlineOffsetMin)),
          },
          {
            key: 'platforms',
            label: 'Nền tảng mặc định',
            render: (r) => {
              const ids = (r.defaultPlatformIds as string[]) ?? [];
              if (!ids.length) return <Muted />;
              return (
                <div className="flex flex-wrap gap-1">
                  {ids.map((id) => (
                    <Badge key={id}>{platformById.get(id)?.name ?? '?'}</Badge>
                  ))}
                </div>
              );
            },
          },
        ],
      },
      assignmentRoles: {
        collection: 'assignmentRoles',
        singular: 'vai trò',
        sortable: true,
        searchKeys: ['name'],
        defaults: () => ({ name: '' }),
        fields: [{ key: 'name', label: 'Tên vai trò', type: 'text', required: true, unique: true, full: true, placeholder: 'VD: Trực chính' }],
        columns: [{ key: 'name', label: 'Tên vai trò', render: (r) => <span className="font-medium">{String(r.name)}</span> }],
      },
      participants: {
        collection: 'participants',
        singular: 'đội / VĐV',
        sortable: false,
        searchKeys: ['name', 'shortName', 'country'],
        filter: { key: 'sportId', label: 'Môn', options: sportOptions },
        defaults: () => ({ sportId: sports.find((s) => s.isActive)?.id ?? '', name: '', shortName: '', logoUrl: '', country: '' }),
        fields: [
          { key: 'sportId', label: 'Môn thể thao', type: 'select', required: true, options: sportOptions },
          {
            key: 'name',
            label: 'Tên',
            type: 'text',
            required: true,
            placeholder: 'VD: Việt Nam / Max Verstappen',
            validate: (v, draft) => {
              const key = uniqueKey(String(v ?? ''));
              if (!key) return undefined;
              const dup = participants.find((p) => p.id !== draft.id && p.sportId === draft.sportId && uniqueKey(p.name) === key);
              return dup ? 'Đã có đội/VĐV cùng tên trong môn này' : undefined;
            },
          },
          { key: 'shortName', label: 'Tên viết tắt', type: 'text', placeholder: 'VIE' },
          { key: 'country', label: 'Quốc gia', type: 'text' },
          { key: 'logoUrl', label: 'Logo (URL)', type: 'image', full: true, placeholder: 'https://…' },
        ],
        columns: [
          {
            key: 'name',
            label: 'Tên',
            render: (r) => (
              <span className="inline-flex items-center gap-2 font-medium">
                {r.logoUrl ? (
                  <img src={String(r.logoUrl)} alt="" className="h-6 w-6 rounded object-contain" />
                ) : (
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-bg-muted text-[10px] text-fg-muted">
                    {String(r.name).slice(0, 2).toUpperCase()}
                  </span>
                )}
                {String(r.name)}
              </span>
            ),
          },
          { key: 'shortName', label: 'Viết tắt', render: (r) => <Muted>{String(r.shortName ?? '')}</Muted> },
          {
            key: 'sport',
            label: 'Môn',
            render: (r) => {
              const s = sportById.get(String(r.sportId));
              return s ? `${s.icon ?? ''} ${s.name}` : <Muted />;
            },
          },
          { key: 'country', label: 'Quốc gia', render: (r) => <Muted>{String(r.country ?? '')}</Muted> },
        ],
      },
      posterTypes: typeConfig('posterTypes', 'loại poster', 'VD: Lịch thi đấu'),
      newsletterTypes: typeConfig('newsletterTypes', 'loại bản tin', 'VD: Bản tin sáng'),
      adBrands: {
        collection: 'adBrands',
        singular: 'nhãn hàng quảng cáo',
        sortable: true,
        managerEditable: true,
        searchKeys: ['name', 'note'],
        defaults: () => ({ name: '', tvcUrl: '', note: '' }),
        fields: [
          { key: 'name', label: 'Tên nhãn hàng', type: 'text', required: true, unique: true, full: true },
          { key: 'tvcUrl', label: 'Link TVC (Google Drive)', type: 'url', httpsOnly: true, full: true, placeholder: 'https://drive.google.com/…' },
          { key: 'note', label: 'Ghi chú', type: 'textarea' },
        ],
        columns: [
          { key: 'name', label: 'Tên', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          {
            key: 'tvcUrl',
            label: 'Link TVC',
            render: (r) =>
              isSafeTvcUrl(r.tvcUrl as string | null) ? (
                <a href={String(r.tvcUrl)} target="_blank" rel="noopener noreferrer" className="break-all text-primary hover:underline">
                  Mở TVC
                </a>
              ) : (
                <Muted />
              ),
          },
          { key: 'note', label: 'Ghi chú', render: (r) => <Muted>{String(r.note ?? '')}</Muted> },
        ],
      },
      productCategories: {
        collection: 'productCategories',
        singular: 'hạng mục sản phẩm',
        sortable: true,
        searchKeys: ['name'],
        defaults: () => ({ name: '', isVideo: false }),
        fields: [
          { key: 'name', label: 'Tên hạng mục', type: 'text', required: true, unique: true, full: true },
          { key: 'isVideo', label: 'Là video (cần thời lượng m:ss)', type: 'checkbox' },
        ],
        columns: [
          { key: 'name', label: 'Tên', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          { key: 'isVideo', label: 'Video', render: (r) => (r.isVideo ? <Badge variant="outline">Video</Badge> : <Muted />) },
        ],
      },
      slotCategoryMap: {
        collection: 'slotCategoryMap',
        singular: 'ô ghép hạng mục',
        sortable: false,
        noActive: true,
        searchKeys: ['slotPrefix'],
        description: 'Quy ước: ô link có khóa bắt đầu bằng tiền tố sẽ được tính vào hạng mục. Tiền tố trống = mọi ô của loại đối tượng.',
        defaults: () => ({ ownerType: 'match', slotPrefix: '', categoryId: productCategories[0]?.id ?? '' }),
        fields: [
          { key: 'ownerType', label: 'Loại đối tượng', type: 'select', required: true, options: OWNER_OPTIONS },
          { key: 'slotPrefix', label: 'Tiền tố ô link', type: 'text', placeholder: 'VD: km_ (để trống = mọi ô)' },
          { key: 'categoryId', label: 'Hạng mục', type: 'select', required: true, options: categoryOptions },
        ],
        columns: [
          { key: 'ownerType', label: 'Đối tượng', render: (r) => OWNER_OPTIONS.find((o) => o.value === r.ownerType)?.label ?? String(r.ownerType) },
          { key: 'slotPrefix', label: 'Tiền tố', render: (r) => <Muted>{String(r.slotPrefix ?? '')}</Muted> },
          { key: 'categoryId', label: 'Hạng mục', render: (r) => categoryById.get(String(r.categoryId))?.name ?? <Muted /> },
        ],
      },
    };
  }, [sports, platforms, participants, sportById, platformById, productCategories]);

  return (
    <div>
      <PageHeader
        title="Quản trị danh mục"
        description="Cấu hình môn thể thao, kênh phát sóng, nền tảng, loại đầu việc, vai trò và đội/VĐV. Mục đã được dùng chỉ có thể ngừng sử dụng, không xóa cứng."
      />
      <Tabs className="mb-4" value={tab} onChange={setTab} items={tabs.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts[t] }))} />
      <CatalogTable key={tab} config={configs[tab]} />
    </div>
  );
}
