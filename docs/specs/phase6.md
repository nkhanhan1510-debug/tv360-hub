# Phase 6 — Spec kỹ thuật (Opus, 2026-12-08)

Yêu cầu gốc: `docs/specs/phase6-request.md` (A Độc quyền/QC, B form giải, C Sản phẩm + đối soát, D tự xoá dữ liệu cũ). File này là brief cho các subagent.

## 0. Phát hiện khi đối chiếu repo
1. `exceljs` CHƯA có (chỉ `xlsx ^0.18.5`) → WP8 thêm và import lazy.
2. Xoá đã là HARD delete. "Soft cascade" trong 0001/0005/0006 = trigger AFTER DELETE xoá dòng con (`soft_cascade_delete`, `matches_content_links_cleanup`, `newsletters_cleanup`, `posters_cleanup`, `newsletter_clips_cleanup`). Không có `deleted_at`. 0008 thêm FK cascade cho newsletter tasks/clips.
3. Sync KHÔNG bao giờ update giải đã có (`apply.ts` chỉ tạo qua `competitionFor`/`resolveCompetition`; `updateMany` chỉ đụng `matches`). Luật B "không ghi đè short_name/logo_url" đã đúng → chỉ cần test hồi quy.
4. Cột `published_at` kiểu `date` sẽ hỏng: `normalizeRow` trong `src/data/supabaseAdapter.ts` coi mọi key `*At` là timestamp → trả về `...T00:00:00.000Z`. Phải giữ nguyên giá trị khớp `/^\d{4}-\d{2}-\d{2}$/`.

## 1. Quyết định
- **Nhiều key moment**: giữ nguyên slot constants. Thêm `content_links.seq` (default 1); key moment thêm = cùng slot, seq 2, 3… `LinkSlotDef.multi?: boolean` bật cho 3 slot `km_*` trong `MATCH_LINK_SLOT_LIST`. LinksPanel key theo `slot#seq`. "+ Thêm key moment" tạo dòng nháp chưa lưu với `seq = max + 1`, lưu khi nhập URL; xoá = xoá link. Bộ đếm = số ô có URL / Σ max(1, số ô mỗi slot) → mặc định 8, tăng khi thêm ô.
- **Hạng mục sản phẩm**: `link.categoryId` → nếu không có: các dòng `slot_category_map` cùng `owner_type` có `slot.startsWith(slot_prefix)`, lấy prefix DÀI nhất → nếu không: "Chưa phân loại". Seed map: match `poster_result` → Poster; match `hl_` → Highlight; match `km_` → Clip ngắn; poster `''` → Poster; clip `''` → Clip ngắn; newsletter `''` → Bản tin.
- **Người làm**: hiệu lực = `owner_staff_id ?? created_by`. Client set `ownerStaffId = actorId` khi insert. Trigger DB điền từ `created_by` nếu null. Trigger guard: non-manager đặt người khác mình → lỗi 42501; `auth.uid() is null` (service role) được phép.
- **Nhãn "tự động"**: cột mới `auto_fields text[] not null default '{}'`. Edge Function chỉ ghi field nếu null hoặc có trong `auto_fields`, rồi thêm vào list. User sửa field → client xoá khỏi list. Ngày public mặc định hôm nay (VN) và nằm trong `auto_fields` để YouTube/TikTok thay được.
- **Múi giờ VN (UTC+7)**: `published_at` là `date` VN. `cutoff = date_trunc('month', now() at VN) − (retention_months − 1) tháng` (01/12/2026 → 2026-10-01). Trận: `start_at < cutoff::timestamp at time zone 'Asia/Ho_Chi_Minh'`. Bản TS ở `src/lib/retention.ts`.
- **Purge = HARD DELETE**; trigger có sẵn tự cascade assignments/tasks/links. Đếm `content_links` trước để báo tổng.
- **Sync bỏ dòng cũ**: lọc `r.date < cutoff` trước reconcile. `reconcile` nhận `opts.cutoff`, trận cũ hơn cutoff KHÔNG đưa vào `missing`.
- **Cột Độc quyền**: tìm header "Độc quyền", không có thì cột không tiêu đề ngay sau "Quảng Cáo". Không có cột → `row.exclusive = undefined` → không đụng `is_exclusive` (như `hotKnown`). Không đổi `sheetMeta` (tránh ghi lại ~723 trận).
- **Bảng nối QC**: PK `id uuid` + `unique(match_id, brand_id)` (adapter + realtime delete dùng `id`); tương đương "PK 2 cột".
- **Trigger auto-staff Google** (dựng lại, idempotent): `create or replace function public.auto_create_staff_for_google_user()` security definer; chỉ khi `raw_app_meta_data->>'provider' = 'google'` và email not null; bỏ qua nếu đã có staff `lower(email)`; tên: `full_name` → `name` → phần trước @; display_name thêm " 2", " 3"… nếu trùng (`staff_display_name_key` unique); avatar: `avatar_url` → `picture`; insert `auth_user_id`, role `viewer`, status `active`; `exception when others → raise warning; return new`. `drop trigger if exists on_auth_user_created_zz_auto_staff on auth.users` + tạo lại AFTER INSERT. Revoke execute khỏi public/anon/authenticated. User phải diff trước: `select pg_get_functiondef('public.auto_create_staff_for_google_user'::regproc);`
- **Cron** (pg_cron không có `L` → chạy hằng ngày + guard):
  | Job | Cron UTC | Giờ VN | Hành vi |
  |---|---|---|---|
  | `purge-old-data` | `30 17 * * *` | 00:30 hôm sau | `purge_old_data_scheduled()` chỉ chạy khi ngày VN = 1 |
  | `purge-storage` | `45 17 * * *` | 00:45 hôm sau | `call_purge_storage()`, cùng guard |
  | `retention-reminder` | `0 2 25 * *` | 09:00 ngày 25 | `retention_reminder()` |
  Unschedule nếu có rồi schedule lại. Bọc trong kiểm tra `pg_extension`; thiếu pg_cron/pg_net → raise notice, không fail.
