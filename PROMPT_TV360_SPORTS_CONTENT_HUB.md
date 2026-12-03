# PROMPT DỰ ÁN: TV360 SPORTS CONTENT HUB

> File prompt đầy đủ để dựng **Website động** quản lý lịch trực, phân công và sản xuất nội dung Social cho team Thể thao TV360.
> Dùng được cho **Lovable / Bolt.new / Claude Code / Cursor**. Gửi lần lượt từng PHẦN (Phase), kiểm tra chạy ổn rồi mới gửi phần tiếp theo.
>
> Nguyên tắc cốt lõi: **KHÔNG hardcode bất kỳ danh mục nào** (giải đấu, môn thể thao, kênh phát sóng, nền tảng Social, loại đầu việc, thành viên…). Tất cả đều do Admin thêm / sửa / ẩn ngay trên Website.

---

## MỤC LỤC

0. Bối cảnh & mục tiêu (đọc trước, gửi kèm Phase 1)
1. Phase 1 — Nền tảng: Auth, Database, Danh mục động, Thành viên
2. Phase 2 — Giải đấu động & Bộ nhận diện
3. Phase 3 — Lịch thi đấu + Import Excel/Google Sheet
4. Phase 4 — Lịch bận & Phân công trận (lõi nghiệp vụ)
5. Phase 5 — Đầu việc, Theo dõi xuất bản
6. Phase 6 — Thông báo, Nhắc lịch, Lịch sử hoạt động
7. Phase 7 — Dashboard & Báo cáo
8. Phase 8 — Kiểm thử, sửa lỗi, deploy
9. Phụ lục: Schema DB, dữ liệu mẫu, checklist nghiệm thu

---

## 0. BỐI CẢNH & MỤC TIÊU

```
PROJECT: TV360 SPORTS CONTENT HUB

Bối cảnh:
- Team Sản xuất nội dung Thể thao (Bóng đá, Tennis, Formula 1 và các môn khác trong tương lai)
  trên các nền tảng Social (YouTube, Facebook, TikTok) cho đơn vị truyền hình TV360.
- Sở hữu nhiều bản quyền: Bundesliga, UEFA Champions League, UEFA Nations League, Formula 1,
  AFC Champions League... và sẽ liên tục có thêm giải mới, mùa giải mới.
- Team hiện có 6 người (có thể tăng/giảm). Trung bình ~40 trận/tuần, mỗi người trực ~7–8 trận/tuần.
- Công việc mỗi trận: Highlights, Poster, Best Moment, Họp báo, Score Update, Clip ngắn
  (Shorts/Reels/TikTok)... rồi đăng lên các kênh Social của công ty.
- Hiện đang lập lịch bằng Google Sheet (cột: Ngày | Thứ | Giải đấu | Bảng/Vòng | Trận đấu |
  Thời gian | Phụ trách | Kênh phát sóng). Website phải thay thế được Sheet này.

Mục tiêu:
Xây dựng một WEB APP ĐỘNG, dữ liệu dùng chung thời gian thực cho cả team (không phải demo
localStorage), cho phép:
1. Admin tự thêm không giới hạn: môn thể thao, giải đấu, mùa giải, vòng/bảng đấu, đội/tay đua,
   kênh phát sóng, nền tảng Social, loại đầu việc, thành viên.
2. Nhập lịch thi đấu thủ công hoặc import hàng loạt từ Excel/CSV/Google Sheet.
3. Thành viên đăng ký lịch bận; quản lý phân công linh động theo từng trận, kéo-thả,
   có phát hiện xung đột lịch.
4. Mỗi giải có trang riêng với bộ nhận diện (màu, logo) + link Google Drive.
5. Theo dõi đầu việc và trạng thái xuất bản nội dung.
6. Nhắc lịch trực hằng ngày, thông báo khi lịch thay đổi.
7. Báo cáo khối lượng công việc, xuất CSV/Excel.

Ngôn ngữ giao diện: 100% tiếng Việt.
Múi giờ: Asia/Ho_Chi_Minh (GMT+7) cho toàn bộ hệ thống.
```

---

## 1. PHASE 1 — NỀN TẢNG

