# Triển khai TV360 Sports Content Hub (Supabase + Vercel/Netlify)

Tài liệu này hướng dẫn từng bước đưa ứng dụng từ chế độ demo (localStorage) lên chế độ dùng chung cho cả team:
Postgres + Auth + Realtime + Edge Function trên Supabase, frontend tĩnh trên Vercel hoặc Netlify.

```
supabase/
  migrations/0001_schema.sql            bảng, index, trigger updated_at, "soft cascade"
  migrations/0002_rls.sql               Row Level Security + hàm current_staff()/current_staff_role()
  migrations/0003_realtime_and_audit.sql bật Realtime cho các bảng
  seed.sql                              dữ liệu mẫu (6 thành viên, 6 giải, 56 trận UNL + phân công)
  scripts/generate-seed.mjs             sinh lại seed.sql từ src/data/unlSample.ts
  functions/daily-reminders/index.ts    Edge Function nhắc lịch (in-app + Telegram + email)
  functions/README.md                   deploy hàm + lịch pg_cron
```

---

## 1. Tạo project Supabase

1. Vào <https://supabase.com/dashboard> → **New project**.
2. Đặt tên (vd `tv360-sports-hub`), chọn region gần Việt Nam nhất (**Southeast Asia (Singapore)**), đặt mật khẩu DB mạnh và **lưu lại**.
3. Khi project chạy xong, vào **Project Settings → API** và ghi lại:
   - `Project URL` → dùng cho `VITE_SUPABASE_URL`
   - `anon public` key → dùng cho `VITE_SUPABASE_ANON_KEY`
   - `service_role` key → **bí mật**, chỉ dùng cho Edge Function / script quản trị, không bao giờ đưa vào frontend.
   - `Reference ID` (project ref) — dùng cho CLI.

## 2. Chạy migration

Chạy **đúng thứ tự** 0001 → 0002 → 0003. Các file đều idempotent (chạy lại không lỗi, không mất dữ liệu).

### Cách A — SQL Editor (đơn giản nhất)

Dashboard → **SQL Editor** → **New query** → dán toàn bộ nội dung từng file → **Run**:

1. `supabase/migrations/0001_schema.sql`
2. `supabase/migrations/0002_rls.sql`
3. `supabase/migrations/0003_realtime_and_audit.sql`

### Cách B — Supabase CLI

```bash
npx supabase login
npx supabase init                 # chỉ lần đầu, tạo supabase/config.toml (giữ nguyên thư mục migrations sẵn có)
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push              # áp dụng các migration chưa chạy
```

Kiểm tra: **Table Editor** phải có 27 bảng (25 bảng ứng với collection của app + `staff_contacts` + `notification_deliveries`),
tất cả có biểu tượng khóa RLS bật.

## 3. Nạp dữ liệu mẫu (seed)

`supabase/seed.sql` đã được sinh sẵn. Nếu sửa CSV trong `src/data/unlSample.ts`, sinh lại bằng:

```bash
node supabase/scripts/generate-seed.mjs
```

Nạp vào DB bằng một trong các cách:

- SQL Editor: dán nội dung `supabase/seed.sql` → Run.
- CLI: `npx supabase db push --include-seed` (CLI mới) hoặc
  `psql "postgresql://postgres:<DB_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" -f supabase/seed.sql`.

Seed dùng id cố định + `ON CONFLICT DO NOTHING` nên chạy lại nhiều lần không bị nhân đôi.

> Ở chế độ Supabase, ứng dụng **không** tự sinh dữ liệu demo (`seedIfEmpty` chỉ chạy ở chế độ local) và nút
> "Khôi phục dữ liệu demo" trong Cài đặt bị vô hiệu hóa. Dữ liệu được tải sau khi đăng nhập và xóa khỏi bộ nhớ khi đăng xuất.
> Muốn có dữ liệu mẫu → chạy `seed.sql`.
> Không cần dữ liệu mẫu → bỏ qua bước này, chỉ cần tạo Admin (bước 5) rồi nhập danh mục trong ứng dụng.

## 4. Cấu hình đăng nhập (Supabase Auth)

### Email / mật khẩu
**Authentication → Providers → Email**: bật. Nếu muốn chỉ Admin mời người dùng, tắt **Allow new users to sign up**
và mời qua **Authentication → Users → Invite user** (người được mời nhận email đặt mật khẩu).

### Google
1. Google Cloud Console → **APIs & Services → Credentials → Create credentials → OAuth client ID** → loại *Web application*.
2. **Authorized redirect URIs**: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`.
3. Sao chép Client ID / Client Secret vào Supabase **Authentication → Providers → Google** → bật → Save.

### URL chuyển hướng
**Authentication → URL Configuration**:
- **Site URL**: domain production, vd `https://tv360-hub.vercel.app`.
- **Redirect URLs**: thêm `http://localhost:5173` (dev) và domain production (app gọi `redirectTo: window.location.origin`).