- **Gọi purge-storage**: `call_purge_storage()` gửi `net.http_post` dùng Vault secrets `purge_storage_url`, `reminders_key` (anon key, tái dùng), `purge_secret`. Thiếu secret → không làm gì.

## 2. Migration `supabase/migrations/0012_phase6_ads_products_retention.sql`
Nối vào `supabase/ALL_MIGRATIONS.sql` với header `-- ===== 0012_phase6_ads_products_retention.sql =====`.

**A**
- `matches.is_exclusive boolean not null default false`.
- `ad_brands`: name unique; `tvc_url` null hoặc `^https://`; note; is_active; sort_order; timestamps.
- `match_ad_brands`, `newsletter_ad_brands`: id, FK on delete cascade, unique cặp, index `brand_id`.
- Seed 4 nhãn: "Hoàng Hà Mobile", "Pencco", "US Kolor", "Kobler" `on conflict (name) do nothing`.

**C**
- `product_categories`: name unique, is_video, sort_order, is_active; seed "Thiết kế Poster thể thao" (không video), "Highlight/Best Cut", "Clip ngắn", "Bản tin" (video).
- `slot_category_map`: owner_type check, `slot_prefix text not null default ''`, category_id FK, `unique(owner_type, slot_prefix)`; seed 6 dòng (mục 1).
- `content_links` thêm: `seq int not null default 1 check (seq >= 1)`, `duration_sec int check (>= 0)`, `published_at date`, `category_id` (FK, on delete set null), `owner_staff_id` (FK staff, on delete set null), `auto_fields text[] not null default '{}'`.
- `drop constraint if exists content_links_owner_slot_key` → thêm `content_links_owner_slot_seq_key unique (owner_type, owner_id, slot, seq)` (kiểm tên constraint thật trong 0005).
- Index `(published_at)`, `(owner_staff_id)`. Trigger owner-default + owner-guard.

