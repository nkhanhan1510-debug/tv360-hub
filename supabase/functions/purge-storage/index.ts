// TV360 Sports Content Hub — Edge Function `purge-storage` (Deno)
// POST only, header x-purge-secret. Deletes orphan objects in bucket `link-thumbs` (never other buckets).
// ?dryRun=1 returns candidate names only. See README.md.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const BUCKET = 'link-thumbs';
const BATCH_SIZE = 100;
const MAX_BATCHES = 50;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Constant-time string comparison (hash-free; length difference is folded into the result). */
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** RPC may return string[] (setof text) or {name}[] (table(name text)). */
function toNames(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  return data
    .map((r) => (typeof r === 'string' ? r : (r as { name?: unknown } | null)?.name))
    .filter((n): n is string => typeof n === 'string' && n.length > 0);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const secret = Deno.env.get('PURGE_SECRET');
  const supaUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !supaUrl || !serviceKey) return json(500, { error: 'not configured' });

  if (!safeEqual(req.headers.get('x-purge-secret') ?? '', secret)) return json(401, { error: 'unauthorized' });

  const dryRun = new URL(req.url).searchParams.get('dryRun') === '1';
  const admin = createClient(supaUrl, serviceKey, { auth: { persistSession: false } });

  let deleted = 0;
  let batches = 0;
  const candidates: string[] = [];
  try {
    while (batches < MAX_BATCHES) {
      const { data, error } = await admin.rpc('purge_storage_candidates', {
        p_bucket: BUCKET,
        p_limit: BATCH_SIZE,
      });
      if (error) throw new Error('rpc_failed');
      const names = toNames(data);
      if (names.length === 0) break;
      batches++;
      if (dryRun) {
        // The RPC is not consuming; a dry run can only report the first batch.
        candidates.push(...names);
        break;
      }
      const { data: rmData, error: rmErr } = await admin.storage.from(BUCKET).remove(names);
      if (rmErr) throw new Error('remove_failed');
      const removed = Array.isArray(rmData) ? rmData.length : 0;
      deleted += removed;
      if (removed === 0) break; // nothing removed: avoid re-processing the same candidates
    }
  } catch (e) {
    console.error('purge-storage failed', e instanceof Error ? e.message : 'unknown', { deleted, batches });
    return json(500, { error: 'purge_failed', deleted, batches, dryRun });
  }

  console.log('purge-storage', { deleted, batches, dryRun });
  return json(200, dryRun ? { deleted: 0, batches, dryRun, candidates } : { deleted, batches, dryRun });
});
