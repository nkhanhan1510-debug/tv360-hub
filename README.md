# TV360 Sports Content Hub

Web app quản lý lịch trực, phân công và sản xuất nội dung Social cho team Thể thao TV360.
Giao diện 100% tiếng Việt, múi giờ **Asia/Ho_Chi_Minh (GMT+7)**.

Stack: Vite + React 18 + TypeScript + Tailwind CSS 3 + React Router 6 + zustand + date-fns(-tz) + Supabase (tùy chọn) + dnd-kit + Recharts + SheetJS + PapaParse + Vitest.

## Tính năng

| Trang | Chức năng chính |
|---|---|
| **Tổng quan** (`/`) | Trận hôm nay / tuần này, độ phủ phân công (chưa phân công, thiếu người, xung đột, đã ghi đè), đầu việc quá hạn, nội dung chờ đăng, tình trạng xác nhận lịch bận. Mỗi thẻ bấm được để mở trang lọc sẵn. |
| **Lịch của tôi** (`/my`) | Ca trực của bản thân (hôm nay / tuần / sắp tới), đầu việc liên quan, xin đổi ca, xuất file lịch `.ics`. |
| **Lịch thi đấu** (`/matches`) | Bảng / tuần / tháng / agenda, bộ lọc nhiều chiều (giải, môn, vòng, kênh, người phụ trách, trạng thái, cờ), tạo / sửa / nhân bản trận, thao tác hàng loạt, xuất CSV / XLSX / ICS. |
| **Import lịch** (`/matches/import`) | Nhập từ CSV / XLSX / dán từ Google Sheets / URL Google Sheet, tự nhận diện cột tiếng Việt, xem trước & báo lỗi từng dòng, chế độ tạo mới / cập nhật, hoàn tác lô import. |
| **Bảng phân công** (`/board`) | Kéo-thả phân công, kiểm tra xung đột (lịch bận, trùng ca, vượt giới hạn song song, chưa xác nhận tuần, khối lượng cao, nghỉ ngắn), ghi đè có lý do, gợi ý tự động, nháp → công bố, so sánh thay đổi, duyệt đổi ca. |
| **Lịch bận** (`/busy`) | Đăng ký lịch bận (lặp lại hàng tuần, qua đêm), xác nhận lịch tuần, ma trận cả team, tra cứu nhanh ai rảnh. |
| **Đầu việc** (`/tasks`) | Kanban / danh sách, sinh đầu việc từ mẫu theo giải, checklist, hạn chót, gợi ý bản ghi xuất bản. |
| **Theo dõi xuất bản** (`/publishing`) | Bài đăng theo nền tảng Social, trạng thái lên lịch / đã đăng, quá hạn. |
| **Giải đấu** (`/competitions`) | Giải, mùa, vòng đấu, bộ nhận diện (logo, link tài nguyên), mẫu đầu việc, thành viên phụ trách, lịch sử. |
| **Báo cáo** (`/reports`) | Khối lượng theo người / giải / kênh, giờ trực, ca đêm, xuất Excel. |
| **Thông báo / Hoạt động** | Thông báo trong app (phân công mới, đổi giờ, nhắc ca, nhắc lịch bận…), nhật ký mọi thay đổi. |
| **Quản trị** (`/admin/*`) | Danh mục (môn, kênh, nền tảng, loại việc, vai trò, đội/VĐV) và thành viên — thêm môn / giải / kênh mới không cần sửa code. |
| **Cài đặt** (`/settings`) | Tham số xung đột, hạn nộp lịch bận, giờ nhắc, giao diện sáng/tối, sao lưu / khôi phục JSON. |

Phân quyền: **Admin** (toàn quyền), **Manager** (lịch, phân công, giải đấu, import), **Producer** (lịch bận & đầu việc của mình), **Viewer** (chỉ xem).

## Cài đặt & chạy

Yêu cầu Node.js 18+.

```bash
npm install
npm run dev        # http://localhost:5173
```

**Đăng nhập demo:** khi chưa cấu hình Supabase, màn hình đăng nhập hiển thị danh sách thành viên mẫu — bấm vào một người để đăng nhập.
**Long** là Admin; 5 thành viên còn lại là Producer (đăng nhập bằng họ để thử phân quyền). Muốn thử vai trò Manager: Quản trị → Thành viên → đổi vai trò.

