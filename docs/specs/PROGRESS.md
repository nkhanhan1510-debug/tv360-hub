# Tiến độ triển khai TV360 Hub Content

Main agent cập nhật file này sau mỗi mốc để session mới / sau nén context đọc lại và tiếp tục ngay.

## Phase 1 — Dọn tab + avatar giải đấu
- [x] Bỏ tab /tasks, /publishing khỏi nav + routes (redirect về "/"), gỡ link nội bộ. Giữ nguyên data/types/page files.
- [x] Avatar giải đấu: `src/lib/imageUpload.ts`, `src/components/shared/CompetitionAvatar.tsx`, `src/pages/competitions/components/CompetitionAvatarEditor.tsx`, migration `0004_brand_assets_storage.sql`.
- [x] Dọn link /tasks ở `CompetitionDetailPage.tsx` + `vite.config.ts` dùng `vitest/config` (đã kiểm tra trên đĩa).
- [x] Review cuối Phase 1 (opus) — 4 finding: 2 chỗ task chưa bị chặn theo flag, đặt tên file WEBP, logo http:// cũ bị chặn. [x] Đã sửa cả 4 (176 test pass): chặn task cả ở import CSV + ẩn badge/tab "Mẫu đầu việc"; WEBP/PNG đặt tên đúng; logo http:// cũ chỉ kiểm khi đổi (preview vẫn hiện http — chấp nhận, rủi ro thấp). Giới hạn data: URL ~300KB đang làm kèm việc sửa parser.
- [x] Lượt sửa gộp xong — typecheck sạch, 115 test pass. Chưa có test component cho chặn-khi-upload / https-only / ẩn UI task. Gồm:
  - Bỏ SVG khỏi bucket `brand-assets` (hoặc convert sang PNG trước khi upload).
  - SVG chỉ có viewBox → width 0 → canvas 1x1: fallback 256px.
  - Resize 256px trước khi upload ở Supabase mode.
  - Khóa nút "Xóa ảnh" khi đang upload.
  - URL ảnh chỉ nhận https.
  - WP7 trong spec Phase 2: tắt tự tạo đầu việc + nhắc hạn đầu việc, ẩn nhóm "Đầu việc" trong Settings (user đã đồng ý).
  - Cộng thêm finding từ review opus.
- [ ] Để sau (LOW): xóa ảnh cũ trong Storage khi đổi/xóa avatar.