**D**
- `app_settings.retention_months int not null default 3 check (between 1 and 24)`.
- `retention_cutoff(p_now timestamptz default now()) returns date` stable, grant authenticated.
- `purge_old_data(p_cutoff date default null) returns jsonb` security definer; `coalesce(p_cutoff, retention_cutoff())`; lỗi nếu cutoff > đầu tháng VN hiện tại. Thứ tự xoá: activity_logs, notification_deliveries, notifications, matches, newsletters, posters, content_links còn lại (`coalesce(published_at, created_at VN date) < cutoff`), publishing_records, shift_swap_requests, busy_slots (end_at), availability_confirmations + schedule_publications (week_start), import_batches, link_preview_calls. Sau đó ghi 1 dòng activity_logs: entity `system`, entity_id `purge`, action `purge`, note "Tự động xoá dữ liệu trước dd/MM/yyyy: x trận, y link, z bản tin…", counts trong `after`. Trả `{cutoff, matches, newsletters, posters, content_links, activity_logs, …}`.
- `purge_old_data_scheduled()`.
- `purge_storage_candidates(p_bucket text, p_limit int)`: tên file trong `storage.objects` bucket `link-thumbs` không được tham chiếu bởi `thumbnail_url` của content_links / posters / newsletter_clips (`like '%/link-thumbs/' || name || '%'`), `created_at < now() − 24h`. Bucket khác `link-thumbs` → từ chối cứng.
- `retention_reminder()`: mỗi admin/manager active → insert `notification_deliveries('retention:YYYY-MM', 'in_app')` on conflict do nothing; chỉ tạo notification (type `retention`) cho dòng mới. Nội dung: "Ngày 1/<tháng sau> sẽ xoá dữ liệu tháng <X>. Hãy xuất file đối soát / sao lưu nếu cần."
- `call_purge_storage()`.
- Mọi hàm D: revoke execute khỏi public/anon/authenticated; grant service_role.
- Khối cron (mục 1).

**Auth trigger** (mục 1).

**Chung cho bảng mới**: trigger `set_updated_at`; RLS select `is_staff()`; ghi: `is_manager()` cho ad_brands + 2 bảng nối, `is_admin()` cho product_categories + slot_category_map; grant authenticated; thêm cả 5 bảng vào publication `supabase_realtime` theo mẫu DO-block có sẵn.

## 3. Edge Functions
**link-preview**
- FB/IG/Threads: thêm `case 'threads'`; trả `{ok: true, manualOnly: true}` trước mọi fetch, set `fetch_error` null.
- YouTube: có `YOUTUBE_API_KEY` → `safeFetch` tới `www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=` với `allowedHosts: ['www.googleapis.com']`; không đưa URL (có key) vào thông báo lỗi. title ← `snippet.title`; published_at ← ngày VN của `snippet.publishedAt`; duration_sec ← `parseIsoDuration` (`P#DT#H#M#S`, sai → null). Không có key → title từ `youtube.com/oembed`. Thumbnail vẫn copy vào storage (Excel cần URL cho CORS).
- TikTok: id từ `/video/(\d+)` hoặc `embed_product_id` của oembed; `vm.`/`vt.tiktok.com` → `safeFetch` theo redirect (thêm `vt.tiktok.com` vào `ALLOWED_HOSTS`), đọc id từ `finalUrl`. `tiktokPublishedVN(id)` = ngày VN của `Number(BigInt(id) >> 32n) * 1000`.
- Ghi field theo luật `auto_fields`. Response thêm `{thumbnailUrl, title, publishedAt, durationSec}`.
- Test trong `helpers_test.ts` / `providers_test.ts`: parse duration, timestamp TikTok, manualOnly.

