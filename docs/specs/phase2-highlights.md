# Phase 2 — Lịch thi đấu Highlights (sync Google Sheet)

Nguồn: spec do Opus lập 2026-11-29. Dùng làm brief cho các subagent Sonnet.

## Thực tế Sheet (id 15q_ippU2Rr9LIOn8MkFIHiUyvOEg0cZ5, native, 1 tab "THÁNG 3")
- Header row có tiêu đề merge ở cột A ("LỊCH TRUYỀN THÔNG… STT TUẦN 1"); header thật ở cột B–O, có khoảng trắng thừa; P–Z rỗng.
- Ngày `1/3/2026` (d/m/y), giờ `0:30`, giờ kết thúc có thể qua nửa đêm (23:30→1:30).
- "Trận" thường "A vs B"; F1 không có đội ("Phiên đua tập 1"). Có dòng trống (STT 86).
- Cột nhân sự là text tự do ("Trung Anh + Long", "Thanh Sơn/Long", "NK").

## 1. Quyết định
- Bỏ qua cột nhân sự Sheet khi phân công; lưu read-only vào `sheetMeta`, hiển thị làm gợi ý. Web là nguồn phân công.
- Khóa ổn định: `syncKey = sha1(norm(competition)|date|norm(title))` (không có giờ → sửa giờ vẫn cùng key). Fallback: cùng competition+title, chưa được claim, lệch ±7 ngày → bắt được sửa ngày.
- Dòng bị xóa khỏi Sheet: set `sheetMissingAt`, ẩn mặc định, không bao giờ tự xóa; dòng quay lại → xóa flag. Manager chỉ xóa được nếu không có assignment/link.
- HOT: sync chỉ ghi `sheetHot`. Priority hiệu lực = `priorityOverride ?? (sheetHot ? 'big' : priority)`. Sync không chạm `priorityOverride`.
- Test vàng (HSV): hue 40–70°, sat ≥ 0.15, value ≥ 0.8; thiếu key RGB = 0 (API bỏ field 0). Đọc `backgroundColorStyle.rgbColor` trước, rồi `backgroundColor`. Nhận #ffff00, #fff2cc, #ffd966; loại trắng, #fce5cd.
- Status: giữ nguyên `MatchStatus`. Thêm `highlightStatus` dẫn xuất: `upcoming` (Chưa diễn ra) / `live` (Đang đá) / `awaiting` (Đã đá – chờ public) / `published` (Đã public: `publishedAt` set hoặc có link HL YouTube).
- Producer chỉ ghi `content_links` → RLS `matches` vẫn chỉ manager.
- Ai sync: chỉ client admin/manager, mỗi 5 phút khi tab đang hiển thị; soft lock `app_settings.scheduleSync.lastRunAt` (bỏ qua nếu client khác chạy trong 4 phút). Unique index `sync_key` là chốt cứng; lỗi trùng key → `reloadCollection('matches')`.
- Tắt đầu việc bằng flag `TASKS_ENABLED = false` trong `src/lib/features.ts`.

## 2. Data model
TS (`src/types/index.ts`):
- `MatchSource` thêm `'sheet'`.
- `Match` thêm: `syncKey?`, `sheetRow?: number`, `sheetHot?: boolean`, `priorityOverride?: MatchPriority|null`, `sheetMeta?: Record<string,string>|null`, `sheetMissingAt?`, `publishedAt?`, `publishedBy?`.
- `AssignmentRole` thêm `code?: string`; 4 code: `hl_cut`, `km_fbyt`, `poster`, `km_tiktok`.
- Mới `ContentLink {ownerType:'match'|'poster'|'newsletter'|'clip', ownerId, slot, url, platform:'facebook'|'youtube'|'tiktok'|'other', thumbnailUrl?, title?, fetchedAt?, createdBy?}`; thêm `contentLinks` vào `EntityMap` + `COLLECTIONS`.
- `AppSettings` thêm `scheduleSync?: {lastRunAt, lastRunBy, lastResult}`.
- Slot trận: `poster_result`, `hl_youtube`, `hl_facebook`, `hl_vertical_facebook`, `hl_vertical_tiktok`, `km_facebook`, `km_youtube`, `km_tiktok`.

Migration `supabase/migrations/0005_highlights_sync.sql`:
- `matches`: thêm cột mới; drop/recreate check `source` có `sheet`; check `priority_override`; unique partial index `sync_key` where not null.
- `assignment_roles`: thêm `code text unique`; insert 4 role `on conflict (code) do nothing`.
- `content_links`: `unique(owner_type, owner_id, slot)`, index (owner_type, owner_id), trigger updated_at, audit, replica identity, realtime publication.
- RLS `content_links`: staff active select; non-viewer insert/update; delete = manager hoặc người tạo.
- `app_settings`: thêm `schedule_sync jsonb`.

## 3. Work packages
Thứ tự: WP0 → {WP1, WP3, WP7} → {WP2, WP4, WP5, WP6}. Không WP nào sửa chung file. WP5 sở hữu drawer; WP7 sở hữu form modal.