```
Build a production-ready internal web application named "TV360 Sports Content Hub".
All UI text must be in Vietnamese. Application timezone: Asia/Ho_Chi_Minh.

## 1.1 TECH STACK
- React + TypeScript + Vite
- Tailwind CSS + shadcn/ui + Lucide icons
- React Router
- TanStack Query (server state, caching, optimistic updates)
- React Hook Form + Zod (form validation)
- date-fns + date-fns-tz (all datetime logic)
- Supabase: Postgres database, Auth, Row Level Security, Realtime, Storage (logos), Edge Functions (reminders)
- @dnd-kit (drag & drop in schedule board)
- Recharts (reports)
- SheetJS (xlsx) + PapaParse (import/export)

Store all datetimes in the DB as timestamptz (UTC). Display and input in Asia/Ho_Chi_Minh.
Create a clean data-access layer (src/services/*) — UI components must never call Supabase directly.
Generate TypeScript types from the DB schema.

## 1.2 VISUAL DESIGN — THEME ĐỎ / TRẮNG
- Primary: Đỏ TV360 #E30613 (hover #B8050F, nền nhạt #FDECEC)
- Background: trắng #FFFFFF, nền phụ #F7F7F8, viền #E5E7EB
- Text: #111827 (chính), #6B7280 (phụ)
- Sidebar: trắng, mục đang chọn nền đỏ nhạt + viền trái đỏ
- Trạng thái: Xanh lá #16A34A (OK), Vàng #F59E0B (cảnh báo), Đỏ (xung đột/lỗi)
- Cảnh báo xung đột lịch dùng nền đỏ nhạt #FDECEC + chữ đỏ đậm
- Mỗi giải đấu có màu nhận diện riêng (do Admin cấu hình) — dùng làm badge/viền trái
  của thẻ trận đấu, KHÔNG thay thế màu chủ đạo của app.
- Font: Inter hoặc Be Vietnam Pro (hỗ trợ tiếng Việt tốt)
- Bảng dữ liệu gọn (compact), responsive desktop / tablet / mobile.
- Hỗ trợ Dark mode (tùy chọn trong Cài đặt).

## 1.3 SIDEBAR
1. Tổng quan
2. Lịch thi đấu
3. Bảng phân công (Schedule Board)
4. Lịch bận
5. Đầu việc
6. Theo dõi xuất bản
7. Giải đấu & Bộ nhận diện
8. Báo cáo
9. Thông báo
10. Quản trị danh mục (chỉ Admin)
11. Cài đặt

## 1.4 AUTH & PHÂN QUYỀN
- Đăng nhập bằng Email/Password và Google (Supabase Auth). Admin mời thành viên qua email.
- Vai trò (lưu trong bảng, có thể mở rộng):
  - Admin: toàn quyền, quản trị danh mục, thành viên, xóa dữ liệu.
  - Manager (Trưởng ca/Người phân công): tạo/sửa trận, phân công, ghi đè xung đột, import lịch.
  - Producer (Thành viên trực): xem lịch, đăng ký lịch bận của mình, cập nhật đầu việc
    và link xuất bản của mình.
  - Viewer: chỉ xem.
- Bảo mật bằng Row Level Security trên DB, KHÔNG chỉ ẩn nút trên giao diện.
- Producer chỉ sửa được busy_slots của chính mình.

## 1.5 QUẢN TRỊ DANH MỤC ĐỘNG (Admin)
Tạo 1 trang "Quản trị danh mục" với các tab, mỗi tab là CRUD đầy đủ
(thêm, sửa, ẩn/kích hoạt, sắp xếp thứ tự kéo-thả, tìm kiếm). Không xóa cứng bản ghi đã được
sử dụng — chỉ cho phép "Ngừng sử dụng" (is_active = false).

- Môn thể thao (sports): tên, icon, loại sự kiện ("đối đầu 2 đội" | "cá nhân/tay đua" | "chặng đua/giải đấu"),
  thời lượng trực mặc định (phút). Ví dụ: Bóng đá 120', Tennis 180', F1 150'.
- Kênh phát sóng (broadcast_channels): tên (TV360+ 4, TV360+ 5, TV360 Thể Thao...), mã, ghi chú.
- Nền tảng Social (social_platforms): tên, icon, URL trang (Fanpage TV360 Thể Thao, YouTube TV360 Thể Thao,
  TikTok TV360 Thể Thao, TikTok TV360 Bóng đá...). Có thể thêm Instagram, Threads... sau này.
- Loại đầu việc (task_types): tên, icon, màu, thời hạn mặc định tương đối so với giờ trận
  (ví dụ Poster: -60 phút; Highlights: +30 phút sau khi kết thúc), nền tảng mặc định.
- Vai trò trong ca trực (assignment_roles): Trực chính, Hỗ trợ, Duyệt nội dung...
- Đội / Tay đua / Vận động viên (participants): tên, tên viết tắt, logo, môn thể thao, quốc gia.
  Cho phép tự động tạo mới khi import lịch nếu chưa tồn tại (có xác nhận).
- Ngày nghỉ / sự kiện đặc biệt (tùy chọn).

## 1.6 THÀNH VIÊN (staff)
Trang quản lý thành viên: họ tên, tên hiển thị ngắn (dùng trong lịch, ví dụ "Trung Anh"),
email, SĐT, avatar, màu đại diện, vai trò hệ thống, môn/giải thường phụ trách,
số trận tối đa/tuần (mặc định 8), trạng thái (Đang làm / Tạm nghỉ / Đã nghỉ).
Tên hiển thị ngắn là duy nhất — dùng để map cột "Phụ trách" khi import Sheet.

Dữ liệu ban đầu (seed) — 6 thành viên:
- Mai Ngọc Long (Long) — Admin/Manager
- Ngô Minh Tú (Tú)
- Phạm Trung Anh (Trung Anh)
- Nguyễn Khánh An (An)
- Vũ Minh Hiếu (Hiếu)
- Nguyễn Mạnh Kiên (Kiên)

## 1.7 YÊU CẦU CHUNG
- Mọi thay đổi dữ liệu đồng bộ realtime cho tất cả người dùng đang mở web (Supabase Realtime).
- Form có validation, thông báo lỗi tiếng Việt, xác nhận trước khi xóa.
- Empty state, loading skeleton, toast thành công/thất bại — không giả lập thành công.
- Không dùng 1 component khổng lồ; chia pages / components / hooks / services / types.
- Tạo file SQL migration + seed riêng (supabase/migrations, supabase/seed.sql).
- Tạo README hướng dẫn cài đặt, biến môi trường, chạy local, deploy.

Implement Phase 1 now: project structure, DB schema (see Appendix A), RLS policies,
auth, layout + sidebar + theme, catalog admin pages, staff management. Write real code.
```

---

## 2. PHASE 2 — GIẢI ĐẤU ĐỘNG & BỘ NHẬN DIỆN

