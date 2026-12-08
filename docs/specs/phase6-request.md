# Phase 6 — Yêu cầu gốc của user (2026-12-08, nguyên văn đã rút gọn định dạng)

4 phần: A. Độc quyền + Quảng cáo · B. Sửa lỗi form Sửa giải đấu · C. Sản phẩm + báo cáo đối soát tháng · D. Tự động xoá dữ liệu cũ

## Thông tin chung
- GitHub đã có public/privacy.html, public/terms.html (đã pull).
- Supabase đã có (chạy tay, ngoài migrations):
  * trigger `on_auth_user_created_zz_auto_staff` + hàm `auto_create_staff_for_google_user()`: đăng nhập Google lần đầu → tự tạo staff (status active, role viewer, tên/ảnh từ Google; chỉ provider = google). Đưa vào migration để repo khớp DB (idempotent, không đổi hành vi).
  * Edge Function link-preview ĐÃ deploy. Secrets: ALLOWED_ORIGIN = https://tv360-hub.vercel.app, YOUTUBE_API_KEY (chỉ YouTube Data API v3). Sửa/thêm Edge Function xong thì báo user danh sách file để deploy (hoặc lệnh CLI).
  * Google OAuth đã bật (Production), "Allow new users to sign up" đang bật.
- Gộp mọi thay đổi DB vào 1 migration mới (idempotent), báo user tên file.
- Xong chạy typecheck + test + build rồi push.

## A. ĐỘC QUYỀN (từ Sheet) + QUẢNG CÁO (chọn tay) — TRẬN ĐẤU và BẢN TIN
- A0. Sheet: tab C1-C2-C3 (các tab khác tương tự) cột K, KHÔNG có tiêu đề, ngay sau cột "Quảng Cáo": "ĐỘC QUYỀN" hoặc trống. Cột J "Quảng Cáo": KHÔNG đồng bộ.
- A1. Migration: `matches.is_exclusive boolean not null default false`; bảng `ad_brands` (id, name, tvc_url https, note, is_active, sort_order); `match_ad_brands` (match_id, brand_id) và `newsletter_ad_brands` (newsletter_id, brand_id), PK 2 cột, FK on delete cascade. RLS: staff đọc, manager/admin ghi. Realtime. Seed: "Hoàng Hà Mobile", "Pencco", "US Kolor", "Kobler" (tvc_url trống).
- A2. Sync: cột Độc quyền = tiêu đề "Độc quyền" HOẶC cột không tiêu đề ngay sau "Quảng Cáo"; is_exclusive = ô chứa "độc quyền" (không phân biệt hoa thường/dấu). Chỉ ghi khi đổi. KHÔNG động vào match_ad_brands.
- A3. Lịch thi đấu: badge "ĐỘC QUYỀN" (màu nổi) cạnh tên trận + bộ lọc. Quảng cáo chọn tay: ô chọn nhiều nhãn hàng trong bảng phân công và chi tiết trận (manager/admin), có gán hàng loạt. Badge "QC: <nhãn hàng>" bấm mở tvc_url (tab mới); chưa có link → tooltip "Chưa có link TVC" (manager thấy nút "Thêm link"). Bộ lọc "Có quảng cáo"/theo nhãn hàng. Xuất Excel lịch: thêm cột "Độc quyền", "Quảng cáo".
- A4. Lịch của tôi, Tổng quan, Bảng phân công, chi tiết trận: hiện đủ badge ĐỘC QUYỀN + QC (bấm mở TVC). Lịch của tôi: người được phân việc bản tin thấy badge QC của bản tin đó.
- A5. Bản tin: tab "Phân công tuần" thêm cột "Quảng cáo" (chọn nhiều, manager/admin) + bộ lọc; tab "Ngày" badge QC ở đầu mỗi bản tin, manager thêm/bỏ được; bấm mở TVC. Báo cáo/xuất Excel bản tin có cột "Quảng cáo".
- A6. Quản trị danh mục: mục "Nhãn hàng quảng cáo" (tên, link TVC Drive, ghi chú, ẩn/hiện).

