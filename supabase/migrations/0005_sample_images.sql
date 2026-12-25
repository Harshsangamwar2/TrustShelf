-- Allow starter products to point at pictures bundled with the app (public/samples/<name>.svg),
-- in addition to photos uploaded to Storage.
alter table public.products drop constraint if exists products_image_path_check;
alter table public.products add constraint products_image_path_check
  check (image_path is null or (char_length(image_path) <= 300 and (
    image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or image_path ~ '^samples/[a-z0-9-]{1,60}\.svg$')));
