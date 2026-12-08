import { COLLECTIONS, HIGHLIGHT_ROLE_DEFS, type CollectionName, type EntityMap } from '@/types';
import { fromLocalInput } from '@/lib/time';
import { DEFAULT_AD_BRANDS, DEFAULT_PRODUCT_CATEGORIES, DEFAULT_SLOT_CATEGORY_MAP } from './ensureProductCatalog';
import { adapter, DEFAULT_SETTINGS, loadAll, SETTINGS_ID, useDbStore } from './store';
import { clearLocalStorage } from './localAdapter';
import { parseUnlSample } from './unlSample';

type Rows = { [C in CollectionName]?: EntityMap[C][] };

const uuid = () => crypto.randomUUID();

/** Build the full demo dataset (pure; new ids each call). */
export function buildSeed(): Rows {
  const now = new Date().toISOString();
  const base = () => ({ id: uuid(), createdAt: now, updatedAt: now });

  const sports = [
    { name: 'Bóng đá', icon: '⚽', eventKind: 'head_to_head' as const, defaultDurationMin: 120 },
    { name: 'Tennis', icon: '🎾', eventKind: 'individual' as const, defaultDurationMin: 180 },
    { name: 'Formula 1', icon: '🏎️', eventKind: 'race' as const, defaultDurationMin: 150 },
  ].map((s, i) => ({ ...base(), ...s, sortOrder: i, isActive: true }));
  const [football, tennis, f1] = sports;

  const broadcastChannels = ['TV360+ 4', 'TV360+ 5', 'TV360+ 6', 'TV360+ 7', 'TV360 Thể Thao'].map((name, i) => ({
    ...base(),
    name,
    code: name.replace(/\s+/g, '').toUpperCase(),
    sortOrder: i,
    isActive: true,
  }));
  const channelByName = new Map(broadcastChannels.map((c) => [c.name, c.id]));
  const ch4to7 = broadcastChannels.slice(0, 4).map((c) => c.id);

  const socialPlatforms = [
    { name: 'Fanpage TV360 Thể Thao', icon: 'facebook' },
    { name: 'YouTube TV360 Thể Thao', icon: 'youtube' },
    { name: 'TikTok TV360 Thể Thao', icon: 'tiktok' },
    { name: 'TikTok TV360 Bóng đá', icon: 'tiktok' },
  ].map((p, i) => ({ ...base(), ...p, pageUrl: '', sortOrder: i, isActive: true }));
  const allPlatforms = socialPlatforms.map((p) => p.id);
  const [fb, yt, tt, ttBd] = allPlatforms;

  const taskTypes = [
    { name: 'Poster trước trận', icon: 'image', color: '#E30613', deadlineAnchor: 'start', deadlineOffsetMin: -60, defaultPlatformIds: [fb] },
    { name: 'Line-up', icon: 'users', color: '#2563EB', deadlineAnchor: 'start', deadlineOffsetMin: -45, defaultPlatformIds: [fb] },
    { name: 'Score Update', icon: 'trophy', color: '#16A34A', deadlineAnchor: 'end', deadlineOffsetMin: 5, defaultPlatformIds: [fb] },
    { name: 'Highlights', icon: 'film', color: '#F59E0B', deadlineAnchor: 'end', deadlineOffsetMin: 30, defaultPlatformIds: [yt, fb] },
    { name: 'Best Moment', icon: 'sparkles', color: '#9333EA', deadlineAnchor: 'end', deadlineOffsetMin: 60, defaultPlatformIds: [tt, ttBd] },
    { name: 'Họp báo', icon: 'mic', color: '#0891B2', deadlineAnchor: 'end', deadlineOffsetMin: 90, defaultPlatformIds: [yt] },
    { name: 'Clip ngắn', icon: 'smartphone', color: '#DB2777', deadlineAnchor: 'end', deadlineOffsetMin: 120, defaultPlatformIds: [tt, ttBd] },
    { name: 'Recap', icon: 'file-text', color: '#6B7280', deadlineAnchor: 'end', deadlineOffsetMin: 180, defaultPlatformIds: [fb, yt] },
  ].map((t, i) => ({ ...base(), ...t, deadlineAnchor: t.deadlineAnchor as 'start' | 'end', sortOrder: i, isActive: true }));
  const tt_ = (name: string) => taskTypes.find((t) => t.name === name)!.id;

  const assignmentRoles = [
    { name: 'Phụ trách chính', code: 'main' as string | undefined, active: true },
    { name: 'Hỗ trợ', code: 'support' as string | undefined, active: true },
    { name: 'Duyệt nội dung', code: undefined as string | undefined, active: true },
    ...HIGHLIGHT_ROLE_DEFS.map((d) => ({ ...d, active: false })), // legacy, inactive since 0010
  ].map(({ active, ...r }, i) => ({ ...base(), ...r, sortOrder: i, isActive: active }));
  const mainRole = assignmentRoles[0].id;

  const compDefs = [
    { name: 'Bundesliga', shortName: 'BUN', sport: football, groupName: 'VĐQG', primaryColor: '#D20515', secondaryColor: '#FFFFFF' },
    { name: 'UEFA Champions League', shortName: 'UCL', sport: football, groupName: 'Các giải Cup châu Âu', primaryColor: '#0E1E5B', secondaryColor: '#C0C0C0' },
    { name: 'UEFA Nations League', shortName: 'UNL', sport: football, groupName: 'Các giải Cup châu Âu', primaryColor: '#00A3E0', secondaryColor: '#0A2240' },
    { name: 'AFC Champions League', shortName: 'ACL', sport: football, groupName: 'Cúp châu Á', primaryColor: '#1B3D8F', secondaryColor: '#F2A900' },
    { name: 'Formula 1', shortName: 'F1', sport: f1, groupName: 'Đua xe', primaryColor: '#FF1801', secondaryColor: '#15151E' },
    { name: 'ATP Tennis', shortName: 'ATP', sport: tennis, groupName: 'Tennis', primaryColor: '#00205B', secondaryColor: '#7AB800' },
  ];
  const competitions = compDefs.map((c, i) => ({
    ...base(),
    sportId: c.sport.id,
    name: c.name,
    shortName: c.shortName,
    groupName: c.groupName,
    logoUrl: '',
    primaryColor: c.primaryColor,
    secondaryColor: c.secondaryColor,
    description: '',
    defaultDurationMin: null,
    defaultChannelIds: c.sport === football ? ch4to7 : [channelByName.get('TV360 Thể Thao')!],
    defaultPlatformIds: c.sport === football ? allPlatforms : [fb, yt, tt],
    licenseStatus: 'active' as const,
    sortOrder: i,
    isActive: true,
  }));
  const unl = competitions.find((c) => c.shortName === 'UNL')!;

  const seasons = competitions.map((c) => ({
    ...base(),
    competitionId: c.id,
    name: '2026/27',
    startDate: '2026-08-01',
    endDate: '2027-07-31',
    isCurrent: true,
  }));
  const unlSeason = seasons.find((s) => s.competitionId === unl.id)!;

  const stages = ['A', 'B', 'C'].flatMap((l, li) =>
    [1, 2, 3, 4].map((n) => ({ ...base(), seasonId: unlSeason.id, name: `${l}${n}`, kind: 'group' as const, sortOrder: li * 4 + n })),
  );
  const stageByName = new Map(stages.map((s) => [s.name, s.id]));

  const taskTemplates = ['Poster trước trận', 'Score Update', 'Highlights', 'Best Moment'].map((n, i) => ({
    ...base(),
    competitionId: unl.id,
    stageId: null,
    taskTypeId: tt_(n),
    isDefaultSelected: true,
    sortOrder: i,
  }));

  const staffDefs: [string, string, string, 'admin' | 'producer'][] = [
    ['Mai Ngọc Long', 'Long', '#E30613', 'admin'],
    ['Ngô Minh Tú', 'Tú', '#2563EB', 'producer'],
    ['Phạm Trung Anh', 'Trung Anh', '#16A34A', 'producer'],
    ['Nguyễn Khánh An', 'An', '#9333EA', 'producer'],
    ['Vũ Minh Hiếu', 'Hiếu', '#F59E0B', 'producer'],
    ['Nguyễn Mạnh Kiên', 'Kiên', '#0891B2', 'producer'],
  ];
  const staff = staffDefs.map(([fullName, displayName, color, systemRole]) => ({
    ...base(),
    authUserId: null,
    fullName,
    displayName,
    email: '',
    phone: '',
    avatarUrl: '',
    color,
    systemRole,
    maxMatchesPerWeek: 8,
    status: 'active' as const,
    preferredCompetitionIds: systemRole === 'producer' ? [unl.id] : [],
  }));
  const staffByName = new Map(staff.map((s) => [s.displayName, s.id]));

  // UNL participants & matches (Appendix B)
  const rows = parseUnlSample();
  const teamNames = [...new Set(rows.flatMap((r) => [r.home, r.away]))];
  const participants = teamNames.map((name) => ({ ...base(), sportId: football.id, name, shortName: '', logoUrl: '', country: name, isActive: true }));
  const teamByName = new Map(participants.map((p) => [p.name, p.id]));

  const matches: EntityMap['matches'][] = [];
  const assignments: EntityMap['assignments'][] = [];
  for (const r of rows) {
    const date = `2026-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;
    const m: EntityMap['matches'] = {
      ...base(),
      competitionId: unl.id,
      seasonId: unlSeason.id,
      stageId: stageByName.get(r.stage) ?? null,
      homeParticipantId: teamByName.get(r.home) ?? null,
      awayParticipantId: teamByName.get(r.away) ?? null,
      title: `${r.home} vs ${r.away}`,
      startAt: fromLocalInput(date, r.time),
      durationMin: football.defaultDurationMin,
      bufferBeforeMin: 0,
      bufferAfterMin: 0,
      channelIds: [channelByName.get(r.channel)!].filter(Boolean),
      platformIds: allPlatforms,
      requiredStaff: 1,
      priority: 'normal',
      status: 'confirmed',
      note: '',
      source: 'seed',
      importBatchId: null,
      createdBy: null,
    };
    matches.push(m);
    const sid = staffByName.get(r.staff);
    if (sid)
      assignments.push({ ...base(), matchId: m.id, staffId: sid, roleId: mainRole, status: 'published', hasConflict: false, conflictDetails: null, overrideReason: null, overriddenBy: null });
  }

  const posterTypes = [
    ['Fact/News', '#2563EB'],
    ['Lịch thi đấu', '#16A34A'],
    ['Trước trận', '#F59E0B'],
    ['Quotes', '#9333EA'],
    ['Content', '#6B7280'],
  ].map(([name, color], i) => ({ ...base(), name, color, active: true, sortOrder: i }));
  const newsletterTypes = [
    ['Bản tin Sáng', '#2563EB'],
    ['Bản tin Chiều', '#DC2626'],
  ].map(([name, color], i) => ({ ...base(), name, color, active: true, sortOrder: i }));

  const adBrands = DEFAULT_AD_BRANDS.map((name, i) => ({ ...base(), name, tvcUrl: null, note: null, isActive: true, sortOrder: i }));
  const productCategories = DEFAULT_PRODUCT_CATEGORIES.map((c, i) => ({ ...base(), ...c, sortOrder: i, isActive: true }));
  const slotCategoryMap = DEFAULT_SLOT_CATEGORY_MAP.map((m) => ({
    ...base(),
    ownerType: m.ownerType,
    slotPrefix: m.slotPrefix,
    categoryId: productCategories.find((c) => c.name === m.category)!.id,
  }));

  const appSettings = [{ id: SETTINGS_ID, createdAt: now, updatedAt: now, ...DEFAULT_SETTINGS }];

  return {
    sports,
    broadcastChannels,
    socialPlatforms,
    taskTypes,
    assignmentRoles,
    competitions,
    seasons,
    stages,
    taskTemplates,
    staff,
    participants,
    matches,
    assignments,
    appSettings,
    posterTypes,
    newsletterTypes,
    adBrands,
    productCategories,
    slotCategoryMap,
  } as Rows;
}

async function writeSeed(rows: Rows) {
  for (const c of COLLECTIONS) {
    const list = rows[c];
    if (list?.length) await adapter.insert(c, list as never);
  }
}

/** Seeds demo data only if the database is empty (no sports and no staff). Returns true if seeded. */
export async function seedIfEmpty(): Promise<boolean> {
  const [sports, staff] = await Promise.all([adapter.list('sports'), adapter.list('staff')]);
  if (sports.length || staff.length) return false;
  await writeSeed(buildSeed());
  return true;
}

/** Wipe ALL data (every collection) and re-seed demo data. Used by Settings → "Khôi phục dữ liệu demo". */
export async function resetAllData(): Promise<void> {
  if (adapter.kind !== 'local')
    // Shared DB: wiping would delete staff (and lock everyone out) and RLS blocks client-side seeding.
    throw new Error('Chế độ Supabase không hỗ trợ khôi phục dữ liệu demo từ ứng dụng. Hãy chạy supabase/seed.sql trong SQL Editor (xem docs/DEPLOY.md).');
  clearLocalStorage();
  await writeSeed(buildSeed());
  await loadAll();
  useDbStore.setState({ ready: true });
}