## B. SỬA LỖI form "Sửa giải đấu"
- TypeError null.trim trong CompetitionFields (giải từ Sheet có group_name/description/logo_url/default_duration_min = null). (Đã sửa ở commit c26befc — kiểm tra lại.)
- Validate lỗi ở tab khác: tự chuyển tới tab đó + toast (vd "Tên ngắn tối đa 12 ký tự").
- Sync tạo giải mới sinh short_name ≤ 12 ký tự. 9 giải đã sửa tay (UEL, UCL, UECL, UNL, ACL Elite, ACL Two, U17 WC, Bundesliga, F1) và đã có logo — sync KHÔNG được ghi đè short_name/logo_url đã có.

## C. SẢN PHẨM (nhập tại các ô link có sẵn) + BÁO CÁO ĐỐI SOÁT THÁNG
Mục đích: mỗi tháng admin nộp bảng tổng hợp toàn bộ sản phẩm (file mẫu "ĐỐI SOÁT", mỗi tab 1 tháng; ~230 sản phẩm/tháng: Highlight/Best Cut, Thiết kế Poster thể thao, Clip ngắn). KHÔNG làm trang nhập riêng. Mỗi link trong content_links (trận đấu, bản tin, clip dọc, poster) = 1 sản phẩm, nhập thông tin ngay tại ô link.

- C1. Migration — mở rộng content_links: duration_sec int null, published_at date null, category_id null (ghi đè hạng mục), owner_staff_id null ("Người làm", mặc định = created_by, manager đổi được).
  - Bảng product_categories (id, name, is_video, sort_order, is_active). Seed: "Thiết kế Poster thể thao" (không video), "Highlight/Best Cut" (video), "Clip ngắn" (video), "Bản tin" (video).
  - Bảng slot_category_map (owner_type, slot_prefix, category_id), admin sửa được. Mặc định: Poster kết quả + poster trang Poster → "Thiết kế Poster thể thao"; Highlight YouTube/Facebook/dọc Facebook/dọc TikTok → "Highlight/Best Cut"; Key moment (mọi nền tảng) + clip dọc bản tin → "Clip ngắn"; link bản ngang bản tin → "Bản tin".
  - NHIỀU KEY MOMENT mỗi nền tảng: unique (owner_type, owner_id, slot) chặn → thêm cột seq int not null default 1 vào unique key. Dữ liệu cũ = 1.
- C2. Ô link (trận "Link highlight", bản tin "Link bản ngang"/"Clip dọc", poster "link đăng"): khi có URL hiện thêm ô gọn: Tiêu đề · Thời lượng m:ss (chỉ hạng mục video) · Ngày public (mặc định hôm nay) · Người làm (mặc định người nhập; manager đổi được). Ảnh dùng ô ảnh hiện có.
  - Key moment FB/YT/TikTok: mặc định 1 ô mỗi nền tảng, nút "+ Thêm key moment" cạnh từng nền tảng, nút xoá ô thừa. Bộ đếm "x/8 link" theo số ô thực tế.
  - Ô thiếu thông tin (video thiếu thời lượng, thiếu ngày public, thiếu ảnh) hiện chấm cam.
- C3. Tự điền khi dán link (mở rộng Edge Function link-preview, trả về thumbnail, title, published_at, duration_sec):
  - YouTube: ảnh i.ytimg.com; title + published_at + duration_sec qua YouTube Data API v3 (videos.list part=snippet,contentDetails; secret YOUTUBE_API_KEY; thiếu key → chỉ title qua youtube.com/oembed).
  - TikTok: ảnh + title qua tiktok.com/oembed; published_at từ video ID (unix_seconds = BigInt(id) >> 32n, giờ VN); vm.tiktok.com theo redirect để lấy ID. duration_sec nhập tay.
  - Facebook/Instagram/Threads: KHÔNG tự lấy ảnh nữa. Ô ảnh hiện ngay "Facebook không cho lấy ảnh tự động — vui lòng tải ảnh sản phẩm lên" + nút tải ảnh; tiêu đề, ngày public, thời lượng nhập tay.
  - Chỉ tự điền vào ô trống, không ghi đè giá trị người dùng đã sửa; giá trị tự điền có nhãn nhỏ "tự động".
