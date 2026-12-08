// TV360 Sports Content Hub — Edge Function `link-preview` (Deno)
// Input: POST { linkId: uuid }. The URL is read from content_links server-side.
// Copies the platform thumbnail into storage bucket `link-thumbs` and updates the content_links row.
// Never overwrites rows with thumb_source = 'manual'. See README.md.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import {
  buildCorsHeaders,
  capError,
  readBodyCapped,
  resolveAllowedOrigin,
  mergeAutoFields,
  sanitizeTitle,
} from './helpers.ts';
import { downloadImage, isManualOnlyHost, resolveThumbnail } from './providers.ts';
import { PreviewError } from './ssrf.ts';

type AdminClient = ReturnType<typeof createClient>;

const RATE_LIMIT = 30;
const RATE_WINDOW = '60 seconds';
const BUCKET = 'link-thumbs';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOW_GENERIC = Deno.env.get('LINK_PREVIEW_ALLOW_GENERIC') === 'true';

// Validated once at load; invalid values are logged and treated as unset (localhost dev origin only).
const ALLOWED_ORIGIN = resolveAllowedOrigin(
  Deno.env.get('ALLOWED_ORIGIN') ?? Deno.env.get('APP_BASE_URL'),
  (e) => console.error('link-preview: invalid ALLOWED_ORIGIN/APP_BASE_URL, using dev default', e),
);

function corsHeaders(req: Request): Record<string, string> {
  return buildCorsHeaders(ALLOWED_ORIGIN, req.headers.get('origin'));
}

function json(req: Request, status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'content-type': 'application/json' },
  });
}

async function authorizeStaff(
  req: Request,
  admin: AdminClient,
  url: string,
  anonKey: string,
): Promise<string | Response> {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return json(req, 401, { error: 'unauthorized' });
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return json(req, 401, { error: 'unauthorized' });
  const { data: staff } = await admin
    .from('staff')
    .select('id, status, system_role')
    .eq('auth_user_id', data.user.id)
    .maybeSingle();
  if (!staff || staff.status !== 'active') return json(req, 403, { error: 'forbidden' });
  if (staff.system_role === 'viewer') return json(req, 403, { error: 'forbidden' });
  return staff.id as string;
}

/** Atomic per-staff rate limit (advisory lock inside public.link_preview_take). Fails closed. */
async function rateLimited(admin: AdminClient, staffId: string): Promise<boolean> {
  const { data, error } = await admin.rpc('link_preview_take', {
    p_staff: staffId,
    p_limit: RATE_LIMIT,
    p_window: RATE_WINDOW,
  });
  if (error) {
    console.error('link-preview: rate limit rpc failed', error.message);
    return true;
  }
  return data !== true;
}

async function recordError(admin: AdminClient, linkId: string, code: string): Promise<void> {
  await admin
    .from('content_links')
    .update({ fetch_error: code, fetched_at: new Date().toISOString() })
    .eq('id', linkId)
    .or('thumb_source.is.null,thumb_source.neq.manual');
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' });

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supaUrl || !serviceKey || !anonKey) return json(req, 500, { error: 'not_configured' });
  const admin = createClient(supaUrl, serviceKey, { auth: { persistSession: false } });

  const who = await authorizeStaff(req, admin, supaUrl, anonKey);
  if (who instanceof Response) return who;

  let body: { linkId?: unknown };
  try {
    const text = await readBodyCapped(req);
    if (text === null) return json(req, 413, { error: 'payload_too_large' });
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return json(req, 400, { error: 'bad_json' });
    body = parsed as { linkId?: unknown };
  } catch {
    return json(req, 400, { error: 'bad_json' });
  }
  const linkId = typeof body.linkId === 'string' ? body.linkId : '';
  if (!UUID_RE.test(linkId)) return json(req, 400, { error: 'bad_link_id' });

  if (await rateLimited(admin, who)) return json(req, 429, { error: 'rate_limited' });

  const { data: link } = await admin
    .from('content_links')
    .select('id, url, thumb_source, title, published_at, duration_sec, thumbnail_url, auto_fields')
    .eq('id', linkId)
    .maybeSingle();
  if (!link) return json(req, 404, { error: 'not_found' });
  if (link.thumb_source === 'manual') return json(req, 200, { ok: true, skipped: 'manual' });

  // Facebook / Instagram / Threads: filled in manually � no network fetch, no thumbnail.
  let linkHost = '';
  try {
    linkHost = new URL(link.url as string).hostname;
  } catch {
    /* handled below by the provider */
  }
  if (linkHost && isManualOnlyHost(linkHost)) {
    await admin.from('content_links').update({ fetch_error: null }).eq('id', linkId);
    return json(req, 200, { ok: true, manualOnly: true });
  }

  try {
    const meta = await resolveThumbnail(link.url as string, {
      allowGeneric: ALLOW_GENERIC,
      youtubeApiKey: Deno.env.get('YOUTUBE_API_KEY') || undefined,
    });
    if (!meta.imageUrl) throw new PreviewError('no_image');
    const img = await downloadImage(meta.imageUrl, ALLOW_GENERIC);

    const path = `${linkId}.${img.ext}`;
    const up = await admin.storage.from(BUCKET).upload(path, img.bytes, {
      contentType: img.contentType,
      upsert: true,
    });
    if (up.error) throw new PreviewError('upload_failed');

    const publicUrl = `${admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
    const title = sanitizeTitle(meta.title);
    const merged = mergeAutoFields(
      {
        title: link.title as string | null,
        published_at: link.published_at as string | null,
        duration_sec: link.duration_sec as number | null,
        thumbnail_url: link.thumbnail_url as string | null,
        auto_fields: link.auto_fields as string[] | null,
      },
      {
        title,
        published_at: meta.publishedAt ?? null,
        duration_sec: meta.durationSec ?? null,
        thumbnail_url: publicUrl,
      },
    );
    const patch: Record<string, unknown> = {
      ...merged.patch,
      auto_fields: merged.autoFields,
      fetched_at: new Date().toISOString(),
      fetch_error: null,
    };
    // Not manual (checked above): always point the row at the freshly stored copy, including rows
    // saved before 0012 whose auto_fields is empty.
    patch.thumbnail_url = publicUrl;
    patch.thumb_source = 'auto';
    const { error } = await admin
      .from('content_links')
      .update(patch)
      .eq('id', linkId)
      .or('thumb_source.is.null,thumb_source.neq.manual');
    if (error) throw new PreviewError('db_update_failed');
    // Best effort, only after the row points at `path`: drop other-extension variants of this link's thumbnail.
    try {
      const { data: files } = await admin.storage.from(BUCKET).list('', { search: linkId, limit: 20 });
      const stale = (files ?? []).map((f) => f.name).filter((n) => n.startsWith(`${linkId}.`) && n !== path);
      if (stale.length) await admin.storage.from(BUCKET).remove(stale);
    } catch {
      /* ignore */
    }
    return json(req, 200, {
      ok: true,
      thumbnailUrl: publicUrl,
      title: (patch.title as string | undefined) ?? (link.title as string | null),
      publishedAt: (patch.published_at as string | undefined) ?? (link.published_at as string | null),
      durationSec: (patch.duration_sec as number | undefined) ?? (link.duration_sec as number | null),
      autoFields: merged.autoFields,
    });
  } catch (e) {
    const code = e instanceof PreviewError ? e.code : 'internal_error';
    if (!(e instanceof PreviewError)) console.error('link-preview failed', e);
    await recordError(admin, linkId, capError(code));
    return json(req, 200, { ok: false, error: 'fetch_failed' });
  }
});
