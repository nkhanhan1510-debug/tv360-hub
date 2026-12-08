// TV360 Sports Content Hub — Edge Function `purge-storage` (Deno)
// POST only, secret via header x-purge-secret or JSON body {"secret"}. Deletes orphan objects in bucket `link-thumbs` (never other buckets).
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

  const url = new URL(req.url);
  const headerRaw = req.headers.get('x-purge-secret');
  const headerSecret = (headerRaw ?? '').trim();
  let bodySecret = '';
  if ((req.headers.get('content-type') ?? '').toLowerCase().includes('json')) {
    try {
      const parsed: unknown = await req.json();
      const v = (parsed as { secret?: unknown } | null)?.secret;
      if (typeof v === 'string') bodySecret = v.trim();
    } catch {
      // empty or invalid body: treated as absent
    }
  }
  const envSecret = secret.trim();
  const headerOk = headerSecret !== '' && safeEqual(headerSecret, envSecret);
  const bodyOk = bodySecret !== '' && safeEqual(bodySecret, envSecret);
  const match = headerOk || bodyOk;

  // ?diag=1 reveals only lengths and a match flag (never values).
  if (url.searchParams.get('diag') === '1') {
    return json(200, {
      headerPresent: headerSecret !== '',
      headerLen: headerSecret.length,
      bodyPresent: bodySecret !== '',
      bodyLen: bodySecret.length,
      envLen: envSecret.length,
      match,
    });
  }

  if (!match) {
    console.warn('purge-storage unauthorized', {
      headerPresent: headerSecret !== '',
      headerLen: headerSecret.length,
      bodyPresent: bodySecret !== '',
      bodyLen: bodySecret.length,
      envLen: envSecret.length,
      headerNames: [...req.headers.keys()].sort(),
    });
    return json(401, { error: 'unauthorized' });
  }

  const dryRun = url.searchParams.get('dryRun') === '1';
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
