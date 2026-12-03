import { describe, expect, it } from 'vitest';
import { youtubeId, youtubeThumbUrl } from './youtube';

describe('youtubeId', () => {
  const id = 'dQw4w9WgXcQ';
  it.each([
    `https://www.youtube.com/watch?v=${id}&t=10`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}?feature=share`,
    `https://m.youtube.com/watch?v=${id}`,
  ])('extracts id from %s', (url) => {
    expect(youtubeId(url)).toBe(id);
  });
  it('returns null for non-YouTube or malformed', () => {
    expect(youtubeId('https://facebook.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(youtubeId('https://www.youtube.com/@channel')).toBeNull();
    expect(youtubeId('not a url')).toBeNull();
  });
  it('builds thumbnail url', () => {
    expect(youtubeThumbUrl(id)).toBe(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  });
});