**WP0 Foundation** (chạy một mình, đầu tiên)
- Sửa `src/types/index.ts`, `src/data/seed.ts` (4 role có code), `src/vite-env.d.ts`, `.env.example`, `src/data/store.ts` (DEFAULT_SETTINGS).
- Tạo migration 0005; `src/data/ensureHighlightRoles.ts` (gọi sau `loadAll` ở local mode); `src/features/scheduleSync/types.ts` (`ParsedScheduleRow`, `SyncPlan`).
- Test trước: seed có 4 role code; `tableOf('contentLinks') === 'content_links'`.
- Xong khi: typecheck pass, migration apply sạch trên DB mới.

**WP1 Fetch & parse** (sau WP0; song song WP3, WP7) — `src/features/scheduleSync/`
- `sheetsApi.ts`: `GET /v4/spreadsheets/{id}?includeGridData=true&ranges=A1:Z1000&fields=sheets(data(rowData(values(formattedValue,effectiveFormat/backgroundColor,effectiveFormat/backgroundColorStyle))))&key=`
- `gviz.ts`: fallback CSV dùng `parseDelimited` có sẵn.
- `yellow.ts`, `syncKey.ts`.
- `parseSchedule.ts`: dò header row theo ô "Giải đấu" + "Trận", trim header; dùng lại `parseDateCell`, `parseTimeCell`, `splitTeams` từ `src/pages/matches/import/parser.ts`; `durationMin` qua nửa đêm; bỏ dòng trống.
- Test trước: bảng màu vàng ở trên; dò header trên fixture CSV thật (15 dòng đầu); 23:30–1:30 → 120 phút; F1 không "vs"; key không đổi khi đổi giờ.
- Xong khi: fixture parse ~155 dòng, không gọi mạng trong test.

**WP2 Reconcile & apply** (sau WP1)
- `reconcile.ts`: hàm thuần (matches hiện có, rows) → creates / updates / missing / restored; không chạm `priorityOverride`, assignment, link.
- `apply.ts`: tự tạo competition/participant như `src/pages/matches/import/commit.ts`, ghi qua `db`.
- `useScheduleSync.ts`: interval, visibility, role gate, soft lock. `SyncNowButton.tsx`: hiện lần sync cuối + lỗi. Mount hook trong `src/layout/AppLayout.tsx`.
- Test trước: sửa giờ → update cùng match; sửa ngày → khớp qua fallback; xóa dòng → `sheetMissingAt`; dòng quay lại → xóa flag; override sống sót sau sync; apply chạy 2 lần idempotent.
- Xong khi: sync lần 2 ghi 0 thay đổi.

**WP3 Highlight domain logic** (sau WP0) — `src/features/highlights/`
- `status.ts`, `hot.ts` (`effectivePriority`, `isHot`, `sortHotFirstWithinDay`), `roles.ts` (`missingRoles(match, assignments, roles)`), `links.ts` (slot, label, `detectPlatform(url)`).
- Test trước: 4 nhánh status; override thắng `sheetHot`; thứ tự sort; missing roles. Xong khi: 100% branch coverage.

**WP4 List UI** (sau WP3; song song WP5, WP6)
- Sửa `src/pages/matches/components/views.tsx`, `src/pages/matches/lib/filters.ts` (`hotOnly`, `showMissing`), `src/pages/matches/MatchesPage.tsx` (lọc HOT, SyncNowButton).
- Tạo `RoleCell.tsx` (dropdown gọi `assignStaff`/`unassign` có sẵn với role id, hiện UI xung đột), `HotBadge.tsx`.
- Test trước (RTL): dòng HOT có class vàng + badge "🔥 HOT"; cảnh báo đỏ khi thiếu role; chọn dropdown tạo assignment.
- Xong khi: HOT lên đầu trong ngày. Nếu WP2 chưa xong, stub import `SyncNowButton`.

**WP5 Drawer** (sau WP3)
- Sửa `MatchDetailDrawer.tsx`: chip status, toggle HOT override (manager), toggle "Đã public" (manager), bỏ "Sinh theo mẫu" theo flag.
- Tạo `LinksPanel.tsx`: 8 slot upsert vào `contentLinks`.
- Test trước: lưu link HL YouTube → status published; URL sai bị từ chối.

**WP6 Dashboard** (sau WP3)
- Sửa `DashboardPage.tsx`, `widgets.tsx`: thẻ "Trận HOT hôm nay/sắp tới" (3 ngày tới) kèm badge thiếu role.
- Test trước: lọc thẻ với `now` cố định.

**WP7 Tắt đầu việc** (độc lập)
- Tạo `src/lib/features.ts`.
- Sửa `MatchFormModal.tsx` (ẩn mục mẫu, bỏ `generateTasks`), `computeDueReminders.ts` (bỏ mục d, sửa test), `SettingsPage.tsx` (bỏ nhóm "Đầu việc").
- Xong khi: tạo trận sinh 0 task.

## 4. Câu hỏi mở
1. API key `VITE_` lộ ra trình duyệt → phải giới hạn HTTP referrer + chỉ Sheets API.
2. Xác nhận spreadsheets.get chạy được (native Sheet) bằng 1 lệnh gọi thử trước WP1.
3. Mỗi tháng là tab mới hay file mới? Quyết định `VITE_SCHEDULE_SHEET_ID` là 1 id hay danh sách tab.
4. Giải chưa có trong hệ thống: mặc định "Bóng đá" (F1 → đua xe, Futsal → futsal) hay giữ lại chờ admin map?
