import type { CollectionName, EntityMap, ID } from '@/types';

/** Collections managed on the catalog page. */
export type CatalogCollection = 'sports' | 'broadcastChannels' | 'socialPlatforms' | 'taskTypes' | 'assignmentRoles' | 'participants' | 'posterTypes' | 'newsletterTypes' | 'adBrands' | 'productCategories' | 'slotCategoryMap';

type Lister = <C extends CollectionName>(c: C) => EntityMap[C][];

export interface UsageInfo {
  total: number;
  /** human readable breakdown, e.g. ["3 giải đấu", "12 trận"] */
  parts: string[];
}

/**
 * Count how many records reference a catalog item. Used to decide between hard delete
 * (unused) and "Ngừng sử dụng" (isActive=false) for referenced items.
 */
export function catalogUsage(c: CatalogCollection | 'staff', id: ID, list: Lister): UsageInfo {
  const counts: [string, number][] = [];
  const add = (label: string, n: number) => n > 0 && counts.push([label, n]);
  switch (c) {
    case 'sports':
      add('giải đấu', list('competitions').filter((x) => x.sportId === id).length);
      add('đội/VĐV', list('participants').filter((x) => x.sportId === id).length);
      break;
    case 'broadcastChannels':
      add('trận', list('matches').filter((x) => x.channelIds?.includes(id)).length);
      add('giải đấu (mặc định)', list('competitions').filter((x) => x.defaultChannelIds?.includes(id)).length);
      break;
    case 'socialPlatforms':
      add('trận', list('matches').filter((x) => x.platformIds?.includes(id)).length);
      add('giải đấu (mặc định)', list('competitions').filter((x) => x.defaultPlatformIds?.includes(id)).length);
      add('loại đầu việc', list('taskTypes').filter((x) => x.defaultPlatformIds?.includes(id)).length);
      add('bài đăng', list('publishingRecords').filter((x) => x.platformId === id).length);
      break;
    case 'taskTypes':
      add('đầu việc', list('tasks').filter((x) => x.taskTypeId === id).length);
      add('mẫu đầu việc', list('taskTemplates').filter((x) => x.taskTypeId === id).length);
      break;
    case 'assignmentRoles':
      add('phân công', list('assignments').filter((x) => x.roleId === id).length);
      break;
    case 'participants':
      add('trận', list('matches').filter((x) => x.homeParticipantId === id || x.awayParticipantId === id).length);
      break;
    case 'posterTypes':
      add('poster', list('posters').filter((x) => x.typeId === id).length);
      break;
    case 'newsletterTypes':
      add('bản tin', list('newsletters').filter((x) => x.typeId === id).length);
      break;
    case 'adBrands':
      add('trận', list('matchAdBrands').filter((x) => x.brandId === id).length);
      add('bản tin', list('newsletterAdBrands').filter((x) => x.brandId === id).length);
      break;
    case 'productCategories':
      add('link sản phẩm', list('contentLinks').filter((x) => x.categoryId === id).length);
      add('ô ghép hạng mục', list('slotCategoryMap').filter((x) => x.categoryId === id).length);
      break;
    case 'slotCategoryMap':
      break;
    case 'staff':
      add('phân công', list('assignments').filter((x) => x.staffId === id).length);
      add('đầu việc', list('tasks').filter((x) => x.assigneeId === id).length);
      add('lịch bận', list('busySlots').filter((x) => x.staffId === id).length);
      add('bài đăng', list('publishingRecords').filter((x) => x.ownerId === id).length);
      add('yêu cầu đổi ca', list('shiftSwapRequests').filter((x) => x.fromStaffId === id || x.toStaffId === id).length);
      break;
  }
  return { total: counts.reduce((s, [, n]) => s + n, 0), parts: counts.map(([l, n]) => `${n} ${l}`) };
}

/** Move item at `index` by `delta` positions; returns new ordered id list. */
export function moveId(ids: ID[], index: number, delta: number): ID[] {
  const to = index + delta;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  const [it] = next.splice(index, 1);
  next.splice(to, 0, it);
  return next;
}

/** Normalized, accent-insensitive comparison key for uniqueness checks. */
export const uniqueKey = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');

/** "Poster: 60 phút trước giờ bắt đầu" style label for task type deadlines. */
export function deadlineLabel(anchor: 'start' | 'end', offsetMin: number): string {
  const abs = Math.abs(offsetMin);
  const amount = abs >= 60 && abs % 60 === 0 ? `${abs / 60} giờ` : `${abs} phút`;
  const ref = anchor === 'start' ? 'giờ bắt đầu' : 'khi kết thúc';
  if (offsetMin === 0) return `Đúng ${ref}`;
  return `${amount} ${offsetMin < 0 ? 'trước' : 'sau'} ${ref}`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** TVC links must be https. */
export const isHttpsUrl = (s: string) => /^https:\/\/[^\s]+$/i.test(s.trim());
export const isUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s.trim());
