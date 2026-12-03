# Phase 3–5 — Poster, Bản tin, Thumbnail thật

Nguồn: spec do Opus lập 2026-11-30, theo nghiệp vụ docx v2 (bỏ ràng buộc sáng = châu Âu / chiều = Việt Nam). Dùng làm brief cho các subagent Sonnet. Định dạng giống `phase2-highlights.md`.

## 1. Quyết định
- Poster tách khỏi slot `poster_result` của trận. Tab Poster có nhóm "Poster kết quả (từ trận)" chỉ đọc, lấy từ `content_links` (`ownerType='match'`, `slot='poster_result'`). Không migrate dữ liệu.
- Loại poster và loại bản tin là danh mục (`poster_types`, `newsletter_types`) quản lý trong CatalogPage. Seed 5 loại poster.
- Link poster / bản tin dùng `content_links`, slot theo nền tảng: `facebook`, `instagram`, `tiktok`, `youtube`, `threads`, `other`. Thêm platform `instagram`. Dùng lại `LinksPanel`.
- Mỗi clip dọc là một bản ghi `newsletter_clips`; link của clip là `content_links` với `ownerType='clip'`, slot `tiktok|facebook|youtube`.
- Bản tin trong ngày tạo lười khi mở ngày: `ensureDay(date)` tạo N bản tin theo `settings.newsletter.defaultSlots`, idempotent nhờ unique `(date, slot_index)`; lỗi trùng → `reloadCollection`.
- Đầu việc bản tin là bảng `newsletter_tasks` (kind, staffId, doneAt, doneBy), không ghép vào `assignments` (match_id NOT NULL). Người viết / đọc / dựng = assignee của task `script` / `voice` / `edit_h`. `edit_v` có assignee riêng, mặc định bằng người dựng.
- Xung đột: thêm hàm thuần `checkStaffSlot()` vào `src/lib/conflicts.ts` (busySlots + bản tin cùng giờ). Chỉ cảnh báo. Không sửa `checkAssignment`.
- Clip có `assigneeId` + `status` (2 field nullable) để biết clip nào thiếu link.
- Thumbnail: YouTube tính ở client; nền tảng khác qua Edge Function `link-preview`, ảnh copy vào bucket `link-thumbs`. Local mode: chỉ YouTube + dán ảnh thủ công.

## 2. Data model
TS (`src/types/index.ts`):
- `ContentLinkPlatform` thêm `'instagram'`. `ContentLink` thêm `thumbSource?: 'auto'|'manual'|null`, `fetchError?: string|null`.
- `PosterType {name, color?, active, sortOrder}`
- `Poster {typeId, title, competitionId?, matchId?, designerId?, publishDate: DateStr, note?, thumbnailUrl?, createdBy?}`
- `NewsletterType {name, color?, active, sortOrder}`
- `Newsletter {date: DateStr, slotIndex: number, time: 'HH:mm', typeId?, title?, status: 'draft'|'published', publishedAt?}`
- `NewsletterTaskKind = 'script'|'voice'|'edit_h'|'edit_v'`
- `NewsletterTask {newsletterId, kind, staffId?, doneAt?, doneBy?}`
- `NewsletterClip {newsletterId, order, title, assigneeId?, status: 'todo'|'done', thumbnailUrl?}`
- `AppSettings.newsletter?: {defaultSlots: string[] /* ['07:00','17:00'] */, durationMin: number}`
- Collections mới trong `EntityMap` + `COLLECTIONS`: `posterTypes`, `posters`, `newsletterTypes`, `newsletters`, `newsletterTasks`, `newsletterClips`.

Migration `supabase/migrations/0006_posters_newsletters.sql` (idempotent, nối vào `ALL_MIGRATIONS.sql`):
- `poster_types`, `newsletter_types`: unique name; seed 5 loại poster (Fact/News, Lịch thi đấu, Trước trận, Quotes, Content) + 2 loại bản tin mẫu, `on conflict do nothing`.
- `posters`: index (publish_date), (designer_id). `newsletters`: unique (date, slot_index), check định dạng time. `newsletter_tasks`: unique (newsletter_id, kind). `newsletter_clips`.
- Mọi bảng mới: trigger updated_at, realtime publication, replica identity. Trigger xóa con: newsletter → tasks/clips/content_links; clip/poster → content_links.
- `content_links`: drop/recreate check platform có `instagram`; thêm `thumb_source`, `fetch_error`.
- `app_settings`: thêm `newsletter jsonb`.
- RLS: danh mục — staff select, manager ghi; posters/newsletters/clips — staff select, non-viewer insert/update, delete = manager hoặc created_by; newsletter_tasks — non-viewer update.
- `link_preview_calls(staff_id, at)` cho rate limit, RLS chỉ service role.
- Storage bucket `link-thumbs` (public read, 2 MB, jpeg/png/webp): chỉ service role insert; ảnh dán tay qua policy `authenticated insert` với prefix `manual/`.

## 3. Work packages
Thứ tự: WP0 → {WP1, WP3, WP6, WP7} → {WP2, WP4, WP8} → WP5. Không hai WP song song sửa cùng file.

**WP0 Foundation** (chạy một mình)
- Sửa `src/types/index.ts`, `src/data/seed.ts`, `src/data/store.ts` (DEFAULT_SETTINGS.newsletter), `src/features/highlights/links.ts` (instagram.com, threads.net), `src/pages/matches/components/LinksPanel.tsx` (icon/label instagram).
- Tạo `0006`, cập nhật `supabase/ALL_MIGRATIONS.sql`.
- Test trước: `tableOf('newsletterClips') === 'newsletter_clips'`; `detectPlatform` nhận instagram; seed có 5 loại poster.
- Xong khi: typecheck sạch; `0006` chạy 2 lần trên DB thật không lỗi.

