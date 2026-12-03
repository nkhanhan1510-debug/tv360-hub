# link-preview

Fetches a thumbnail for a `content_links` row and stores it in bucket `link-thumbs`.

- Call: `supabase.functions.invoke('link-preview', { body: { linkId } })` (JWT required; caller must be an active non-viewer staff). Body max 4 KB.
- The URL is read from the DB, never from the client. Rows with `thumb_source = 'manual'` are never overwritten.
- Rate limit: 30 calls/min/staff, atomic via `public.link_preview_take` (advisory lock; service_role only).
- Requires migrations `0006` and `0007`.
- Client errors are generic (`fetch_failed`); detail (max 200 chars) is stored in `content_links.fetch_error`.
- Image downloads (and every redirect hop) are limited to CDN hosts: i.ytimg.com, img.youtube.com, *.fbcdn.net, *.cdninstagram.com, *.tiktokcdn.com, *.tiktokcdn-us.com, *.tiktokcdn-eu.com. Type is decided by magic bytes (JPEG/PNG/WEBP only).
- DNS: `Deno.resolveDns` when available, otherwise DNS-over-HTTPS (cloudflare-dns.com).

## Deploy

```
supabase db push            # applies 0007 (or run supabase/ALL_MIGRATIONS.sql)
supabase secrets set ALLOWED_ORIGIN=https://your-app.example.com
supabase functions deploy link-preview
```

## Secrets / env

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: provided automatically.
- `ALLOWED_ORIGIN` or `APP_BASE_URL`: CORS origin. If unset or invalid, only `http://localhost:5173` is allowed (set it in production). `Access-Control-Allow-Origin` is omitted for other origins.
- `LINK_PREVIEW_ALLOW_GENERIC` (default off): `true` allows non-allowlisted page and image hosts. Server-side only; never client-controlled.
- `META_OEMBED_TOKEN` (optional): `APP_ID|APP_SECRET` for Graph oEmbed (Facebook/Instagram). Without it, og:image scraping is used.

## Accepted residual risk

DNS rebinding: hosts are resolved and checked before `fetch`, but `fetch` resolves again, so a malicious DNS server could return a different IP in the gap. Mitigated by host allowlists (page and image CDN), blocked IP ranges and redirect re-validation; accepted.

## Tests

```
deno test supabase/functions/link-preview/
```

Local run: `supabase start && supabase functions serve link-preview --env-file supabase/.env.local`, then POST with a staff user's `Authorization: Bearer <jwt>` and `{ "linkId": "<uuid>" }` to `http://127.0.0.1:54321/functions/v1/link-preview`.


## Verifying DNS behaviour before release

`Deno.resolveDns` availability/permissions differ between local Deno and the hosted Edge runtime, and the code
falls back to DNS-over-HTTPS (Cloudflare) on any non-NotFound error. Use `supabase functions serve link-preview`
to verify the real `Deno.resolveDns` / DoH behaviour (and fail-closed on A/AAAA errors) before releasing.
Only https is fetched (pages, images, redirects). Graph API version defaults to v21.0; override with `META_GRAPH_VERSION`.
