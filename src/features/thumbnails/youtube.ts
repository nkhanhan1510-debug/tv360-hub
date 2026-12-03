const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const PATH_PREFIXES = ['shorts', 'embed', 'live', 'v'];

/** Extract the 11-char video id from any common YouTube URL form, else null. */
export function youtubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  let candidate: string | null = null;
  if (host === 'youtu.be') {
    candidate = u.pathname.split('/')[1] ?? null;
  } else if (YT_HOSTS.has(host)) {
    const [first, second] = u.pathname.split('/').filter(Boolean);
    if (first === 'watch') candidate = u.searchParams.get('v');
    else if (PATH_PREFIXES.includes(first)) candidate = second ?? null;
  }
  return candidate && ID_RE.test(candidate) ? candidate : null;
}

export const youtubeThumbUrl = (id: string): string => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