**purge-storage** (mới: `index.ts`, `README.md`)
- Chỉ POST. Header `x-purge-secret` = `PURGE_SECRET`, so sánh constant-time; sai → 401.
- Service-role client; lặp `rpc('purge_storage_candidates', {p_bucket: 'link-thumbs', p_limit: 100})` → `storage.from('link-thumbs').remove(names)`; tối đa 50 lô. `?dryRun=1` chỉ liệt kê. Trả `{deleted, batches}`. Tên bucket là hằng số; không bao giờ nhắc `brand-assets`.
- File còn được tham chiếu không bao giờ bị xoá dù cũ; file của dòng đã purge thành không tham chiếu → bị xoá.

**User deploy**: `supabase/functions/link-preview/{index,providers,ssrf,helpers}.ts`, `supabase/functions/purge-storage/index.ts`.
```
npx supabase functions deploy link-preview
npx supabase functions deploy purge-storage
npx supabase secrets set PURGE_SECRET=<hex>
```
SQL editor: `vault.create_secret` cho `purge_storage_url`, `purge_secret`, `reminders_key` (nếu chưa có). Bật `pg_cron` + `pg_net` trước khi chạy 0012.

## 4. Work packages
Mỗi đợt chạy song song; trong một đợt không gói nào sửa chung file. Test trước.

**Đợt 0**
- **WP1 – SQL**: migration 0012 + `ALL_MIGRATIONS.sql`. Không chạy được ở đây → thêm checklist kiểm tay cuối file (như 0009). Idempotent.
- **WP2 – Nền TS**:
  - `src/types/index.ts`: 5 collection mới vào `EntityMap` + `COLLECTIONS` (`adBrands`, `matchAdBrands`, `newsletterAdBrands`, `productCategories`, `slotCategoryMap`); `Match.isExclusive`; field mới của `ContentLink` (`seq`, `durationSec`, `publishedAt`, `categoryId`, `ownerStaffId`, `autoFields`); `AppSettings.retentionMonths`.
  - `src/data/supabaseAdapter.ts`: `normalizeRow` giữ nguyên giá trị `YYYY-MM-DD`.
  - Mới `src/data/ensureProductCatalog.ts` (seed local mode: 4 nhãn, 4 hạng mục, 6 map; idempotent), gọi trong `src/data/index.ts`; `src/data/seed.ts`.
  - Mới `src/lib/retention.ts`: `retentionCutoff(now, months)`, `nextPurgeDate(now)`, `monthToPurge(now, months)`.
  - Mới `src/features/products/{category,product,duration,index}.ts`: `resolveCategory`, `productsFromLinks`, `ownerOf`, `missingInfo` (video thiếu thời lượng, thiếu ngày, thiếu ảnh), `formatMSS`/`parseMSS`.
  - Mới `src/features/ads/{lib.ts, AdBadges.tsx, ExclusiveBadge.tsx, AdBrandPicker.tsx, index.ts}`: `brandsFor`, `setBrands` (dùng `insertMany` / `remove`); AdBadges bấm mở tvc_url tab mới, chưa có link → tooltip "Chưa có link TVC", manager thấy "Thêm link".
  - Xong khi: typecheck sạch, test cũ + test mới pass.
- **WP7 – Edge Functions**: `supabase/functions/link-preview/*`, `supabase/functions/purge-storage/*`, `supabase/functions/README.md`. Không phụ thuộc WP2.

