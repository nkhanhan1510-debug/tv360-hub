-- 0018: tỷ số 2 trạng thái "Đang diễn ra" -> "Kết thúc a-b" (idempotent, re-run safe). 2026-12-21.
-- Web tự hiện "Đang diễn ra" trong 120 phút từ giờ bóng lăn (không gọi API). Edge Function `live-scores`
-- chỉ lấy KẾT QUẢ: lần đầu 120 phút sau giờ bóng lăn, chưa xong thì 15 phút sau thử lại, tối đa 3 lần,
-- không quá 240 phút. Mỗi lần 1 request /fixtures?date= cho cả ngày.
--
--   * match_live_scores.attempts  số lần đã hỏi kết quả của trận.
--   * live_scores_window_has_match()  chỉ trả true khi có trận Bóng đá cần hỏi kết quả ngay lúc này,
--     nên pg_cron (mỗi phút) không gọi function vào giờ khác.
--   * Bỏ cron `live-scores-finish` và hàm finish_stuck_live_scores() của 0017: nó lấy tỷ số giữa trận làm
--     kết quả cuối (lỗi trận Leipzig 1-0 đêm 19/12).
--   * Dọn các dòng bị 0017 đóng với tỷ số giữa trận (FT/AET/PEN mà phút cuối thấy < 85): xóa tỷ số và trạng
--     thái, web hiện "Kết thúc" không kèm tỷ số.

alter table public.match_live_scores add column if not exists attempts integer not null default 0;

create or replace function public.live_scores_window_has_match()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.matches m
    join public.competitions c on c.id = m.competition_id
    join public.sports s on s.id = c.sport_id
    where m.start_at between now() - interval '240 minutes' and now() - interval '120 minutes'
      and m.status not in ('cancelled', 'postponed')
      and lower(s.name) in ('bóng đá', 'bong da', 'football', 'soccer')
      and not exists (
        select 1 from public.match_live_scores l
        where l.match_id = m.id
          and (l.status_short in ('FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', 'AWD', 'WO')
               or (l.link_mode = 'manual' and l.api_fixture_id is null)
               or l.attempts >= 3
               or l.polled_at > now() - interval '15 minutes')
      )
  );
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from cron.job where jobname = 'live-scores-finish') then
    perform cron.unschedule('live-scores-finish');
  end if;
end;
$$;
drop function if exists public.finish_stuck_live_scores();

update public.match_live_scores
   set status_short = null, elapsed = null, extra_time = null,
       home_goals = null, away_goals = null, home_pen = null, away_pen = null
 where status_short in ('FT', 'AET', 'PEN', '1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE')
   and coalesce(elapsed, 0) < 85;
