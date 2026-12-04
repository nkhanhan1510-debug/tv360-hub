-- 0011: rename the two built-in newsletter types in place (ids kept, nothing deleted/deactivated).
--   'Bản tin bóng đá quốc tế'  -> 'Bản tin Sáng'
--   'Bản tin bóng đá Việt Nam' -> 'Bản tin Chiều'
-- Idempotent. Match is case-insensitive, trimmed, whitespace-collapsed, accented or unaccented.
-- If the target name already exists (unique constraint), the rename is skipped with a NOTICE.

do $$
declare
  pair  text[];
  pairs text[][] := array[
    array['bản tin bóng đá quốc tế',  'Bản tin Sáng',  'ban tin bong da quoc te'],
    array['bản tin bóng đá việt nam', 'Bản tin Chiều', 'ban tin bong da viet nam']
  ];
  r record;
begin
  foreach pair slice 1 in array pairs loop
    for r in
      select id, name from public.newsletter_types
       where lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) in (pair[1], pair[3])
         and name <> pair[2]
    loop
      if exists (select 1 from public.newsletter_types where name = pair[2] and id <> r.id) then
        raise notice 'newsletter_types: "%" already exists, skip renaming "%" (id %)', pair[2], r.name, r.id;
      else
        update public.newsletter_types set name = pair[2], updated_at = now() where id = r.id;
      end if;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Review: list all newsletter types with usage, then decide which others to keep.
-- select t.id, t.name, t.active, t.sort_order, count(n.id) as usage_count
--   from public.newsletter_types t
--   left join public.newsletters n on n.type_id = t.id
--  group by t.id, t.name, t.active, t.sort_order
--  order by t.sort_order, t.name;
--
-- Example: deactivate a type you no longer want (keeps history):
-- update public.newsletter_types set active = false, updated_at = now() where name = '<tên loại cần ẩn>';