## Phase 2 — Lịch Highlights sync Google Sheet
Spec: `docs/specs/phase2-highlights.md`. Thứ tự WP0 → {WP1, WP3, WP7} → {WP2, WP4, WP5, WP6}.
- [x] WP7 (tắt đầu việc) — đã làm trong lượt sửa gộp Phase 1.
- [x] WP0 Foundation — typecheck sạch, 120 test pass. Migration `0005_highlights_sync.sql` CHƯA chạy thử trên DB thật (chờ Supabase). Lệch spec: không thêm audit trigger (audit làm ở client); thêm trigger xóa mềm content_links khi xóa trận; adapter không cần sửa.
- [x] WP1 Fetch & parse — 169 test pass. syncKey = cyrb53 (không phải sha1). Fallback gviz không có màu → không HOT. Fixture thật: 157 STT nhưng parse 150 → Điều tra xong: 3 dòng trống (đúng), 4 trận thật mất vì cột Ngày trống (ô ngày merge dọc): STT 75, 119, 137, 148. [~] Đang sửa: suy ngày từ dòng trước + cột Thứ, cờ `dateInferred`, danh sách `skipped`, xóa tmpdbg.test.ts.
- [x] Parser fix: suy ngày khi ô Ngày trống (STT 75→14/3, 119→26/3, 137→28/3, 148→31/3), cờ dateInferred, danh sách skipped; fixture 154 trận, 0 skipped. Giới hạn data: URL 300KB. Đã xóa file debug.
- [x] WP3 Domain logic (src/features/highlights/) — report mất, nhưng main đã tự chạy kiểm chứng: typecheck sạch, 184/184 test pass (2026-11-29).
- [x] WP2 — 217 test pass, typecheck sạch. Files: reconcile.ts, apply.ts, sheetTabs.ts (đọc tất cả tab), runSync.ts, useScheduleSync.ts (mount trong AppLayout), SyncNowButton.tsx. Đọc 0 dòng → không đánh dấu missing; chỉ trận source='sheet' bị đánh missing; nút ẩn khi thiếu VITE_SCHEDULE_SHEET_ID. Mặc định: đọc tất cả tab, tự tạo giải (SPORT_RULES trong apply.ts).
- [x] Glue: SyncNowButton mount trong MatchesPage; sheetMeta.dateInferred lưu + marker "⚠ ngày suy luận"; HOT ở mọi view. 219 test pass; main tự chạy `npm run build` OK (2026-11-29). Đã xóa thư mục .bak-integration.
- [x] Review Phase 2 (opus): BLOCK — 1 CRITICAL (fallback ±7 ngày gán lịch sử trận cũ cho dòng mới), 2 HIGH (javascript: URL trong LinksPanel; unique index chặn 1 người giữ 2 vai trò ở Supabase), 5 MEDIUM, 3 LOW. Sync không ghi đè override/publishedAt/assignment/link; giờ VN đúng; màu vàng đúng.
- [x] Sửa A xong: fallback chỉ khi trận cũ vắng mặt + không link + chưa public + duy nhất 1 ứng viên; missing chỉ theo tab parse được (`parsedTabs`); `lock.ts` (marker trước fetch, hết hạn 3 phút) + navigator.locks; dedupe giải/đội theo tên chuẩn hóa; `tombstone.ts` (`ignoreSyncKey`, `getIgnoredKeys` → settings.scheduleSync.ignoredKeys); dòng trùng → skipped "Trùng dòng".
- [x] Main nối `ignoreSyncKey` vào MatchDetailDrawer.remove(). Kiểm chứng 2026-11-29: typecheck sạch, 242/242 test, build OK.
- [ ] Đề xuất: review lại riêng phần sync (opus) trước khi chạy thật — phần rủi ro dữ liệu cao nhất.
- [x] Sửa B xong (223 test pass): LinksPanel chặn link không https + CHECK trong 0005; index `assignments_match_staff_role_active_key`; conflicts.ts nhận roleId; khóa sửa trường Sheet; chặn xóa trận có phân công/link; hot.ts giờ VN; missingRoles per-match; SyncNowButton chỉ admin/manager. TODO(scheduleSync) trong MatchDetailDrawer remove() → gọi `ignoreSyncKey` khi Sửa A xong.
- [ ] Chờ user: HOT = cả dòng vàng hay chỉ ô tên trận? (hiện: bất kỳ ô nào). Gap: sửa lỗi chính tả tên trận trong Sheet → tạo trận mới, trận cũ ẩn (mất phân công khỏi tầm nhìn). Kênh chưa lưu.
- Ghi chú: local mode dùng localStorage (không phải IndexedDB).
- [ ] Chạy thử với Sheet thật: cần user tạo .env (VITE_SCHEDULE_SHEET_ID + VITE_GOOGLE_SHEETS_API_KEY).
- [x] WP4 list UI — typecheck sạch, 200 test pass. Lọc `?hot=1`, `?missing=1`; HOT/role chỉ ở view bảng (chưa có ở tuần/tháng/agenda). Marker "ngày suy luận" chưa làm (chờ WP2 ghi `sheetMeta.dateInferred`). Comment mount SyncNowButton trong MatchesPage toolbar.
- [x] WP5 drawer + `LinksPanel.tsx` generic (ownerType/ownerId/slots). 194 test pass. Note "ngày suy luận" đọc `sheetMeta.dateInferred` → WP2 phải ghi field này (kiểm tra khi WP2 xong).
- [x] WP6 dashboard: `src/pages/dashboard/lib/hotMatches.ts`, thẻ "Trận HOT hôm nay / sắp tới" + stat "Trận HOT thiếu người"; click → `/matches?id=`. 189 test pass. Typecheck lỗi ở RoleCell.tsx:38 (của WP4 đang làm dở).
- [ ] Sau đó: mount SyncNowButton vào MatchesPage, review Phase 2 bằng opus, chạy thử với Sheet thật khi có .env.
- Chờ user: tạo Supabase + `.env` (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_GOOGLE_SHEETS_API_KEY, VITE_SCHEDULE_SHEET_ID). WP0/WP1/WP3 làm được trước bằng local mode + fixture.
- Chờ user: Sheet theo tháng là tab mới hay file mới? Giải chưa có → tự tạo (Bóng đá / F1→đua xe / Futsal) hay chờ admin map?