```
Continue the existing project. Do not recreate it or break existing features.

## 2.1 MÔ HÌNH GIẢI ĐẤU (không giới hạn số lượng)
Cấu trúc phân cấp:
  Môn thể thao → Giải đấu (competition) → Mùa giải (season) → Giai đoạn/Vòng/Bảng (stage) → Trận/Sự kiện

- competitions: tên đầy đủ, tên ngắn (UNL, UCL, BUN, F1...), môn thể thao, logo (upload Storage),
  màu chính, màu phụ, mô tả, kênh phát sóng mặc định, nền tảng Social mặc định,
  thời lượng trực mặc định (ghi đè môn thể thao), trạng thái (Đang có bản quyền / Hết bản quyền / Sắp tới),
  thứ tự hiển thị, nhóm (VD: "Các giải Cup châu Âu", "VĐQG", "Đua xe").
- seasons: tên (2026/27), ngày bắt đầu, ngày kết thúc, is_current.
- stages: tên (Bảng A1, Bảng B2, Vòng 1/8, Chặng Monaco GP...), loại (bảng/vòng/chặng), thứ tự.
- Nút "Nhân bản mùa giải": copy cấu hình (stage, task template, link) sang mùa mới.

## 2.2 TRANG CHI TIẾT GIẢI ĐẤU
Header mang màu nhận diện + logo giải. Các tab:
1. Tổng quan: số trận tuần này, trận sắp tới, người đang phụ trách, tiến độ đầu việc.
2. Lịch thi đấu của giải (lọc sẵn).
3. Bộ nhận diện & Tài nguyên — thẻ nổi bật ở đầu trang, gồm danh sách link KHÔNG GIỚI HẠN:
   - Mỗi link: tiêu đề, loại (Brand Assets / Kho sản phẩm / Brand Guideline / Template / Khác),
     URL, mùa giải áp dụng (tùy chọn), ghi chú, người cập nhật, thời gian cập nhật.
   - Nút: "Mở Google Drive", "Sao chép link", "Sửa", "Ẩn".
   - Validate URL (cảnh báo nếu không phải drive.google.com / docs.google.com nhưng vẫn cho lưu).
   - Ghi chú: quyền truy cập phụ thuộc chia sẻ trên Google Drive.
4. Mẫu đầu việc (task templates): danh sách loại đầu việc tự động sinh ra khi tạo trận của giải này
   (VD UNL: Poster trước trận, Score Update, Highlights, Best Moment). Có thể khác nhau theo stage.
5. Thành viên thường phụ trách.
6. Lịch sử thay đổi.

## 2.3 DANH SÁCH GIẢI ĐẤU
Dạng lưới thẻ (logo + màu + số trận tuần này) và dạng bảng. Lọc theo môn, nhóm, trạng thái.
Tìm kiếm nhanh. Nút "Thêm giải đấu" mở wizard 3 bước: Thông tin → Nhận diện → Link tài nguyên & mẫu đầu việc.

## 2.4 SEED
Bundesliga, UEFA Champions League, UEFA Nations League 2026/27 (bảng A1–A4, B1–B4, C1–C4),
AFC Champions League, Formula 1, Tennis (ATP). Link Drive để trống — không bịa URL.
```

---

## 3. PHASE 3 — LỊCH THI ĐẤU + IMPORT

```
Continue the existing project. Do not break existing features.

## 3.1 TRẬN / SỰ KIỆN (matches)
Trường dữ liệu:
- Giải đấu, mùa giải, stage (Bảng/Vòng/Chặng)
- Kiểu sự kiện: đối đầu (đội nhà vs đội khách) hoặc sự kiện đơn (VD "F1 – Monaco GP – Đua chính")
- Tiêu đề (tự sinh "Hà Lan vs Đức", cho phép sửa)
- Thời gian bắt đầu (datetime, GMT+7)
- Thời lượng trực (phút) — mặc định lấy từ giải → môn; cho phép chỉnh từng trận
- Giờ kết thúc dự kiến = bắt đầu + thời lượng (tự tính)
- Thời gian trực trước trận / sau trận (buffer, phút, mặc định 0) — dùng cho kiểm tra xung đột
- Kênh phát sóng (1 hoặc nhiều)
- Nền tảng Social cần đăng
- Số nhân sự cần (mặc định 1)
- Ưu tiên: Thường / Cao / Big match
- Trạng thái: Dự kiến / Đã xác nhận / Đang diễn ra / Đã kết thúc / Hoãn / Hủy
- Ghi chú, nguồn dữ liệu (thủ công / import + tên file)

QUAN TRỌNG về giờ đêm: Trận "1:45 Thứ Sáu 25/9" là 01:45 ngày 25/9 (đêm Thứ Năm rạng sáng Thứ Sáu).
Lịch phải hiển thị nhãn phụ "Đêm T5 → rạng sáng T6" cho các trận từ 00:00–05:59 để tránh nhầm.
Hỗ trợ trận kéo dài qua nửa đêm.

## 3.2 CÁC CHẾ ĐỘ XEM
1. Bảng (Table): giống Google Sheet hiện tại — cột Ngày | Thứ | Giải | Bảng | Trận | Giờ | Phụ trách | Kênh.
   Cho phép sửa nhanh inline (giờ, kênh, phụ trách), chọn nhiều dòng để thao tác hàng loạt
   (gán người, đổi kênh, đổi trạng thái, xóa).
2. Lịch tuần (Week): cột = ngày, trận hiển thị theo khung giờ, màu theo giải.
3. Lịch tháng (Month).
4. Danh sách theo ngày (Agenda) — tối ưu mobile.
Bộ lọc: khoảng ngày, môn, giải, stage, kênh, người phụ trách, trạng thái, "chưa phân công", "có xung đột".
Lưu bộ lọc trên URL để chia sẻ link. Điều hướng Tuần trước / Tuần này / Tuần sau.

## 3.3 TẠO / SỬA TRẬN
- Form tạo nhanh + form đầy đủ. Chọn giải → tự điền kênh, thời lượng, nền tảng mặc định.
- Chọn đội từ danh mục participants (autocomplete, tạo mới nhanh).
- Nhân bản trận, tạo trận lặp (VD: mỗi vòng).
- Khi tạo trận: tự sinh đầu việc theo task template của giải (có thể bỏ chọn).
- Khi đổi giờ trận đã phân công: chạy lại kiểm tra xung đột + gửi thông báo cho người được phân công.
- Phát hiện trùng lặp: cùng giải + cùng 2 đội + cùng ngày → cảnh báo.

## 3.4 IMPORT LỊCH HÀNG LOẠT (rất quan trọng)
Nguồn: file .xlsx, .csv, hoặc dán link Google Sheet (public/export CSV), hoặc copy-paste từ Sheet.
Wizard 4 bước:
1. Tải file / dán dữ liệu → chọn sheet/tab.
2. Ghép cột (column mapping): tự nhận diện các tiêu đề tiếng Việt thường gặp
   ("Ngày", "Thứ", "Giải đấu", "Bảng", "Trận đấu", "Thời gian", "Phụ trách", "Kênh"),
   cho phép chỉnh tay. Lưu mapping thành "mẫu import" để dùng lại.
   Tách "Hà Lan vs Đức" thành đội nhà / đội khách (hỗ trợ "vs", "-", "v").
   Năm: nếu Ngày chỉ có "25/9" thì lấy năm từ mùa giải đang chọn.
3. Xem trước & kiểm tra: tô đỏ dòng lỗi (sai ngày giờ, giải không tồn tại, người phụ trách không khớp
   tên hiển thị, kênh không tồn tại, trùng trận đã có). Cho phép: tạo mới danh mục còn thiếu,
   bỏ qua dòng, sửa trực tiếp trong bảng xem trước.
4. Xác nhận import → tạo trận + phân công (nếu có cột Phụ trách) + đầu việc mẫu.
   Hiển thị kết quả: X trận tạo mới, Y cập nhật, Z bỏ qua, W xung đột lịch.
Hỗ trợ chế độ "Cập nhật nếu đã tồn tại" (match theo giải + đội + ngày).
Có thể hoàn tác (undo) một lần import trong 24h.

## 3.5 EXPORT
Xuất lịch đang lọc ra Excel/CSV đúng định dạng Sheet hiện tại, và xuất ảnh/PDF lịch tuần
để gửi nhóm chat. Xuất file .ics để thành viên thêm vào Google Calendar.
```

