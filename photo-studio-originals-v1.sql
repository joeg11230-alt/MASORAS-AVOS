-- Isolated feature; no existing inventory rows or images are modified.
alter table public.inventory_items add column original_product_photo_path text
  check (original_product_photo_path is null or original_product_photo_path ~ '^(kitchen|maintenance)/[A-Za-z0-9._-]+$');
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-photo-originals','product-photo-originals',false,5242880,array['image/jpeg','image/png','image/webp','image/heic']);
create index inventory_original_product_photo_path_idx on public.inventory_items(original_product_photo_path) where original_product_photo_path is not null;
create policy "Original product photo editor uploads" on storage.objects for insert to authenticated
with check (bucket_id='product-photo-originals'
  and name ~ '^(kitchen|maintenance)/[A-Za-z0-9._-]+$'
  and public.can_edit_app_section(split_part(name,'/',1)));
create policy "Original product photo section readers" on storage.objects for select to authenticated
using (bucket_id='product-photo-originals' and exists (
  select 1 from public.inventory_items i where i.original_product_photo_path=storage.objects.name
  and (public.current_app_role()='owner' or public.has_app_section(
    case when lower(coalesce(i.inventory_type,'kitchen'))='maintenance' then 'maintenance' else 'kitchen' end
  ) and public.has_app_section(split_part(storage.objects.name,'/',1)))
));
