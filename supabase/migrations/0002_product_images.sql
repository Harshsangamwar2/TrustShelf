-- Product photos: the file lives in Storage (bucket "product-images", see supabase/storage.sql); the row keeps only its path.
alter table public.products
  add column if not exists image_path text
  check (image_path is null or (char_length(image_path) <= 300 and image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'));
comment on column public.products.image_path is 'Storage object path "<business_id>/<uuid>.jpg" in bucket product-images.';