---

## 4. PHASE 4 — LỊCH BẬN & PHÂN CÔNG TRẬN (LÕI NGHIỆP VỤ)

```
Continue the existing project. This is the most important phase — implement the logic carefully.

## 4.1 LỊCH BẬN (busy_slots)
Quy tắc: Thành viên đăng ký KHOẢNG THỜI GIAN BẬN. Quản lý phân công theo trận. Thành viên không
tự nhận trận qua module này.
- Lịch tuần dạng lưới, kéo chuột để tạo khung bận, kéo để sửa, click để xóa.
- Mỗi khung: thời gian bắt đầu, kết thúc (hỗ trợ qua đêm), lý do (tùy chọn), loại (Bận cá nhân / Nghỉ phép / Ốm / Khác).
- Lịch bận lặp lại (VD: mỗi Thứ Ba 18:00–21:00 trong 4 tuần).
- Sao chép lịch bận tuần trước sang tuần này.
- "Xác nhận lịch tuần": thành viên bấm xác nhận đã đăng ký xong lịch bận cho tuần X.
- Hạn chốt đăng ký (cấu hình trong Cài đặt, VD Chủ Nhật 20:00 tuần trước). Sau hạn chốt,
  thành viên vẫn sửa được nhưng hệ thống đánh dấu "Đăng ký muộn" và thông báo cho Manager.
- Manager xem ma trận: hàng = thành viên, cột = ngày/khung giờ; hiển thị bận (xám/đỏ),
  đã có ca trực (màu giải), còn trống (trắng), chưa xác nhận (viền vàng nét đứt).
- Tra cứu nhanh: chọn 1 thời điểm (VD 18:00 30/10) → danh sách ai Online (rảnh) / Offline (bận) / Đang trực trận khác.

## 4.2 BẢNG PHÂN CÔNG (Schedule Board) — linh động
Màn hình chính của Manager:
- Bên trái: danh sách trận chưa đủ người trong tuần (lọc theo giải/ngày).
- Bên phải: lưới thành viên × ngày, mỗi ô hiển thị các trận đã nhận + khung bận.
- Kéo-thả trận vào thành viên để phân công; kéo giữa các thành viên để đổi người;
  kéo ra ngoài để gỡ phân công.
- Khi đang kéo: ô của từng thành viên đổi màu theo kết quả kiểm tra xung đột (xanh/vàng/đỏ).
- Phân công nhanh: chọn nhiều trận → "Gán cho..." hoặc "Đề xuất tự động".
- Chế độ "Bản nháp": Manager sắp xếp xong mới bấm "Công bố lịch tuần" → lúc đó mới gửi thông báo.
  Có thể so sánh bản nháp với lịch đã công bố.
- Đổi ca giữa thành viên: Producer gửi yêu cầu đổi ca cho người khác → người kia chấp nhận →
  Manager duyệt (có thể bật/tắt bước duyệt trong Cài đặt).

## 4.3 PHÂN CÔNG CHI TIẾT 1 TRẬN
Modal trận: thông tin trận, danh sách TẤT CẢ thành viên đang làm việc kèm trạng thái:
- Xanh: rảnh hoàn toàn.
- Vàng: chưa xác nhận lịch tuần / vượt số trận tối đa / workload cao hơn trung bình team / trực liền ca.
- Đỏ: trùng lịch bận / trùng ca trực khác.
Sắp xếp: xanh trước, sau đó vàng, đỏ cuối. Hiển thị số trận & số giờ tuần này của từng người.
Chọn vai trò (Trực chính / Hỗ trợ / Duyệt). Một người không được chọn 2 lần trong cùng trận.

## 4.4 THUẬT TOÁN XUNG ĐỘT (viết thành module thuần, có unit test)
Khoảng trực của trận = [start - buffer_before, start + duration + buffer_after).
Hai khoảng giao nhau khi: aStart < bEnd AND aEnd > bStart. (Kết thúc 22:00 và bắt đầu 22:00 KHÔNG xung đột.)
Kiểm tra cho mỗi phân công:
A. Trùng lịch bận của thành viên → ĐỎ
B. Trùng ca trực khác của thành viên → ĐỎ
   (Ngoại lệ cấu hình được: cho phép 1 người trực song song N trận cùng giờ — vì thực tế
   1 người thường trực 2 trận cùng khung 1:45. Cài đặt "Số trận song song tối đa" mặc định = 2;
   vượt quá mới ĐỎ, trong giới hạn thì VÀNG "trực song song".)
C. Trùng người trong cùng trận → CHẶN
D. Chưa xác nhận lịch tuần → VÀNG
E. Vượt số trận tối đa/tuần hoặc số giờ cao hơn trung bình team > 30% → VÀNG
F. Nghỉ giữa 2 ca < X giờ (cấu hình, mặc định 0 = tắt) → VÀNG

Ghi đè (override): chỉ Manager/Admin; phải xem chi tiết xung đột, tick xác nhận và nhập lý do bắt buộc.
Phân công vẫn giữ nhãn "Ghi đè xung đột" + lý do, hiển thị trong lịch sử.

## 4.5 ĐỀ XUẤT PHÂN CÔNG TỰ ĐỘNG (gợi ý, không tự lưu)
Cho 1 trận hoặc cả tuần: chọn người xanh có ít giờ trực nhất, ưu tiên người thường phụ trách giải đó,
gom trận cùng khung giờ cho cùng 1 người (trực song song), cân bằng số trận giữa mọi người.
Hiển thị bảng đề xuất → Manager sửa → bấm "Áp dụng". Không bao giờ tự lưu khi chưa xác nhận.

## 4.6 TRANG "LỊCH CỦA TÔI"
Producer thấy: ca trực hôm nay / tuần này, giải, kênh, đầu việc, link Bộ nhận diện của giải
(mở 1 chạm), nút đăng ký bận, yêu cầu đổi ca. Đồng bộ Google Calendar qua link .ics cá nhân.
```