### Phase 3 — Poster
**WP1 Poster domain** (sau WP0) — `src/features/posters/`: `filters.ts` (type/competition/designer/khoảng ngày), `slots.ts` (POSTER_LINK_SLOTS), `resultPosters.ts`.
- Test trước: tổ hợp filter; khoảng ngày theo giờ VN; poster kết quả chỉ lấy slot `poster_result`.

**WP2 Poster UI** (sau WP1) — `src/pages/posters/`: `PostersPage.tsx`, `components/PosterGallery.tsx`, `PosterTable.tsx`, `PosterFormDrawer.tsx` (LinksPanel, CompetitionAvatar, imageUpload). Sửa `App.tsx`, `nav.ts` (route `/posters`).
- Test RTL: chuyển gallery/bảng; filter `?type=`; viewer read-only; nhóm poster kết quả không sửa được.

**WP3 Danh mục** (sau WP0) — sửa `src/pages/admin/CatalogPage.tsx`, `src/pages/admin/lib/usage.ts`: 2 tab loại poster / loại bản tin; chặn xóa loại đang dùng.

### Phase 4 — Bản tin
**WP4 Newsletter domain** (sau WP0) — `src/features/newsletters/`: `ensureDay.ts`, `dayNav.ts`, `progress.ts` (% đầu việc, clip thiếu link), `staffSlot.ts`. Sửa `src/lib/conflicts.ts`: chỉ THÊM `checkStaffSlot({staffId, interval, busySlots, newsletters, tasks, excludeId})`.
- Test trước: ensureDay 2 lần không sinh thêm; đổi defaultSlots không ảnh hưởng ngày đã tạo; bận trùng giờ → warn; 1 người 2 bản tin cùng giờ → warn; giờ VN.

**WP5 Newsletter UI** (sau WP4, WP3) — `src/pages/newsletters/`: `NewslettersPage.tsx` (← Hôm nay →, `?date=`), `NewsletterCard.tsx`, `WorkItems.tsx` (4 checkbox + người/giờ tick, chọn người hiện cảnh báo), `ClipList.tsx` (thêm/sắp xếp clip, LinksPanel `ownerType='clip'`), `AssignmentGrid.tsx` (bảng tuần bản tin × vai trò). Sửa `App.tsx`, `nav.ts` (route `/newsletters`).
- Test: mở ngày → tự tạo 2 bản tin; tick "Dựng bản ngang" lưu doneBy; "Đã public" khi chưa có link ngang → cảnh báo.

**WP6 Settings** (sau WP0) — sửa `src/pages/settings/SettingsPage.tsx`: nhóm "Bản tin" (giờ mặc định, thời lượng). Test: giờ sai định dạng bị chặn.

### Phase 5 — Thumbnail thật
**WP7 Edge Function** (sau WP0) — `supabase/functions/link-preview/index.ts`, `ssrf.ts`, `providers.ts`, `ssrf_test.ts` (Deno).
- Bắt buộc JWT, staff active. Rate limit 30/phút/người qua `link_preview_calls`.
- Allowlist host: youtube, youtu.be, facebook, fb.watch, instagram, tiktok, threads. Generic og:image chỉ khi flag `allowGeneric`.
- Resolve DNS, chặn IP private/loopback/link-local/metadata (IPv4+IPv6), kiểm lại sau mỗi redirect (tối đa 3). Timeout 5s, HTML ≤ 1 MB, ảnh ≤ 2 MB, content-type phải là image.
- Provider: TikTok oEmbed; FB/IG Graph oEmbed nếu có secret `META_OEMBED_TOKEN`, không thì scrape og:image; generic og:image.
- Upload `link-thumbs/{linkId}.jpg`, cập nhật `content_links` bằng service role.
- Test trước: chặn 10.0.0.1, 169.254.169.254, [::1], redirect sang IP private; parse og:image từ fixture.

**WP8 Thumbnail client** (sau WP7, WP0) — `src/features/thumbnails/`: `youtube.ts` (`youtubeId`, `i.ytimg.com/vi/{id}/hqdefault.jpg`, cả Shorts), `fetchPreview.ts` (`supabase.functions.invoke`; local → chỉ YouTube), `useAutoThumb.ts`. Sửa `LinksPanel.tsx`: lưu link xong tự lấy thumbnail; nút "Làm mới" khi lỗi hoặc ảnh > 30 ngày; dán/upload ảnh thủ công (`thumbSource='manual'`, không bị ghi đè).
- Test: 6 dạng URL YouTube; manual không bị ghi đè; local mode không gọi mạng.

**Ý tưởng làm sau (tùy chọn):** kiểm tra link chết hằng tuần → badge "link hỏng"; đếm view YouTube qua Data API; dán nhiều link một lần tự chia slot; báo cáo năng suất poster/bản tin theo người.

## 4. Câu hỏi mở
1. Poster có cần nhiều link cho cùng một nền tảng không (vd 2 page Facebook)? Hiện mỗi nền tảng 1 slot.
2. Viewer có xem tab Bản tin không? Ai ngoài manager được đổi "Đã public"?
3. Có token Meta (App ID + secret) không? Không có → thumbnail FB/IG chỉ khi bài công khai và scrape được.
4. Bảng phân công bản tin xếp theo tuần hay ngày? Có tính bản tin vào workload cùng chỉ số với trận không?