## Môi trường (2026-11-30)
- `.env` đã cài (copy từ Downloads\API.env; .gitignore đã có .env). Supabase host txfhkakbwuqklythzwlu.supabase.co, key `sb_publishable_`.
- [x] Kiểm tra môi trường: supabase-js 2.119.0 OK với key mới; Supabase CHƯA có bảng (404 PGRST205) → đã tạo `supabase/ALL_MIGRATIONS.sql` (0001–0005, idempotent). Admin đầu tiên: insert vào public.staff (email thật, system_role='admin') + tạo user cùng email trong Auth (Auto Confirm). Build OK.
- [!] Sheets API: 403 PERMISSION_DENIED; với Referer → 400 "Office file" ⇒ file Sheet thực chất là .xlsx upload (gviz vẫn đọc được: 154 trận, không có màu). User cần: Drive → Tệp → Lưu dưới dạng Google Trang tính → đổi VITE_SCHEDULE_SHEET_ID; bật Google Sheets API trong Cloud Console.
- Chờ user: chạy ALL_MIGRATIONS.sql, tạo admin, thêm http://localhost:5173 vào Auth URL Configuration.

## Quyết định user 2026-11-30
- [x] HOT = CẢ DÒNG bôi vàng: `HOT_YELLOW_RATIO = 0.6` trong parseSchedule.ts (ô Trận vàng + ≥60% cột vàng).
- [x] Gợi ý gộp: `src/features/scheduleSync/mergeCandidates.ts` (findMergeCandidates, indexMergeCandidates, mergeMatches), banner trong drawer, marker "⇄ có thể trùng" trong bảng.
- [x] Sửa: test từng gọi Supabase thật khi có .env → vite.config.ts `test.env` ép local mode (main sửa 2026-11-30).
- [x] Spec Phase 3–5 (opus) → `docs/specs/phase3-5.md`. Thứ tự WP0 → {WP1, WP3, WP6, WP7} → {WP2, WP4, WP8} → WP5.
- [x] Phase 3–5 WP0 Foundation: types, seed 5 loại poster + 2 loại bản tin, platform instagram + threads, migration 0006 (idempotent, chưa chạy DB thật), ALL_MIGRATIONS.sql 0001–0006. 260 test pass, build OK.
- [x] Đợt 2 xong — main kiểm chứng 2026-11-30: typecheck sạch, 301/301 test.
  - [x] WP1 `src/features/posters/` (POSTER_LINK_SLOTS, filterPosters, inDateRange, resultPosters). TDD đúng.
  - [x] WP6 nhóm "Bản tin" trong tab Chung của Settings + `src/pages/settings/lib/newsletterSettings.ts`. TDD đúng; chưa test UI.
  - [x] WP7 `supabase/functions/link-preview/` — CHƯA CHẠY (máy không có deno). tsconfig exclude "supabase". Rủi ro: DNS rebinding còn dư; chặn viewer; CORS mặc định * nếu thiếu ALLOWED_ORIGIN/APP_BASE_URL; threads dùng provider instagram.
