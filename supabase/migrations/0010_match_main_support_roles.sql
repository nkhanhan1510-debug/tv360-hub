-- =====================================================================
-- TV360 Sports Content Hub — 0010 Match table roles: "Phụ trách chính" (main) + "Hỗ trợ" (support)
--   * assignment_roles: codes 'main' / 'support' (adopts the legacy un-coded "Trực chính" / "Hỗ trợ" rows)
--   * the 4 highlight roles (hl_cut, km_fbyt, poster, km_tiktok) -> is_active = false (kept, never deleted)
--   * data: per match, ACTIVE highlight-role assignments ordered by created_at, id:
--       1st -> main, 2nd -> support (only into a FREE slot); a staff already holding main/support on the
--       match, a repeated staff, and 3rd+ rows are left untouched (see the report query at the bottom).
-- Idempotent: safe to re-run.
-- =====================================================================

-- 1. roles (adopt legacy rows first so we do not end up with two "Hỗ trợ")
update public.assignment_roles
   set code = 'main', name = 'Phụ trách chính', is_active = true
 where code is null and lower(trim(name)) in ('trực chính', 'phụ trách chính')
   and not exists (select 1 from public.assignment_roles where code = 'main')
   and id = (select id from public.assignment_roles where code is null and lower(trim(name)) in ('trực chính', 'phụ trách chính') order by sort_order, created_at limit 1);

update public.assignment_roles
   set code = 'support', is_active = true
 where code is null and lower(trim(name)) = 'hỗ trợ'
   and not exists (select 1 from public.assignment_roles where code = 'support')
   and id = (select id from public.assignment_roles where code is null and lower(trim(name)) = 'hỗ trợ' order by sort_order, created_at limit 1);

insert into public.assignment_roles (name, code, sort_order)
select v.name, v.code, v.ord + coalesce((select max(sort_order) + 1 from public.assignment_roles), 0)
from (values
  ('Phụ trách chính', 'main', 0),
  ('Hỗ trợ', 'support', 1)
) as v (name, code, ord)
on conflict (code) do nothing;

update public.assignment_roles set is_active = false
 where code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok') and is_active;

-- 2. data migration
with roles as (
  select
    (select id from public.assignment_roles where code = 'main') as main_id,
    (select id from public.assignment_roles where code = 'support') as support_id
),
hl as (
  select a.id, a.match_id, a.staff_id, a.created_at,
         row_number() over (partition by a.match_id, a.staff_id order by a.created_at, a.id) as staff_rn
  from public.assignments a
  join public.assignment_roles r on r.id = a.role_id
  where r.code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok')
    and a.status not in ('cancelled', 'reassigned')
),
cand as (
  -- first row per staff, and staff not already holding main/support on that match
  select h.*, row_number() over (partition by h.match_id order by h.created_at, h.id) as rn
  from hl h, roles
  where h.staff_rn = 1
    and not exists (
      select 1 from public.assignments x
      where x.match_id = h.match_id and x.staff_id = h.staff_id
        and x.role_id in (roles.main_id, roles.support_id)
        and x.status not in ('cancelled', 'reassigned')
    )
),
slots as (
  select m.match_id,
         array_remove(array[
           case when not exists (select 1 from public.assignments x where x.match_id = m.match_id and x.role_id = roles.main_id and x.status not in ('cancelled', 'reassigned')) then roles.main_id end,
           case when not exists (select 1 from public.assignments x where x.match_id = m.match_id and x.role_id = roles.support_id and x.status not in ('cancelled', 'reassigned')) then roles.support_id end
         ], null) as free
  from (select distinct match_id from cand) m, roles
),
plan as (
  select c.id, s.free[c.rn] as new_role_id
  from cand c join slots s on s.match_id = c.match_id
  where c.rn <= coalesce(array_length(s.free, 1), 0)
)
update public.assignments a
   set role_id = p.new_role_id, updated_at = now()
  from plan p
 where a.id = p.id and p.new_role_id is not null;

-- 3. Report (run manually): matches that still have active highlight-role assignments left over
--    (3rd+ person, duplicates or staff already main/support) -> re-pick them by hand.
-- select m.id, m.title, m.start_at, count(*) as leftover, string_agg(s.display_name || ' (' || r.code || ')', ', ') as who
--   from public.assignments a
--   join public.assignment_roles r on r.id = a.role_id and r.code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok')
--   join public.matches m on m.id = a.match_id
--   join public.staff s on s.id = a.staff_id
--  where a.status not in ('cancelled', 'reassigned')
--  group by m.id, m.title, m.start_at
--  order by m.start_at;
