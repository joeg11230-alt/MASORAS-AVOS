-- Separate public presentation settings; no existing records or tables changed.
create table public.app_branding (
  singleton boolean primary key default true check (singleton),
  app_name text not null default 'MA Central' check (char_length(btrim(app_name)) between 1 and 32 and app_name !~ '[[:cntrl:]]'),
  tagline text not null default 'One Platform. Complete Control.' check (char_length(tagline) <= 80 and tagline !~ '[[:cntrl:]]'),
  icon_data text check (icon_data is null or (char_length(icon_data) <= 800000 and icon_data ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$'))
);
alter table public.app_branding enable row level security;
revoke all on public.app_branding from public, anon, authenticated;
grant select on public.app_branding to anon, authenticated;
grant update(app_name,tagline,icon_data) on public.app_branding to authenticated;
create policy "Public branding display" on public.app_branding for select to anon,authenticated using (singleton);
create policy "Owner edits app branding" on public.app_branding for update to authenticated
  using (singleton and (select public.current_app_role()) = 'owner')
  with check (singleton and (select public.current_app_role()) = 'owner');
insert into public.app_branding(singleton) values (true);