- [~] Đợt 3 (sonnet): WP2 Poster UI, WP4 newsletter domain, WP8 thumbnail client.
  - [x] WP2 Poster UI: `src/pages/posters/` (PostersPage, lib.tsx, PosterGallery, PosterTable, PosterFormDrawer), route /posters, nav "Poster" sau "Lịch thi đấu". 5 test RTL (viết test sau code). Build tạm vỡ do WP8 đang sửa LinksPanel.
  - [x] WP8 thumbnail client: `src/features/thumbnails/` (youtube, fetchPreview, useAutoThumb); LinksPanel tự lấy ảnh sau khi lưu, nút "Làm mới", dán/upload ảnh thủ công (thumbSource='manual'); uploadImage thêm tham số bucket + LINK_THUMB_BUCKET. TDD đúng. 337 test, build OK. Chưa test đường dán/upload.
  - [x] WP5 Newsletter UI: `src/pages/newsletters/` (NewslettersPage, lib.ts, NewsletterCard, WorkItems, ClipList, AssignmentGrid + test). Mặc định: ai cũng xem; public = manager hoặc người được giao; bảng phân công theo tuần; không tính workload. Report agent không về main. Main kiểm chứng 2026-12-01: typecheck sạch, 343/343 test, build OK — nhưng chunk index chính tăng 575 → 1,030 kB, cần lazy-load.
  - [x] Review toàn Phase 3–5 (opus): BLOCK — 1 CRITICAL (og.ts:50-51 chuỗi có xuống dòng thật → Edge Function không compile), 2 HIGH (ensureDay để lại task mồ côi khi 2 người mở cùng ngày; poster thumbnail upload vào bucket chỉ manager ghi được), 5 MEDIUM, 3 LOW. DoH/both-lookups/https-only xác nhận đúng.
  - [x] Sửa A xong (345 test, typecheck sạch; SQL chưa chạy DB thật; tsc không còn lỗi cú pháp ở link-preview): og.ts, migration 0008 (FK cascade, RPC ensure_newsletter_day, trigger publish/done_by, bỏ listing public link-thumbs), ensureDay gọi RPC.
  - [x] Sửa B xong: poster upload → LINK_THUMB_BUCKET manual/posters; xóa clip chỉ manager (local mode vẫn tự dọn link); LinksPanel retry 1 lần sau 1.5s (db.insert không trả promise); map link theo owner ở cấp trang + memo checkStaffSlot; tách bundle (scheduleParsing.ts, runSync lazy, syncConfig/syncStatus, seed lazy).
  - [x] Main kiểm chứng 2026-12-01: typecheck sạch, 345/345 test, build OK, chunk chính 1,030 → 547 kB.