Dữ liệu demo lưu trong `localStorage` (khóa `tv360hub:v1:<collection>`), đồng bộ giữa các tab. Lần chạy đầu tự tạo dữ liệu mẫu:
3 môn, 5 kênh, 4 nền tảng Social, 6 thành viên, 6 giải đấu (mùa 2026/27), toàn bộ **56 trận UEFA Nations League** (Phụ lục B) kèm phân công.
Cài đặt → Dữ liệu → "Khôi phục dữ liệu demo" xóa toàn bộ và tạo lại dữ liệu mẫu.

## Chế độ Supabase (dữ liệu dùng chung, realtime)

Đặt 2 biến môi trường trong `.env.local` (xem `.env.example`) rồi chạy lại / build lại:

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-public-key>
```

Tóm tắt (chi tiết từng bước ở **[docs/DEPLOY.md](docs/DEPLOY.md)**):
1. Chạy migration `supabase/migrations/0001` → `0003` (bảng, RLS, realtime).
2. (Tùy chọn) nạp dữ liệu mẫu bằng `supabase/seed.sql`. Ở chế độ Supabase, app **không** tự seed và nút "Khôi phục dữ liệu demo" bị tắt.
3. Bật Auth Email/Password và/hoặc Google; cấu hình Redirect URLs.
4. Tạo Admin đầu tiên: dòng `staff` có `email` trùng email đăng nhập và `system_role = 'admin'`.
5. Dữ liệu được tải sau khi đăng nhập, đồng bộ realtime, và bị xóa khỏi bộ nhớ khi đăng xuất. Quyền được thực thi bằng RLS ở DB.
6. Nhắc lịch qua Telegram / email: Edge Function `supabase/functions/daily-reminders` (biến `TELEGRAM_BOT_TOKEN`, `RESEND_API_KEY`, …).
7. Deploy: Vercel (`vercel.json` có sẵn) hoặc Netlify (`public/_redirects` có sẵn) — build `npm run build`, thư mục `dist/`.
8. Sao lưu: Cài đặt → Dữ liệu → "Xuất sao lưu JSON", hoặc `pg_dump` (xem DEPLOY.md mục 10).

## Kiểm thử

```bash
npm test             # = npx vitest run — toàn bộ unit test + smoke test render các trang
npm run typecheck    # = npx tsc --noEmit
npm run build        # kiểm tra TypeScript + build production vào dist/
```

Test chính:
- `src/lib/conflicts.test.ts`, `src/lib/time.test.ts` — 12 trường hợp spec 8.1 về xung đột & thời gian.
- `src/pages/matches/import/*.test.ts` — parser & commit import (Phụ lục B → đúng 56 trận, đúng người phụ trách).
- `src/data/supabaseAdapter.test.ts` — chuẩn hóa timestamptz, `''` → `null` cho khóa ngoại.
- `src/test/smoke.test.tsx` — render mọi route với Admin (jsdom, dữ liệu mẫu), bắt lỗi runtime.

## Cấu trúc thư mục

```
src/
  types/            mô hình dữ liệu (Phụ lục A, camelCase)
  data/             adapter localStorage / Supabase, store zustand (`db`, hooks), seed
  lib/              time (múi giờ), conflicts (thuật toán xung đột), csv/xlsx, cn
  auth/             AuthContext, phân quyền, trang đăng nhập
  services/         notify() …
  features/         nhắc lịch (reminders)
  components/ui/    UI kit (Button, Input, Modal, Toast, …)
  components/shared/ thành phần nghiệp vụ dùng chung (CompetitionBadge, StaffAvatar, …)
  layout/           Sidebar, Topbar, AppLayout
  pages/<feature>/  các trang tính năng
  test/             smoke test
supabase/           migrations, seed.sql, Edge Functions
docs/DEPLOY.md      hướng dẫn triển khai Supabase + Vercel/Netlify
```

Xem `CONTRIBUTING-AGENTS.md` để biết quy ước phát triển.
