/** 125 -> '2:05'; >= 1h -> 'h:mm:ss'. Empty string for null/invalid. */
export function formatMSS(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '';
  const t = Math.round(sec);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** 'm:ss' | 'mm:ss' | 'h:mm:ss' -> seconds; null when invalid. */
export function parseMSS(text: string): number | null {
  const m = /^(?:(\d{1,3}):)?(\d{1,3}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const sec = Number(m[3]);
  if (sec > 59) return null;
  const mid = Number(m[2]);
  if (m[1] !== undefined) return mid > 59 ? null : Number(m[1]) * 3600 + mid * 60 + sec;
  return mid * 60 + sec;
}
