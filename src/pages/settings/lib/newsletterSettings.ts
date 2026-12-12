export interface NewsletterSettingsForm {
  defaultSlots: string[];
  durationMin: number;
  shiftMinutes: number;
  /** Main newsletter staff shown as checkboxes in every role. */
  coreStaffIds: string[];
}

export const MAX_CORE_STAFF = 6;

export const DEFAULT_SHIFT_MINUTES = 60;
export const MIN_SHIFT = 15;
export const MAX_SHIFT = 240;

export const MIN_SLOTS = 1;
export const MAX_SLOTS = 6;
export const MIN_DURATION = 15;
export const MAX_DURATION = 240;

const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidSlot = (s: string): boolean => SLOT_RE.test(s);

export const normalizeSlots = (slots: readonly string[]): string[] => [...slots].sort();

export function validateNewsletterSettings(f: NewsletterSettingsForm): { slots?: string; durationMin?: string; shiftMinutes?: string; coreStaff?: string } {
  const e: { slots?: string; durationMin?: string; shiftMinutes?: string; coreStaff?: string } = {};
  if ((f.coreStaffIds?.length ?? 0) > MAX_CORE_STAFF) e.coreStaff = `Tối đa ${MAX_CORE_STAFF} người`;
  if (!Number.isInteger(f.shiftMinutes) || f.shiftMinutes < MIN_SHIFT || f.shiftMinutes > MAX_SHIFT) e.shiftMinutes = `Từ ${MIN_SHIFT} đến ${MAX_SHIFT} phút`;
  if (f.defaultSlots.length < MIN_SLOTS) e.slots = 'Cần ít nhất 1 khung giờ';
  else if (f.defaultSlots.length > MAX_SLOTS) e.slots = `Tối đa ${MAX_SLOTS} khung giờ`;
  else if (f.defaultSlots.some((s) => !isValidSlot(s))) e.slots = 'Giờ phải có dạng HH:mm (24h), ví dụ 07:00';
  else if (new Set(f.defaultSlots).size !== f.defaultSlots.length) e.slots = 'Khung giờ bị trùng';
  if (!Number.isInteger(f.durationMin) || f.durationMin < MIN_DURATION || f.durationMin > MAX_DURATION) e.durationMin = `Từ ${MIN_DURATION} đến ${MAX_DURATION} phút`;
  return e;
}
