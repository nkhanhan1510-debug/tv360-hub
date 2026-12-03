-- =====================================================================
-- 0004 Storage bucket `brand-assets` (competition avatars / brand images)
-- Public read (images are shown on posters/news); write restricted to admin/manager via
-- public.is_manager() (defined in 0002_rls.sql: admin OR manager).
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-assets', 'brand-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists brand_assets_read on storage.objects;
create policy brand_assets_read on storage.objects for select to public
  using (bucket_id = 'brand-assets');

drop policy if exists brand_assets_insert on storage.objects;
create policy brand_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-assets' and public.is_manager());

drop policy if exists brand_assets_update on storage.objects;
create policy brand_assets_update on storage.objects for update to authenticated
  using (bucket_id = 'brand-assets' and public.is_manager())
  with check (bucket_id = 'brand-assets' and public.is_manager());

drop policy if exists brand_assets_delete on storage.objects;
create policy brand_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'brand-assets' and public.is_manager());