---

## 5. PHASE 5 — ĐẦU VIỆC & THEO DÕI XUẤT BẢN

```
Continue the existing project. Do not break existing features.

## 5.1 ĐẦU VIỆC (tasks)
- Mỗi trận có nhiều đầu việc; sinh tự động từ task template của giải, hoặc thêm thủ công.
- Trường: tiêu đề, trận, giải, loại đầu việc (từ danh mục động), người phụ trách (mặc định = người trực chính),
  deadline (tự tính theo mốc tương đối của loại đầu việc), ưu tiên, trạng thái, ghi chú,
  link sản phẩm (Drive), checklist con.
- Trạng thái: Chưa bắt đầu / Đang làm / Chờ duyệt / Cần sửa / Hoàn thành / Bỏ qua.
- Chế độ xem: Kanban theo trạng thái (kéo-thả), Danh sách, Theo trận.
- Quá hạn hiển thị đỏ. Kết thúc trận KHÔNG tự hoàn thành đầu việc.
- Khi đổi người trực chính: hỏi có chuyển các đầu việc chưa xong sang người mới không.

## 5.2 THEO DÕI XUẤT BẢN (publishing_records)
- Mỗi bản ghi: trận, đầu việc liên quan, tiêu đề nội dung, loại nội dung, nền tảng (danh mục động),
  trang/kênh đăng (VD Fanpage TV360 Thể Thao), người phụ trách, giờ đăng dự kiến, giờ đăng thực tế,
  trạng thái (Chưa lên lịch / Đã lên lịch / Đã đăng / Lỗi / Gỡ / Hủy), URL bài đăng, ghi chú.
- Khi task "Hoàn thành" → gợi ý tạo bản ghi xuất bản cho các nền tảng mặc định của giải.
- Lọc theo nền tảng, giải, ngày, người. Nút mở URL bài đăng.
- Đây là hệ thống THEO DÕI, không tự đăng lên MXH. (Để sẵn chỗ cho tích hợp API thống kê view sau này.)
```

---

## 6. PHASE 6 — THÔNG BÁO, NHẮC LỊCH, LỊCH SỬ

```
Continue the existing project.

## 6.1 THÔNG BÁO TRONG APP (realtime)
Chuông thông báo + trang Thông báo. Sự kiện:
- Được phân công mới / bị gỡ / đổi trận; lịch tuần được công bố.
- Trận đổi giờ, hoãn, hủy.
- Xung đột lịch phát sinh (VD thành viên đăng ký bận trùng ca đã được giao) → báo Manager.
- Yêu cầu đổi ca.
- Đầu việc sắp đến hạn / quá hạn.
- Nhắc đăng ký lịch bận trước hạn chốt.
Đánh dấu đã đọc / đọc tất cả. Mỗi người tự bật/tắt từng loại trong Cài đặt cá nhân.

## 6.2 NHẮC LỊCH TỰ ĐỘNG (Supabase Edge Function + pg_cron)
- 08:00 mỗi ngày: gửi mỗi thành viên tóm tắt ca trực trong 24h tới (kể cả trận đêm 1:45).
- Trước mỗi ca X phút (mặc định 60): nhắc ca sắp bắt đầu, kèm link Bộ nhận diện của giải.
- Thứ Bảy 10:00: nhắc ai chưa xác nhận lịch bận tuần sau.
Kênh gửi (cấu hình, làm theo thứ tự ưu tiên): In-app (bắt buộc) → Email (Resend/SMTP)
→ Telegram Bot hoặc Zalo OA / Discord / Google Chat webhook (tùy chọn, để biến môi trường).
Nếu chưa cấu hình kênh ngoài, chỉ gửi in-app và hiển thị rõ trong Cài đặt.
Tránh gửi trùng: lưu log đã gửi (notification_deliveries).

## 6.3 LỊCH SỬ HOẠT ĐỘNG (activity_logs)
Ghi lại: ai, lúc nào, hành động gì, dữ liệu trước/sau (JSON) cho: trận, phân công, ghi đè + lý do,
lịch bận, link Drive, đầu việc, import, danh mục. Lọc theo người / loại / thời gian.
Dùng DB trigger để không bỏ sót.
```

---

## 7. PHASE 7 — DASHBOARD & BÁO CÁO

