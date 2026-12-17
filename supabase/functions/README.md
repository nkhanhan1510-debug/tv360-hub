# Edge Functions

## `daily-reminders`

| job | Lịch chạy (giờ VN) | Cron UTC | Nội dung |
|---|---|---|---|
| `daily` | 08:00 hằng ngày | `0 1 * * *` | Tóm tắt ca trực 24h tới (kể cả trận đêm 01:45) |
| `shift` | mỗi 15 phút | `*/15 * * * *` | Nhắc ca sắp bắt đầu sau `app_settings.reminder_before_min` phút (mặc định 60), kèm link Brand Assets của giải |
| `busy` | Thứ Bảy 10:00 | `0 3 * * 6` | Nhắc ai chưa xác nhận lịch bận tuần sau |

Luôn tạo thông báo in-app; gửi thêm Telegram nếu có `TELEGRAM_BOT_TOKEN` + `staff_contacts.telegram_chat_id`,
email nếu có `RESEND_API_KEY` + `staff.email`. Chống gửi trùng bằng `notification_deliveries (dedupe_key, channel)` unique.

### Deploy

```bash
npx supabase functions deploy daily-reminders
npx supabase secrets set TELEGRAM_BOT_TOKEN=123:abc RESEND_API_KEY=re_xxx \
  RESEND_FROM="TV360 Sports Hub <noreply@your-domain.vn>" APP_BASE_URL=https://hub.your-domain.vn \
  REMINDERS_SECRET=$(openssl rand -hex 16)
```

`SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` được nền tảng tự cấp.
Hàm được gọi bằng cron (không có user JWT) → deploy mặc định vẫn yêu cầu header `Authorization: Bearer <anon hoặc service key>`;
cron bên dưới gửi kèm key nên không cần `--no-verify-jwt`.

### Thử thủ công

```bash
curl -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/daily-reminders?job=daily&secret=<REMINDERS_SECRET>" \
  -H "Authorization: Bearer <ANON_KEY>"
```

### Lên lịch bằng pg_cron + pg_net (chạy trong SQL Editor)

Bật extension: Dashboard → Database → Extensions → bật `pg_cron` và `pg_net` (hoặc chạy lệnh dưới).
Lưu URL và key vào Vault để không ghi key trực tiếp trong định nghĩa cron:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<PROJECT_REF>.supabase.co/functions/v1/daily-reminders', 'reminders_url');
select vault.create_secret('<ANON_KEY>', 'reminders_key');
select vault.create_secret('<REMINDERS_SECRET>', 'reminders_secret'); -- bỏ qua nếu không đặt REMINDERS_SECRET

create or replace function public.call_reminders(job text)
returns bigint
language sql
security definer
set search_path = public
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_url')
           || '?job=' || job
           || coalesce('&secret=' || (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_secret'), ''),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_key')
    ),
    body := jsonb_build_object('job', job),
    timeout_milliseconds := 30000
  );
$$;
revoke all on function public.call_reminders(text) from public, anon, authenticated;

-- 08:00 Asia/Ho_Chi_Minh = 01:00 UTC (pg_cron dùng UTC)
select cron.schedule('tv360-daily-summary', '0 1 * * *',   $$ select public.call_reminders('daily') $$);
-- mỗi 15 phút: nhắc ca sắp bắt đầu
select cron.schedule('tv360-shift-soon',   '*/15 * * * *', $$ select public.call_reminders('shift') $$);
-- Thứ Bảy 10:00 VN = 03:00 UTC thứ Bảy
select cron.schedule('tv360-busy-confirm', '0 3 * * 6',   $$ select public.call_reminders('busy') $$);
```

Kiểm tra / gỡ lịch:

```sql
select jobid, jobname, schedule, active from cron.job;
select * from cron.job_run_details order by start_time desc limit 20;
select * from net._http_response order by created desc limit 20;   -- phản hồi HTTP của hàm
select cron.unschedule('tv360-shift-soon');
```

Lưu ý: `app_settings.reminder_hour` hiện chỉ để hiển thị — giờ gửi thực tế do lịch cron quyết định.
Muốn đổi giờ tóm tắt hằng ngày: `select cron.alter_job((select jobid from cron.job where jobname='tv360-daily-summary'), schedule := '0 0 * * *');`

## `link-preview`

Lấy thumbnail + metadata (title, ngày đăng, thời lượng) cho `content_links`. Facebook/Instagram/Threads: trả `{ok:true, manualOnly:true}`, không fetch.
YouTube dùng `YOUTUBE_API_KEY` (nếu có; không thì oEmbed). Trường tự điền được ghi vào `auto_fields`; giá trị người dùng nhập không bị ghi đè.

Files: `link-preview/{index,helpers,providers,ssrf,og}.ts` + `*_test.ts` (`deno test supabase/functions/link-preview`).

```bash
npx supabase functions deploy link-preview
npx supabase secrets set YOUTUBE_API_KEY=<key>   # đã đặt
```

## `purge-storage`

Dọn file mồ côi bucket `link-thumbs`. Files: `purge-storage/index.ts`, `purge-storage/README.md`.

```bash
npx supabase secrets set PURGE_SECRET=$(openssl rand -hex 24)
npx supabase functions deploy purge-storage --no-verify-jwt
```

Cần migration 0012 (RPC `purge_storage_candidates`, các cột `published_at`, `duration_sec`, `auto_fields`) đã chạy trước.

## `live-scores` (tỷ số trực tiếp, API-Football)

Ghi tỷ số vào bảng `match_live_scores` (migration `0015_live_scores.sql`); web nhận qua realtime và hiện ở trang
**Lịch thi đấu** (chip đỏ cạnh tên trận + ô "Tỷ số trực tiếp" trong chi tiết trận).

- pg_cron gọi `public.call_live_scores()` mỗi phút, nhưng hàm SQL chỉ gọi Edge Function khi có trận **Bóng đá** đá
  trong khoảng 3 giờ trước đến 15 phút sau giờ hiện tại. Edge Function gọi API tối đa 1 lần mỗi
  `LIVE_MIN_INTERVAL_SEC` giây (mặc định 180) và dừng khi đủ `LIVE_DAILY_CAP` lượt/ngày (mặc định 95; gói Free = 100/ngày, reset 00:00 UTC).
- Mỗi lượt: `GET /fixtures?live=all` (1 request). Trận chưa nối được tự nối theo tên 2 đội + giờ đá (lệch ≤ 45 phút).
  Trận đã nối mà không còn trong danh sách live (vừa hết giờ) → thêm 1 request `GET /fixtures?ids=...` để lấy tỷ số cuối.
- Không nhận ra trận (tên đội khác quá xa) → manager mở chi tiết trận → **Nối tay** bằng ID trận API-Football, hoặc **Tắt**.
- Dùng lại Vault secrets của 0012 (`purge_storage_url`, `purge_secret`, `reminders_key`): URL `live-scores` suy ra từ
  `purge_storage_url`. Muốn URL riêng: `select vault.create_secret('<url>', 'live_scores_url');`

### Deploy

1. SQL Editor: chạy `supabase/migrations/0015_live_scores.sql`.
2. Secret `API_FOOTBALL_KEY` (Dashboard → Edge Functions → Secrets).
3. `npx supabase functions deploy live-scores --no-verify-jwt`
   (hoặc Dashboard → Edge Functions → Deploy a new function → Via editor, tên `live-scores`, dán `index.ts`, tắt "Verify JWT").
4. Kiểm tra: `select public.call_live_scores(true);` rồi `select * from public.live_score_meta;` (`last_error` trống là ổn).