- [x] User đã làm (2026-12-01): chạy ALL_MIGRATIONS.sql 0001–0008 OK (35 bảng RLS on, 4 assignment_roles, 1 app_settings, 2 bucket); tạo admin (staff + Auth user, Auto Confirm); Sheet mới là Google Trang tính gốc ID `1ESQYZ-3hEgi9os1KL5oC7n1HG2gIg0jPsHd1EZhChi4` (tab Cúp C1/C2/C3 gid=1665464634), share viewer; Google Sheets API đã bật. Auth Site URL = http://localhost:5173 (cần thêm domain Vercel sau).
- [x] Kiểm tra thật: .env đã đổi Sheet ID; 6 bảng Supabase trả 200 []; Auth: signup mở + mailer_autoconfirm=false (nên tắt signup); bucket báo "not found" với anon (cần user xem Dashboard); Sheets API cần Referer (key giới hạn referrer, đúng). 18 tab: 7 tab "Lịch trực thể thao tháng 3..9", 9 tab theo giải, 2 tab "Kế hoạch". CHỈ tab tháng 3 parse được (tab khác cột giờ tên "Thời gian") → 154 trận, 42 HOT. Lỗi ngày: tab tháng 3 ra ngày từ 4/1. 4 dòng ô tên vàng nhưng <60% (play-off WC).
- [x] Sửa parser (commit 9fe908c): nhận cột "Thời gian"; chỉ sync 7 tab "Lịch trực thể thao tháng N" (SYNC_TAB_PATTERN); ngày ghi kiểu tháng/ngày (vd 4/1 = 1/4) được giải bằng tháng của tab + cột Thứ. Parse thật: 674 trận, 141 HOT, 24 dòng skipped (vd tháng 9 dòng 70 F1 Azerbaijan: 24/9 ghi Thứ 6 sai). Main kiểm chứng: typecheck sạch, 358/358 test.
- [ ] Còn mở: tên giải viết khác nhau giữa tab ("Bundesliga" vs "Bundesliga 2025/26", "Giao hữu quốc tế 2026" vs "Giao Hữu Quốc Tế 2026") → tự tạo thành nhiều giải; bucket báo not found với anon (chờ user xem Storage).
- Quyết định user 2026-12-01 (thay mặc định cũ): (1) CHỈ đồng bộ các tab theo giải; user đã ẩn hết tab tháng → chọn tab không ẩn + có header, bỏ tab "Kế hoạch"; (2) HOT = ô tên trận bôi vàng là đủ (bỏ quy tắc 60% cả dòng); (3) tên giải: cách A — tự gộp khác hoa/thường/dấu, bảng ghép tên Sheet → giải do admin chỉnh trong Cài đặt, nút "Xem trước" trước khi đồng bộ thật.
- Supabase: đủ 2 bucket (brand-assets 4 policy, link-thumbs 2 policy), đã tắt sign-up. Thêm nhân viên = thêm vào trang Thành viên (staff, đúng email) + Supabase Auth → Add user cùng email.
- [x] Làm xong 3 quyết định (commit 4b3111b): chỉ tab không ẩn + có header, bỏ "Kế hoạch" (SYNC_TAB_EXCLUDE_PATTERN); HOT = ô Trận vàng; alias tên giải (competitionAlias.ts, SheetAliasesCard trong Cài đặt → Tích hợp), previewScheduleSync + nút "Xem trước". Main kiểm chứng: typecheck sạch, 363/363 test, build OK (547 kB).
  - Parse thật: 6 tab (C1-C2-C3 180, U17 WC 96, Bundesliga 117, AFC CL 193, F1 55, Nations League 82) = 723 trận, 136 HOT, 0 trùng key giữa tab. 8 dòng bỏ qua ở U17 WC dòng 101–108 (thiếu giải/tên trận). 3 tab giải đang ẩn (AFC Women's CL, ASEAN Cup 2026, Laver Cup) không được đồng bộ.
- [x] GitHub: lời mời cho hhnn999 còn "pending" → main chấp nhận qua API (HTTP 204), push OK. origin/main = 4b3111b. Repo đang PUBLIC (không có key trong code; đề xuất chuyển Private).
- [x] Vercel live: https://tv360-hub.vercel.app (build 37s, trang đăng nhập Supabase hiện đúng; /matches trả 200 nhờ rewrite SPA). Supabase Auth: Site URL = domain Vercel; Redirect URLs = localhost:5173 + https://tv360-hub.vercel.app/**.
- [!] Google API key CHƯA cho phép domain Vercel: Referer vercel → 403, localhost → 200. Chờ user thêm `https://tv360-hub.vercel.app/*` vào Website restrictions.
## Yêu cầu 2026-12-04 (lượt 2) — Lịch thi đấu + sự cố quá tải DB
- Sự cố web thật "Failed to fetch": Supabase 500/504 ở GET activity_logs, GET matches. activity_logs 6158 dòng/14 MB trong 1 giờ, 5720 dòng entity='matches' (chỉ 723 trận) → sync ghi log từng trận mỗi lượt.
- [~] Agent A (sonnet, src/data + ActivityPage): API ghi theo lô (insertMany/updateMany/upsertMany, ≤500 dòng/request, opts.log), db.logActivity 1 dòng tóm tắt, chỉ tải 200 log mới nhất + tải thêm khi cuộn, realtime áp payload từng dòng (debounce reload 1.5s), retry 3 lần cho lỗi mạng/5xx/408/429.
- [~] Agent B (sonnet, matches/highlights/dashboard/conflicts + migration 0010): bỏ cột Trạng thái + Highlight; 4 cột vai trò → "Phụ trách chính" (main, bắt buộc) + "Hỗ trợ" (support, "—" khi trống); 4 role cũ is_active=false; chuyển phân công cũ (người 1 → main, người 2 → support, liệt kê trận >2 người); cảnh báo chỉ còn "Trùng N trận cùng khung giờ" (max_parallel_matches=2) + GIỮ trùng lịch bận (chờ user quyết).
- [x] Agent A xong (395 test pass, build OK; đường Supabase chưa test với client giả): API trên `db` — insertMany, updateMany (2 dạng), upsertMany, logActivity, opts.log = boolean | {action, summary}; loadMoreActivityLogs + ACTIVITY_PAGE=200; realtime áp payload (bỏ echo của chính mình, reload debounce 1500 ms); `src/data/retry.ts` (3 lần, 400/1200 ms). updateMany ở Supabase upsert cả dòng → RLS cần quyền insert + update. loadAll vẫn tải đủ matches/assignments/tasks/notifications (1000 dòng/trang).
- [x] Agent B xong (395 test, build OK): conflicts.ts thêm `rules` allow-list + `compactMessages`, `MATCH_UI_RULES` (PARALLEL_EXCEEDED + BUSY_OVERLAP); Board giữ nguyên. Bảng trận: bỏ cột Trạng thái/Highlight; cột "Phụ trách chính" (trống = "Thiếu" đỏ) + "Hỗ trợ" (trống = "—"). missingRoles chỉ cần main. Migration 0010: đổi tên role sẵn có "Trực chính"/"Hỗ trợ" thành code main/support (tạo nếu thiếu), 4 role highlight is_active=false, chuyển người 1 → main / người 2 → support chỉ vào slot trống; trận còn sót có SELECT ở cuối file. Tuần/tháng/agenda: "Chưa phân công" vẫn = không có ai (chưa đổi sang "không có main").
- [x] Agent C xong: sync chỉ ghi trận đổi (patch đúng field), insertMany/updateMany log:false, 1 log 'sync' tóm tắt/lượt; lượt không đổi → 0 ghi, 0 log. Main kiểm chứng: typecheck sạch, 402/402 test, build OK (26 file sửa + 6 file mới, CHƯA commit).
- [x] Review opus trước deploy: BLOCK. CRITICAL: apply.ts BASE createdAt:'' đè `now` trong insertMany → Postgres từ chối → tạo giải/đội/trận mới hỏng. HIGH: updateMany upsert cả dòng cũ → đè sửa của người khác + hồi sinh dòng đã xóa; hoàn tác import đọc từ 200 log mới nhất → hoàn tác thiếu; realtime bỏ thay đổi của người khác nếu đồng hồ máy chạy nhanh. MEDIUM: trước khi chạy 0010 mọi trận báo thiếu Phụ trách chính; retry nhận 23505 → báo lỗi giả. RLS: OK. 0010: idempotent, OK.
- [x] Sửa (sonnet ×2) xong: bỏ BASE + timestamp không bị '' đè; updateMany Supabase = .update().in() theo nhóm patch giống nhau / .update().eq() song song 6, không upsert; undoImport lấy log theo note từ server, thiếu thì dừng; realtime chỉ bỏ echo giống hệt; retry 23505 ở lần thử sau = thành công; resolveMatchRoles có fallback tên "Trực chính"/"Hỗ trợ". Main kiểm chứng: typecheck sạch, 417/417 test, build OK.
- [x] Re-review opus: PASS (0 CRITICAL/HIGH). MEDIUM: apply.ts gửi insert sport/giải/đội/trận cùng lúc → trận mới có thể tới DB trước giải mới → lỗi FK (sẽ gặp ở lần đồng bộ thật đầu tiên). LOW: so echo realtime phụ thuộc thứ tự key; upsertMany để createdAt '' đè giá trị cũ.
- [x] Sửa MEDIUM + 2 LOW: `insertManyAsync`, `applyPlanAsync` (await tuần tự sport → giải → đội → trận), sameJson chuyển sang src/lib/sameJson.ts, upsertMany bỏ *At rỗng. Main kiểm chứng: typecheck sạch, 420/420 test, build OK.
- [~] Delta review opus cho riêng phần này (đường đồng bộ thật đầu tiên) → PASS thì commit + push.
- Quyết định user 2026-12-04: GIỮ cảnh báo trùng lịch bận (MATCH_UI_RULES = PARALLEL_EXCEEDED, BUSY_OVERLAP, DUPLICATE_IN_MATCH, STAFF_INACTIVE). View tuần/tháng/agenda: "Chưa phân công" chỉ khi chưa có ai — đúng hành vi hiện tại, không đổi.
- (cũ) Agent C (sonnet) đang sửa sync — trước đây ghi là: agent C sửa sync (chỉ ghi trận thật sự đổi, 1 log tóm tắt/lượt, ghi theo lô). Sau đó review opus → commit, push, deploy. User chạy 0010 (+0009 nếu chưa).

## Yêu cầu mới 2026-12-04 — Bản tin "Phân công tuần"
- [x] Bảng Phân công tuần xong (chưa commit): AssignmentGrid.tsx viết lại, ?week= trong NewslettersPage, lib.ts (setTaskStaff, assignedCount, STAFF_NONE_LABEL), WorkItems/ClipList có "— Chưa phân công —", bỏ tự điền edit_v. 370/370 test, build OK. Chưa kiểm Supabase mode.
- [x] Review opus: BLOCK — 2 HIGH (RLS 0006 cho mọi non-viewer đổi staff_id; tab Ngày cho producer đổi người), + ?week= sai làm vỡ trang, toast đếm sai, tab giữ tuần cũ, selection không dọn, thiếu scope="col"; ngoài trang: mở tuần ở Supabase = 7 RPC + 14 lần reload, có thể lỗi insert trùng task; việc đã tick vẫn giữ khi đổi người.
- [x] Sửa UI + ensureDays xong; main kiểm chứng: typecheck sạch, 378/378 test, build OK. Commit ef266c0 đã push → Vercel tự deploy. Còn chờ: user chạy 0009 trong SQL Editor; user trả lời có làm tích hợp workload/xung đột (kế hoạch cỡ M ở trên) không.
- (cũ) Sửa UI + ensureDays (sonnet). Quyết định của main: đổi người phụ trách → xóa trạng thái "đã xong" (doneAt/doneBy) của việc đó.
- [x] Migration 0009_newsletter_task_perms.sql viết xong (chưa chạy DB): function + trigger `newsletter_tasks_assign_guard` (BEFORE INSERT OR UPDATE, chạy trước `newsletter_tasks_guard_tick` của 0008). Non-manager đổi staff_id / insert staff_id khác null → lỗi 42501 + thông báo tiếng Việt; manager đổi người → reset done_at/done_by. Service role / SQL editor không bị chặn. Đã nối vào ALL_MIGRATIONS.sql. File có 5 bước kiểm tra tay ở cuối. User phải chạy 0009 trong SQL Editor.
- (mô tả yêu cầu) tab "Phân công tuần" thành bảng phân việc giống Lịch thi đấu (điều hướng tuần ?week=, tự ensureDay 7 ngày khi user sửa được, cột Ngày|Thứ|Giờ|Loại|Tiêu đề|Trạng thái|Phụ trách|Viết|Đọc|Dựng ngang|Dựng dọc, ô "Thiếu" viền đỏ, đã public hiện "—", chọn nhiều dòng + gán hàng loạt, chỉ manager/admin sửa). Sửa lỗi dropdown luôn hiện "Admin" khi staff_id null → thêm "— Chưa phân công —" ở cả 2 tab. Không đổi DB.
- [x] Khảo sát workload/xung đột: hiện CHỈ tính trận. staffWorkload (conflicts.ts:174) + staffStats (reports/aggregations.ts:95) chỉ nhận matches/assignments; checkAssignment (conflicts.ts:55) không biết bản tin; checkStaffSlot (conflicts.ts:331) không biết trận. Board + Lịch của tôi chỉ hiện trận. Kế hoạch cỡ M (chưa làm, chờ user duyệt): helper newsletterIntervals (gộp 1 khoảng/bản tin/người), tham số tùy chọn cho staffWorkload/staffStats (cộng giờ, đếm riêng newsletterCount, KHÔNG cộng vào số trận), CheckAssignmentInput + CheckStaffSlotInput nhận dữ liệu chéo (cảnh báo trùng giờ, nghỉ ngắn), nối vào 3 context builder + ~4 chỗ hiển thị. Rủi ro: cảnh báo HIGH_WORKLOAD hiện có có thể thay đổi.
- [ ] Sau đó: user đăng nhập web thật → Lịch thi đấu → Xem trước → (ghép tên giải nếu cần) → Đồng bộ ngay. Deploy Edge Function link-preview (Supabase CLI) để có ảnh TikTok/FB/IG.
- [!] Push GitHub lỗi 403 (vẫn lỗi sau khi user báo đã cấp quyền — có thể chưa chấp nhận lời mời): máy đăng nhập git bằng `hhnn999`, repo của `nkhanhan1510-debug` (https://github.com/nkhanhan1510-debug/tv360-hub). Remote origin đã thêm. Chờ user mời hhnn999 làm collaborator hoặc đổi credential. 2 commit local chờ push: 0f6b734, 9fe908c.
- [ ] Chưa thấy: link repo GitHub + deploy Vercel (user chưa báo). Commit local 0f6b734 đã sẵn (259 file, không có .env/.claude).
- PHASE 1–5: CODE XONG. Việc còn lại phụ thuộc user: chạy ALL_MIGRATIONS.sql (0001–0008) + tạo admin; chuyển Sheet sang Google Trang tính + bật Sheets API; deploy Edge Function link-preview (cần Supabase CLI) và kiểm tra Deno.resolveDns/DoH bằng `supabase functions serve`.
  - [x] WP4 `src/features/newsletters/` (ensureDay, NEWSLETTER_TASK_KINDS, todayVN/prevDay/nextDay, newsletterProgress, clipsMissingLinks, isReadyToPublish, newsletterInterval) + `checkStaffSlot` trong conflicts.ts + ConflictCode `NEWSLETTER_OVERLAP`. 337 test pass. Lỗi trùng insert từ DB dựa vào store tự reload khi save fail.
- [x] Security review WP7 (opus): 0 CRITICAL, 2 HIGH (allowGeneric lấy từ body; tải ảnh không giới hạn host), 3 MEDIUM, 6 LOW, 2 rủi ro deploy (Deno.resolveDns có thể không có trên Edge Runtime; import supabase-js không pin).
- [x] Sửa WP7: file đã đổi (index/ssrf/providers/og + helpers.ts mới) + migration `0007_link_preview_hardening.sql`. Report của agent sửa không về được main.
- [x] Re-review WP7 (opus): 0 CRITICAL/HIGH; mục 1–12 DONE trừ 5 và 11 PARTIAL. 2 MEDIUM (DoH chỉ fallback khi NotSupported; A lỗi + AAAA ok vẫn qua), 7 LOW.
- [x] Sửa lượt cuối WP7 xong (theo báo cáo, chưa có người kiểm lại; deno chưa chạy). Thêm: bỏ cổng 80 (chỉ https). Sẽ gộp vào review opus toàn Phase 3–5: 8 mục (DoH fallback mọi lỗi trừ NotFound, fail-closed A/AAAA, dải IPv6 thiếu, og.ts tuyến tính, Graph redirect + version env, chỉ https, index link_preview_calls(at), cắt title theo code point).
- Rủi ro deploy còn lại: phải chạy `supabase functions serve` kiểm tra Deno.resolveDns/DoH trước khi phát hành.
  - [x] WP3: tab "Loại poster"/"Loại bản tin" trong CatalogPage; usage.ts chặn xóa loại đang dùng → gợi ý "Ngừng sử dụng"; CatalogTable thêm `activeKey` (loại mới dùng `active` thay vì `isActive`). TDD đúng (2 test fail trước). Chưa có test RTL cho 2 tab.
- [ ] Đợt 3: WP2 Poster UI (sau WP1), WP4 newsletter domain, WP8 thumbnail client (sau WP7) → WP5 Newsletter UI → review opus.
- [ ] Chờ user 4 câu hỏi spec 3–5 (nhiều link/nền tảng cho poster; quyền xem/đổi public bản tin; token Meta; bảng phân công bản tin tuần/ngày + workload).

## Nghiệp vụ cập nhật (docx v2, 2026-11-30)
- Bỏ ràng buộc sáng = châu Âu / chiều = Việt Nam. Loại bản tin là danh mục tùy chỉnh; vẫn 2 bản/ngày, giờ tùy chỉnh.

## Phase 3–5
Chưa bắt đầu. Xem memory `tv360-hub-content-plan`.