```
Continue the existing project.

## 7.1 TỔNG QUAN (Dashboard) — mọi số liệu tính từ DB, không hardcode
- Số trận hôm nay / tuần này; chưa phân công; thiếu người; có xung đột; đã ghi đè.
- Ca trực hôm nay theo dòng thời gian (timeline), đánh dấu trận đang diễn ra.
- Trận 48h tới.
- Khối lượng từng thành viên tuần này (số trận, số giờ, so với giới hạn).
- Đầu việc quá hạn, nội dung chờ đăng.
- Ai chưa xác nhận lịch bận tuần sau.
- Thao tác nhanh: Thêm trận, Import lịch, Đăng ký bận, Mở Bảng phân công.
Click vào chỉ số → chuyển trang với bộ lọc tương ứng.
Producer thấy phiên bản "Của tôi".

## 7.2 BÁO CÁO (chọn tuần / tháng / khoảng ngày)
- Số trận & số giờ trực theo thành viên (biểu đồ cột), độ cân bằng workload.
- Số trận theo giải / môn / kênh phát sóng.
- Đầu việc hoàn thành vs tồn, tỷ lệ đúng hạn theo người và loại đầu việc.
- Số nội dung đã đăng theo nền tảng.
- Số xung đột, số lần ghi đè, số lần đổi ca.
- Bảng chấm công trực đêm (trận 00:00–05:59) theo người — phục vụ tính phụ cấp.
Xuất CSV/Excel cho mọi báo cáo.
```

---

## 8. PHASE 8 — KIỂM THỬ, SỬA LỖI, DEPLOY

```
Audit and fix the existing TV360 Sports Content Hub. Do not redesign or add unrelated features.
Inspect the real source code and run the real workflows.

## 8.1 UNIT TEST (Vitest) cho module xung đột & thời gian
1. Bận 18:00–22:00, trận 20:00–22:00 → ĐỎ.
2. Bận 18:00–22:00, trận 17:00–19:00 → ĐỎ (giao một phần).
3. Ca 20:00–22:00, ca mới 21:00–23:00 → xung đột ca (vượt giới hạn song song nếu = 1).
4. Ca kết thúc 22:00, ca mới bắt đầu 22:00 → KHÔNG xung đột.
5. 2 trận cùng 01:45, giới hạn song song = 2 → VÀNG; trận thứ 3 cùng giờ → ĐỎ.
6. Đổi thời lượng 120 → 150 phút → giờ kết thúc & xung đột tính lại.
7. Trận 23:00 thời lượng 120' → kết thúc 01:00 ngày hôm sau.
8. Chưa xác nhận lịch tuần → VÀNG.
9. Ghi đè không nhập lý do → chặn; có lý do → lưu, giữ nhãn cảnh báo.
10. Chọn 1 người 2 lần trong cùng trận → chặn.
11. Import "25/9 | T6 | ... | 1:45" với mùa 2026/27 → 2026-09-25T01:45+07:00.
12. Import tên phụ trách không tồn tại → dòng lỗi, không tạo phân công.

## 8.2 KIỂM TRA LUỒNG (E2E — Playwright nếu có thể)
- Admin thêm 1 môn thể thao mới (VD Bóng chuyền) + 1 giải mới + kênh mới → tạo trận → phân công → hoạt động bình thường
  mà KHÔNG cần sửa code.
- Import file lịch UNL mẫu (Phụ lục B) → đúng 56 trận, đúng người phụ trách.
- 2 trình duyệt đăng nhập 2 user khác nhau: phân công ở A → B thấy realtime + nhận thông báo.
- Producer không sửa được lịch bận của người khác (kiểm tra cả qua API, không chỉ UI).
- Refresh trang không mất dữ liệu. Mọi nút chính đều có chức năng.
- Responsive trên mobile 375px.

## 8.3 DEPLOY
- Build không lỗi TypeScript/ESLint.
- Deploy frontend lên Vercel/Netlify (hoặc hosting của Lovable/Bolt), DB trên Supabase.
- README: biến môi trường (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, RESEND_API_KEY,
  TELEGRAM_BOT_TOKEN...), cách tạo Admin đầu tiên, cách backup DB.
Báo cáo trung thực test nào pass / fail. Không nói pass khi chưa chạy.
```

---

## 9. PHỤ LỤC

### Phụ lục A — Schema cơ sở dữ liệu (Postgres / Supabase)

```
-- Danh mục
sports(id, name, icon, event_kind['head_to_head'|'individual'|'race'], default_duration_min, sort_order, is_active)
broadcast_channels(id, name, code, note, sort_order, is_active)
social_platforms(id, name, icon, page_url, sort_order, is_active)
task_types(id, name, icon, color, deadline_anchor['start'|'end'], deadline_offset_min, default_platform_ids uuid[], sort_order, is_active)
assignment_roles(id, name, sort_order, is_active)
participants(id, sport_id, name, short_name, logo_url, country, is_active)

-- Giải đấu
competitions(id, sport_id, name, short_name, group_name, logo_url, primary_color, secondary_color,
             description, default_duration_min, default_channel_ids uuid[], default_platform_ids uuid[],
             license_status, sort_order, is_active, created_at, updated_at)
seasons(id, competition_id, name, start_date, end_date, is_current)
stages(id, season_id, name, kind['group'|'round'|'race'|'other'], sort_order)
competition_links(id, competition_id, season_id null, title, kind['brand_assets'|'content_archive'|'guideline'|'template'|'other'],
                  url, note, is_active, updated_by, updated_at)
task_templates(id, competition_id, stage_id null, task_type_id, is_default_selected, sort_order)

-- Nhân sự
staff(id, auth_user_id, full_name, display_name UNIQUE, email, phone, avatar_url, color,
      system_role['admin'|'manager'|'producer'|'viewer'], max_matches_per_week, status, preferred_competition_ids uuid[])

-- Lịch
matches(id, competition_id, season_id, stage_id, home_participant_id, away_participant_id, title,
        start_at timestamptz, duration_min, end_at (generated), buffer_before_min, buffer_after_min,
        required_staff, priority, status, note, source, import_batch_id, created_by, created_at, updated_at)
match_channels(match_id, channel_id)
match_platforms(match_id, platform_id)

busy_slots(id, staff_id, start_at, end_at, kind, reason, recurrence_rule null, created_at)
availability_confirmations(id, staff_id, week_start date, confirmed_at, is_late)

assignments(id, match_id, staff_id, role_id, status['draft'|'published'|'completed'|'reassigned'|'cancelled'],
            has_conflict, conflict_details jsonb, override_reason, overridden_by, created_at, updated_at,
            UNIQUE(match_id, staff_id))
shift_swap_requests(id, assignment_id, from_staff_id, to_staff_id, status, note, created_at, resolved_at)
schedule_publications(id, week_start, published_by, published_at, note)

-- Sản xuất
tasks(id, match_id, competition_id, task_type_id, title, assignee_id, deadline_at, priority, status,
      note, asset_url, checklist jsonb, created_at, updated_at)
publishing_records(id, match_id, task_id, title, content_type, platform_id, page_name, owner_id,
                   scheduled_at, published_at, status, post_url, note)

-- Hệ thống
import_batches(id, file_name, source, mapping jsonb, stats jsonb, created_by, created_at, reverted_at)
import_mappings(id, name, mapping jsonb)
notifications(id, recipient_id, type, title, body, link, is_read, created_at)
notification_deliveries(id, notification_id, channel, status, sent_at, error)
notification_preferences(staff_id, type, in_app, email, telegram)
activity_logs(id, actor_id, entity, entity_id, action, before jsonb, after jsonb, created_at)
app_settings(key, value jsonb)  -- hạn chốt lịch bận, số trận song song tối đa, giờ nhắc lịch...
```

