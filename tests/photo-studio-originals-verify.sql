-- Isolated mock of storage and inventory policy behavior; no live data.
create schema storage;
grant usage on schema storage to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to authenticated,anon;
create table public.inventory_items(id integer primary key,inventory_type text);
grant select on public.inventory_items to authenticated,anon;
create or replace function public.has_app_section(text) returns boolean language sql stable as $$select coalesce(current_setting('ma_test.section',true)=$1,false) or current_setting('ma_test.role',true)='owner'$$;
create or replace function public.can_edit_app_section(text) returns boolean language sql stable as $$select (current_setting('ma_test.role',true)='editor' and public.has_app_section($1)) or current_setting('ma_test.role',true)='owner'$$;
\ir ../photo-studio-originals-v1.sql
do $$ begin if (select public from storage.buckets where id='product-photo-originals') then raise exception 'Original bucket is public';end if;end $$;
set role anon;
do $$ begin
  begin insert into storage.objects values('product-photo-originals','kitchen/anon.jpg');raise exception 'anonymous upload permitted';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
set ma_test.role='editor';
set ma_test.section='kitchen';
insert into storage.objects values('product-photo-originals','kitchen/test.jpg');
do $$ begin
  begin insert into storage.objects values('product-photo-originals','maintenance/test.jpg');raise exception 'cross-section upload permitted';exception when insufficient_privilege then null;end;
  if exists(select 1 from storage.objects) then raise exception 'unlinked original readable';end if;
end $$;
reset role;
insert into public.inventory_items values(1,'Kitchen','kitchen/test.jpg');
set role authenticated;
do $$ begin if (select count(*) from storage.objects)<>1 then raise exception 'linked original not readable';end if;end $$;
set ma_test.section='maintenance';
do $$ begin if exists(select 1 from storage.objects) then raise exception 'other section could read original';end if;end $$;
set ma_test.role='viewer';
do $$ begin
  begin insert into storage.objects values('product-photo-originals','maintenance/viewer.jpg');raise exception 'viewer upload permitted';exception when insufficient_privilege then null;end;
end $$;
reset role;
