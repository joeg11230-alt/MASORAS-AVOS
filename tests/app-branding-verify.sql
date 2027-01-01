-- Runs only against the disposable CI database.
create or replace function public.current_app_role() returns text language sql stable as $$ select current_setting('ma_test.role',true) $$;
\ir ../app-branding-v1.sql
do $$ begin
  if (select app_name from public.app_branding) <> 'MA Central' then raise exception 'wrong initial app name';end if;
  if (select tagline from public.app_branding) <> 'One Platform. Complete Control.' then raise exception 'wrong initial tagline';end if;
end $$;
set role anon;
select app_name,tagline from public.app_branding;
do $$ begin
  begin update public.app_branding set app_name='Unauthorized';raise exception 'anon write permitted';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
set ma_test.role='viewer';
do $$ declare n int;begin
  update public.app_branding set app_name='Unauthorized';
  get diagnostics n=row_count;
  if n<>0 then raise exception 'viewer write permitted';end if;
end $$;
set ma_test.role='owner';
do $$ declare n int;begin
  update public.app_branding set app_name='Test title',tagline='Test tagline',icon_data='data:image/png;base64,AAAA';
  get diagnostics n=row_count;
  if n<>1 then raise exception 'owner write failed';end if;
  begin update public.app_branding set icon_data='data:image/svg+xml;base64,AAAA';raise exception 'invalid image permitted';exception when check_violation then null;end;
  begin delete from public.app_branding;raise exception 'delete permitted';exception when insufficient_privilege then null;end;
end $$;
reset role;