### Phụ lục B — Dữ liệu mẫu để seed / test import (UEFA Nations League 2026/27)

Kênh đăng: Fanpage TV360 Thể Thao, YouTube TV360 Thể Thao, TikTok TV360 Thể Thao, TikTok TV360 Bóng đá.
Kênh phát sóng: TV360+ 4, TV360+ 5, TV360+ 6, TV360+ 7.

```csv
Ngày,Thứ,Giải đấu,Bảng,Trận đấu,Thời gian,Phụ trách,Kênh
25/9,T6,UEFA Nations League 2026/27,A2,Hà Lan vs Đức,1:45,Tú,TV360+ 5
25/9,T6,UEFA Nations League 2026/27,A2,Serbia vs Hy Lạp,1:45,Tú,TV360+ 7
25/9,T6,UEFA Nations League 2026/27,A4,Na Uy vs Đan Mạch,1:45,An,TV360+ 6
25/9,T6,UEFA Nations League 2026/27,A4,Bồ Đào Nha vs Xứ Wales,1:45,An,TV360+ 4
25/9,T6,UEFA Nations League 2026/27,B2,Gruzia vs Bắc Ireland,23:00,An,TV360+ 6
25/9,T6,UEFA Nations League 2026/27,C2,Armenia vs Latvia,23:00,An,TV360+ 7
26/9,T7,UEFA Nations League 2026/27,A1,Italy vs Bỉ,1:45,Trung Anh,TV360+ 4
26/9,T7,UEFA Nations League 2026/27,A1,Thổ Nhĩ Kỳ vs Pháp,1:45,Hiếu,TV360+ 5
26/9,T7,UEFA Nations League 2026/27,B2,Hungary vs Ukraine,1:45,Hiếu,TV360+ 7
26/9,T7,UEFA Nations League 2026/27,B4,Thụy Điển vs Romania,1:45,Trung Anh,TV360+ 6
26/9,T7,UEFA Nations League 2026/27,B1,Slovenia vs Scotland,20:00,Trung Anh,TV360+ 4
26/9,T7,UEFA Nations League 2026/27,C4,Iceland vs Estonia,23:00,Trung Anh,TV360+ 7
27/9,CN,UEFA Nations League 2026/27,A3,Cộng hòa Séc vs Croatia,1:45,Hiếu,TV360+ 4
27/9,CN,UEFA Nations League 2026/27,A3,Anh vs Tây Ban Nha,1:45,Tú,TV360+ 5
27/9,CN,UEFA Nations League 2026/27,B1,Bắc Macedonia vs Thụy Sĩ,1:45,Tú,TV360+ 7
27/9,CN,UEFA Nations League 2026/27,C1,Albania vs Belarus,1:45,Hiếu,TV360+ 6
27/9,CN,UEFA Nations League 2026/27,A2,Serbia vs Hà Lan,23:00,Hiếu,TV360+ 5
27/9,CN,UEFA Nations League 2026/27,A4,Đan Mạch vs Xứ Wales,23:00,Trung Anh,TV360+ 4
27/9,CN,UEFA Nations League 2026/27,B3,Áo vs Kosovo,23:00,Trung Anh,TV360+ 7
28/9,T2,UEFA Nations League 2026/27,A2,Đức vs Hy Lạp,1:45,An,TV360+ 5
28/9,T2,UEFA Nations League 2026/27,A4,Na Uy vs Bồ Đào Nha,1:45,An,TV360+ 4
28/9,T2,UEFA Nations League 2026/27,B2,Gruzia vs Ukraine,23:00,Tú,TV360+ 7
28/9,T2,UEFA Nations League 2026/27,C2,Armenia vs Montenegro,23:00,Tú,TV360+ 6
29/9,T3,UEFA Nations League 2026/27,A1,Bỉ vs Pháp,1:45,Trung Anh,TV360+ 4
29/9,T3,UEFA Nations League 2026/27,A1,Thổ Nhĩ Kỳ vs Italy,1:45,Hiếu,TV360+ 5
29/9,T3,UEFA Nations League 2026/27,B2,Bắc Ireland vs Hungary,1:45,Trung Anh,TV360+ 7
29/9,T3,UEFA Nations League 2026/27,B4,Thụy Điển vs Ba Lan,1:45,Hiếu,TV360+ 6
30/9,T4,UEFA Nations League 2026/27,A3,Cộng hòa Séc vs Anh,1:45,An,TV360+ 5
30/9,T4,UEFA Nations League 2026/27,A3,Tây Ban Nha vs Croatia,1:45,Tú,TV360+ 4
30/9,T4,UEFA Nations League 2026/27,B1,Scotland vs Thụy Sĩ,1:45,Tú,TV360+ 7
30/9,T4,UEFA Nations League 2026/27,B1,Slovenia vs Bắc Macedonia,1:45,An,TV360+ 6
2/10,T6,UEFA Nations League 2026/27,A2,Đức vs Serbia,1:45,Hiếu,TV360+ 5
2/10,T6,UEFA Nations League 2026/27,A2,Hy Lạp vs Hà Lan,1:45,Trung Anh,TV360+ 4
2/10,T6,UEFA Nations League 2026/27,A4,Đan Mạch vs Bồ Đào Nha,1:45,Hiếu,TV360+ 7
2/10,T6,UEFA Nations League 2026/27,A4,Xứ Wales vs Na Uy,1:45,Trung Anh,TV360+ 6
3/10,T7,UEFA Nations League 2026/27,A1,Bỉ vs Thổ Nhĩ Kỳ,1:45,An,TV360+ 5
3/10,T7,UEFA Nations League 2026/27,A1,Pháp vs Italy,1:45,An,TV360+ 4
3/10,T7,UEFA Nations League 2026/27,B2,Hungary vs Gruzia,1:45,Tú,TV360+ 7
3/10,T7,UEFA Nations League 2026/27,B4,Bosnia & Herzegovina vs Thụy Điển,1:45,Tú,TV360+ 6
3/10,T7,UEFA Nations League 2026/27,C4,Estonia vs Luxembourg,23:00,Hiếu,TV360+ 6
3/10,T7,UEFA Nations League 2026/27,A3,Croatia vs Anh,23:00,Trung Anh,TV360+ 5
3/10,T7,UEFA Nations League 2026/27,C4,Iceland vs Bulgaria,23:00,Hiếu,TV360+ 7
4/10,CN,UEFA Nations League 2026/27,A3,Tây Ban Nha vs Cộng hòa Séc,1:45,Hiếu,TV360+ 4
4/10,CN,UEFA Nations League 2026/27,B1,Thụy Sĩ vs Slovenia,1:45,Hiếu,TV360+ 6
5/10,T2,UEFA Nations League 2026/27,A2,Hy Lạp vs Đức,1:45,Tú,TV360+ 5
5/10,T2,UEFA Nations League 2026/27,A2,Hà Lan vs Serbia,1:45,Tú,TV360+ 7
5/10,T2,UEFA Nations League 2026/27,A4,Bồ Đào Nha vs Na Uy,1:45,An,TV360+ 4
5/10,T2,UEFA Nations League 2026/27,A4,Xứ Wales vs Đan Mạch,1:45,An,TV360+ 6
6/10,T3,UEFA Nations League 2026/27,A1,Pháp vs Bỉ,1:45,Trung Anh,TV360+ 5
6/10,T3,UEFA Nations League 2026/27,A1,Italy vs Thổ Nhĩ Kỳ,1:45,Hiếu,TV360+ 4
6/10,T3,UEFA Nations League 2026/27,B2,Ukraine vs Hungary,1:45,Trung Anh,TV360+ 7
6/10,T3,UEFA Nations League 2026/27,B4,Bosnia & Herzegovina vs Ba Lan,1:45,Hiếu,TV360+ 6
7/10,T4,UEFA Nations League 2026/27,A3,Croatia vs Tây Ban Nha,1:45,An,TV360+ 5
7/10,T4,UEFA Nations League 2026/27,A3,Anh vs Cộng hòa Séc,1:45,Trung Anh,TV360+ 4
7/10,T4,UEFA Nations League 2026/27,B1,Scotland vs Slovenia,1:45,Trung Anh,TV360+ 7
7/10,T4,UEFA Nations League 2026/27,B1,Thụy Sĩ vs Bắc Macedonia,1:45,An,TV360+ 6
```