**Đợt 1** (sau WP2)
- **WP3 – Sync + B**: `src/features/scheduleSync/{parseSchedule,types,reconcile,apply,runSync,mergeCandidates,SyncNowButton}` + test; test cho `CompetitionEditModal`. Cột độc quyền; `isExclusive` trong `diffPatch`/`matchFromRow`; lọc cutoff, `preview.skippedOld` + "Bỏ qua N trận cũ hơn dd/MM/yyyy (đã hết hạn lưu trữ)"; kiểm tra xung đột gộp trận theo slot + seq; test hồi quy sync không patch giải; test lỗi validate chuyển tab + toast.
- **WP4 – QC ở trang trận**: `src/pages/matches/{MatchesPage.tsx, components/views.tsx, components/MatchDetailDrawer.tsx, components/BulkAssignModal.tsx, lib/filters.ts, lib/pure.ts}` (`buildSheetRows` thêm cột "Độc quyền", "Quảng cáo"). Lọc độc quyền / có QC / theo nhãn hàng, gán nhãn hàng loạt.
- **WP5 – QC chỗ khác**: `src/pages/my/*`, `src/pages/dashboard/*`, `src/pages/board/*`, `src/pages/newsletters/{components/AssignmentGrid.tsx, components/NewsletterCard.tsx, NewslettersPage.tsx, lib.ts}`, `src/pages/reports/*` (cột QC khi xuất bản tin), `src/pages/admin/CatalogPage.tsx` (tab "Nhãn hàng quảng cáo"; tab hạng mục + slot map cho admin). Badge QC ở đầu thẻ bản tin không đè LinksPanel.
- **WP6 – LinksPanel**: `src/pages/matches/components/LinksPanel.tsx` (có thể tách `ProductFields.tsx` cạnh nó), `src/features/highlights/links.ts` (`multi`), `src/features/thumbnails/{fetchPreview,useAutoThumb}.ts`. Field sản phẩm (Tiêu đề, m:ss chỉ hạng mục video, ngày, người làm — manager chọn); chấm cam; nhãn "tự động"; nhiều key moment + bộ đếm; FB/IG/Threads: "Facebook không cho lấy ảnh tự động — vui lòng tải ảnh sản phẩm lên" + nút tải; YouTube cũng gọi Edge Function ở Supabase mode; không ghi đè giá trị user sửa. Mở rộng `LinksPanel.test.tsx`.
- **WP8 – Trang Sản phẩm**: mới `src/pages/products/{ProductsPage.tsx, MyTab.tsx, MonthTab.tsx, exportDoiSoat.ts}`, sửa `src/App.tsx`, `src/layout/nav.ts`, `package.json` (thêm `exceljs`, import lazy). Excel: sheet `T<m>`, freeze `xSplit 3, ySplit 1`, cột A–H như yêu cầu, hyperlink, ảnh ~120 px + tăng chiều cao dòng; tải ảnh lỗi → ghi URL text. Tuỳ chọn mỗi thành viên 1 sheet. Tên `DOI_SOAT_T<m>_<yyyy>.xlsx`. Test `exportDoiSoat` với fetch giả.
- **WP9 – Cài đặt lưu trữ**: `src/pages/settings/SettingsPage.tsx`, mới `src/pages/settings/RetentionCard.tsx`, `src/pages/settings/lib/retentionBackup.ts`. `retentionMonths` (chỉ admin), ngày xoá kế tiếp, "Xuất sao lưu JSON tháng sắp xoá" → `SAOLUU_T<m>_<yyyy>.json` (trận của tháng + con, bản tin, poster, link, bảng nối QC).

**Cổng cuối**: main chạy typecheck + test + build → opus review → push.

## 5. Rủi ro / câu hỏi user
1. Trigger auto-staff dựng lại theo mô tả → diff bằng `pg_get_functiondef` trước khi chạy 0012.
2. Purge xoá cả link có `published_at` < cutoff dù trận còn giữ (vd poster đăng sớm). Chấp nhận?
3. Ảnh không copy được vào storage (hotlink) có thể không chèn được vào Excel → ghi URL. Chấp nhận?
4. Chỉ admin sửa hạng mục + slot map; manager sửa nhãn hàng. Xác nhận.
5. 00:30 purge gây loạt sự kiện realtime xoá; client đã debounce, người online lúc đó có thể thấy lag ngắn.