## 5. Tạo Admin đầu tiên — QUAN TRỌNG: `staff.email` phải trùng email đăng nhập

Ứng dụng (và RLS) xác định người dùng bằng cách so khớp **email đăng nhập** với cột `staff.email`
(không phân biệt hoa thường), hoặc `staff.auth_user_id`. Lần đăng nhập đầu tiên, trigger tự điền `auth_user_id`.
Người đăng nhập mà không có dòng `staff` khớp → chỉ thấy màn hình "Tài khoản chưa được liên kết", không đọc được dữ liệu gì.

Seed tạo 6 thành viên với **email giả** dạng `<tên>@tv360.local` (long, tu, trunganh, an, hieu, kien).
Sau khi seed, vào SQL Editor sửa thành email thật:

```sql
update public.staff set email = 'long.mai@gmail.com'   where display_name = 'Long';   -- Admin
update public.staff set email = 'tu.ngo@gmail.com'     where display_name = 'Tú';
update public.staff set email = 'trunganh@gmail.com'   where display_name = 'Trung Anh';
update public.staff set email = 'an.nguyen@gmail.com'  where display_name = 'An';
update public.staff set email = 'hieu.vu@gmail.com'    where display_name = 'Hiếu';
update public.staff set email = 'kien.nguyen@gmail.com' where display_name = 'Kiên';
```

Không dùng seed? Tạo Admin trực tiếp:

```sql
insert into public.staff (full_name, display_name, email, color, system_role)
values ('Mai Ngọc Long', 'Long', 'long.mai@gmail.com', '#E30613', 'admin');
```

Sau đó Admin đăng nhập và thêm/sửa các thành viên khác trong **Quản trị → Thành viên** (nhớ nhập đúng email).
Thành viên có trạng thái **Đã nghỉ** (`status = 'left'`) sẽ mất quyền truy cập.

Quyền (thực thi bằng RLS ở DB, không chỉ ẩn nút):

| Vai trò | Được ghi |
|---|---|
| admin | mọi thứ, danh mục, thành viên |
| manager | giải đấu/mùa/vòng/link/mẫu đầu việc, trận, import, phân công, công bố lịch, cài đặt chung, lịch bận của mọi người |
| producer | lịch bận + xác nhận tuần của mình, đầu việc được giao, bản ghi xuất bản mình phụ trách, yêu cầu đổi ca |
| viewer | chỉ xem |

Thông báo: mỗi người chỉ đọc được thông báo của mình. Lịch sử hoạt động: không ai sửa/xóa được qua API.

## 6. Chạy frontend local với Supabase

Tạo file `.env.local` ở thư mục gốc (không commit):

```env
VITE_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

```bash
npm install
npm run dev        # http://localhost:5173
```

Để trống 2 biến trên → ứng dụng quay về chế độ demo (localStorage).
Vào **Cài đặt** để xác nhận badge "Supabase".

## 7. Deploy frontend

Build: `npm run build` → thư mục `dist/`. Đây là SPA (React Router) nên mọi đường dẫn phải rewrite về `index.html`.

### Vercel
1. **Add New → Project** → import repo.
2. Framework preset: **Vite**; Build command `npm run build`; Output directory `dist`.
3. **Environment Variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (cho Production + Preview).
4. File `vercel.json` (đã có sẵn trong repo):

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

### Netlify
1. **Add new site → Import an existing project**.
2. Build command `npm run build`; Publish directory `dist`.
3. **Site configuration → Environment variables**: thêm 2 biến `VITE_*` như trên.
4. File `public/_redirects` (đã có sẵn, Vite tự chép vào `dist/`):

```
/*    /index.html   200
```

hoặc `netlify.toml`:

```toml
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

> Biến `VITE_*` được nhúng lúc **build** — đổi biến xong phải build/deploy lại.
> Sau khi có domain, thêm domain vào **Authentication → URL Configuration** (bước 4).

## 8. Edge Function nhắc lịch + lịch chạy tự động

Chi tiết đầy đủ ở `supabase/functions/README.md`. Tóm tắt:

```bash
npx supabase functions deploy daily-reminders
npx supabase secrets set \
  TELEGRAM_BOT_TOKEN="<token từ @BotFather>" \
  RESEND_API_KEY="<re_...>" \
  RESEND_FROM="TV360 Sports Hub <noreply@domain-cua-ban.vn>" \
  APP_BASE_URL="https://tv360-hub.vercel.app" \
  REMINDERS_SECRET="<chuỗi ngẫu nhiên>"
```

`TELEGRAM_BOT_TOKEN` và `RESEND_API_KEY` là tùy chọn — bỏ đi nếu chưa dùng kênh đó.

- **In-app** luôn được gửi (bảng `notifications`, hiện realtime trên chuông).
- **Email (Resend)**: cần `RESEND_API_KEY` và domain gửi đã xác minh trên Resend; gửi tới `staff.email`.
- **Telegram**: tạo bot với @BotFather, mỗi thành viên nhắn `/start` cho bot, lấy `chat_id`
  (`https://api.telegram.org/bot<TOKEN>/getUpdates`), rồi lưu:

```sql
insert into public.staff_contacts (staff_id, telegram_chat_id)
select id, '123456789' from public.staff where display_name = 'Tú'
on conflict (staff_id) do update set telegram_chat_id = excluded.telegram_chat_id;
-- tắt kênh cho 1 người: update public.staff_contacts set email_opt_in = false where staff_id = '...';
```

- Không gửi trùng: mỗi lần gửi được ghi vào `notification_deliveries` với khóa duy nhất `(dedupe_key, channel)`.

Lịch chạy (pg_cron dùng **UTC**; giờ VN = UTC+7):

| Việc | Giờ VN | Cron UTC |
|---|---|---|
| Tóm tắt ca 24h tới | 08:00 hằng ngày | `0 1 * * *` |
| Nhắc ca sắp bắt đầu | mỗi 15 phút | `*/15 * * * *` |
| Nhắc xác nhận lịch bận tuần sau | Thứ Bảy 10:00 | `0 3 * * 6` |

SQL tạo lịch (bật extension `pg_cron`, `pg_net` trước) có sẵn trong `supabase/functions/README.md`.

## 9. Kiểm tra sau khi deploy

1. Đăng nhập Admin → thấy 56 trận UNL, 6 thành viên.
2. Mở 2 trình duyệt với 2 tài khoản: phân công ở A → B thấy ngay (Realtime) và nhận thông báo.
3. Đăng nhập Producer, thử sửa lịch bận người khác qua API (phải bị chặn):

```bash
curl -X PATCH "https://<PROJECT_REF>.supabase.co/rest/v1/busy_slots?staff_id=eq.<ID_NGUOI_KHAC>" \
  -H "apikey: <ANON_KEY>" -H "Authorization: Bearer <ACCESS_TOKEN_CUA_PRODUCER>" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" -d '{"reason":"hack"}'