### Phụ lục C — Checklist nghiệm thu cuối cùng

- [ ] Thêm môn / giải / mùa / bảng / kênh / nền tảng / loại đầu việc / thành viên mới **không cần sửa code**.
- [ ] Import file lịch Phụ lục B → 56 trận, đúng giờ (01:45 & 23:00 & 20:00), đúng người, đúng kênh.
- [ ] Trận 1:45 hiển thị nhãn "Đêm T5 → rạng sáng T6".
- [ ] Kéo-thả phân công, đổi người, gỡ người hoạt động và cập nhật realtime.
- [ ] Xung đột lịch bận / trùng ca / vượt giới hạn song song được phát hiện đúng 12 test case.
- [ ] Ghi đè bắt buộc lý do, lưu lịch sử.
- [ ] Mỗi giải có trang Bộ nhận diện với link Drive mở / copy được.
- [ ] Đầu việc tự sinh theo template khi tạo trận.
- [ ] Thông báo in-app + nhắc lịch 08:00 hằng ngày hoạt động.
- [ ] Dashboard & báo cáo tính từ dữ liệu thật, xuất được Excel/CSV.
- [ ] Phân quyền chặn được ở tầng DB (RLS).
- [ ] Dùng tốt trên điện thoại.

---

## GỢI Ý CÁCH DÙNG

| Công cụ | Cách dùng |
|---|---|
| **Lovable** | Kết nối Supabase (tích hợp sẵn) → dán Mục 0 + Phase 1 → kiểm tra → lần lượt Phase 2…8 |
| **Bolt.new** | Tạo project → bật Supabase → dán Mục 0 + Phase 1 → tiếp tục từng Phase |
| **Claude Code / Cursor** | Đặt file này vào thư mục dự án, yêu cầu: "Đọc PROMPT_TV360_SPORTS_CONTENT_HUB.md và triển khai Phase 1" |

**Lưu ý:**
- Luôn gửi kèm câu: *"Continue the existing project. Do not recreate it or break existing features."* từ Phase 2 trở đi.
- Phase 4 là lõi — nên test kỹ bằng dữ liệu Phụ lục B trước khi sang Phase 5.
- Supabase gói Free đủ cho team 6–20 người; nhắc lịch qua Telegram Bot là phương án miễn phí dễ nhất.
