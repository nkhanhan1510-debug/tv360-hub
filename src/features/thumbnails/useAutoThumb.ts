import { useCallback, useState } from 'react';
import type { ContentLink } from '@/types';
import { fetchPreview } from './fetchPreview';

/** Runs fetchPreview with a loading flag; never throws. */
export function useAutoThumb() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (link: ContentLink, force = false) => {
    setBusy(true);
    try {
      return await fetchPreview(link, { force });
    } catch (e) {
      console.error('[thumbnails] fetch failed', e);
      return { manualOnly: false };
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