- C4. Trang "Sản phẩm" (menu trái, chỉ XEM/TỔNG HỢP):
  - Tab "Của tôi": sản phẩm của mình theo tháng, tổng theo hạng mục; bấm dòng → nhảy tới trận/bản tin/poster để sửa.
  - Tab "Tổng hợp tháng" (manager/admin): lọc tháng, thành viên, hạng mục; số sản phẩm theo người × hạng mục, tổng thời lượng video; danh sách sản phẩm thiếu thông tin.
- C5. Xuất Excel đối soát (manager/admin), nút ở trang Sản phẩm:
  - Chọn tháng (theo Ngày public) → .xlsx, sheet "T<tháng>" (vd T12), dòng 1 tiêu đề, đóng băng dòng 1 + 3 cột đầu.
  - Cột: A TT | B Hạng mục | C Tiêu đề | D Thời lượng (m:ss, chỉ video) | E Ngày public | F Link | G Ảnh sản phẩm | H Người làm. (KHÔNG có cột Thể loại phụ.)
  - Mỗi link = 1 dòng; sắp theo Hạng mục rồi Ngày public; TT liên tục; link bấm được.
  - Cột Ảnh: chèn ảnh thumbnail thật (exceljs, ~120px, giãn chiều cao dòng).
  - Tuỳ chọn "Mỗi thành viên 1 sheet". Tên file: DOI_SOAT_T<tháng>_<năm>.xlsx.

## D. TỰ ĐỘNG XOÁ DỮ LIỆU CŨ (giữ 3 tháng: tháng hiện tại + 2 tháng trước)
Quy tắc: 00:30 ngày 1 hằng tháng (giờ VN), xoá dữ liệu có ngày < ngày 1 của (tháng hiện tại − 2). Ví dụ 01/12/2026: xoá mọi thứ trước 01/10/2026.
- D1. Hàm public.purge_old_data(p_cutoff date default <đầu tháng hiện tại − (retention_months−1) tháng, giờ VN>) security definer, chỉ service_role/postgres gọi; trả số dòng đã xoá theo bảng. Xoá:
  - matches (start_at < cutoff) → soft cascade hiện có xoá assignments, tasks, content_links; kèm match_ad_brands.
  - newsletters (date < cutoff) → cascade newsletter_tasks, newsletter_clips, content_links, newsletter_ad_brands.
  - posters (publish_date < cutoff) → content_links của poster.
  - content_links còn lại có published_at/created_at < cutoff; publishing_records, shift_swap_requests, busy_slots (end_at < cutoff), availability_confirmations, schedule_publications (week_start < cutoff), notifications, notification_deliveries, activity_logs (created_at < cutoff), import_batches cũ.
  - KHÔNG xoá: staff, danh mục (sports, competitions, seasons, stages, participants, ad_brands, product_categories, slot_category_map...), app_settings, giải đấu và logo.
  - Ghi 1 dòng activity_logs: "Tự động xoá dữ liệu trước <cutoff>: x trận, y link, z bản tin...".
- D2. pg_cron: cron.schedule('purge-old-data', tương đương 00:30 ngày 1 giờ VN) gọi purge_old_data(). Unschedule rồi schedule lại (idempotent).
- D3. Edge Function "purge-storage" (gọi theo lịch qua pg_cron + pg_net): xoá file trong bucket link-thumbs (và ảnh poster/clip) không còn dòng tham chiếu hoặc created_at < cutoff. KHÔNG xoá bucket brand-assets.
- D4. Sync: bỏ qua dòng có ngày trận < cutoff. "Xem trước" hiện: "Bỏ qua N trận cũ hơn <cutoff> (đã hết hạn lưu trữ)".
- D5. Ngày 25 hằng tháng gửi thông báo trong app cho admin/manager: "Ngày 1/<tháng sau> sẽ xoá dữ liệu tháng <X>. Hãy xuất file đối soát / sao lưu nếu cần." Cài đặt hiện: số tháng giữ lại (mặc định 3, app_settings.retention_months, admin đổi được), ngày xoá kế tiếp, nút "Xuất sao lưu JSON tháng sắp xoá".