# Kết quả mong đợi: []  (0 dòng bị sửa)
```

4. Gọi thử Edge Function: xem mục "Thử thủ công" trong `supabase/functions/README.md`.

## 10. Sao lưu & khôi phục

- **Tự động**: gói Pro có backup hằng ngày (Database → Backups); gói Free **không** có — hãy tự sao lưu.
- **Thủ công bằng CLI** (cần Docker hoặc `pg_dump` cài sẵn):

```bash
npx supabase db dump --linked -f backup_schema.sql                 # cấu trúc
npx supabase db dump --linked --data-only -f backup_data.sql       # dữ liệu
# hoặc pg_dump trực tiếp:
pg_dump "postgresql://postgres:<DB_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" \
  --schema=public --no-owner --no-privileges -Fc -f tv360_$(date +%F).dump
```

- **Khôi phục**: `pg_restore --clean --if-exists --no-owner -d "<connection string>" tv360_YYYY-MM-DD.dump`
  (hoặc `psql -f backup_data.sql` vào DB đã chạy migration).
- **Trong ứng dụng**: Cài đặt → Sao lưu dữ liệu (file JSON) / Khôi phục — tiện cho bản sao nhanh, nhưng không thay thế `pg_dump`.
- Bảng `auth.users` (tài khoản đăng nhập) không nằm trong schema `public`; khi chuyển project, người dùng chỉ cần đăng nhập lại
  (Google) hoặc được mời lại — trigger sẽ tự liên kết qua email.

> **Không dùng "Khôi phục dữ liệu demo"** (Cài đặt) ở chế độ Supabase trên dữ liệu thật: nút này xóa toàn bộ bảng, kể cả
> `staff`, nên Admin sẽ mất quyền giữa chừng. Muốn làm lại dữ liệu demo: xóa dữ liệu bằng SQL rồi chạy lại `seed.sql`.

## 11. Ghi chú kỹ thuật

- Tên bảng/cột = snake_case của tên collection/trường camelCase trong `src/types/index.ts`; adapter chỉ đổi khóa cấp 1,
  nội dung jsonb (`checklist`, `conflict_details`, `mapping`, `stats`, `before`, `after`) giữ nguyên camelCase.
- id là uuid sinh ở client; riêng `app_settings.id = 'app'`.
- Một số quan hệ cha–con được tạo cùng một thao tác (trận + phân công, giải + mùa, import) và client ghi song song, nên các cột
  đó **không** có foreign key (tránh lỗi thứ tự ghi). Xóa bản ghi cha sẽ dọn bản ghi con bằng trigger `soft_cascade_delete`.
- Phân công: mỗi người chỉ có 1 phân công **đang hiệu lực** trong một trận (unique index bỏ qua `cancelled`/`reassigned`).
- Lịch sử hoạt động do client ghi (có hành động + lý do ghi đè); không có trigger audit phía DB để tránh ghi trùng —
  xem giải thích trong `0003_realtime_and_audit.sql`. Thay đổi làm trực tiếp bằng SQL/service role sẽ không có trong lịch sử.
