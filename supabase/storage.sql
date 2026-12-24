-- Run once in the Supabase SQL editor (or via the MCP apply_migration tool) AFTER 0001 and 0002.
-- Bucket is public-read (files have unguessable names and hold only pack photos); only the OWNER of a business can write
-- inside that business's folder. Employees and other businesses cannot upload, replace or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 1048576, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

drop policy if exists product_images_insert on storage.objects;
drop policy if exists product_images_update on storage.objects;
drop policy if exists product_images_delete on storage.objects;

create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_owner() and (storage.foldername(name))[1] = public.current_business_id()::text);
create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_owner() and (storage.foldername(name))[1] = public.current_business_id()::text);
create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_owner() and (storage.foldername(name))[1] = public.current_business_id()::text);
