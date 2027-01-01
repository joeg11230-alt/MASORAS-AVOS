-- Isolated temporary CI database; these are minimal stand-ins, NOT production migrations.
create role anon nologin;
create role authenticated nologin;
create schema auth;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.has_app_section(text) returns boolean language sql stable as $$select coalesce(auth.uid()='11111111-1111-4111-8111-111111111111'::uuid,false)$$;
create function public.can_edit_app_section(text) returns boolean language sql stable as $$select public.has_app_section($1)$$;
create function public.current_app_role() returns text language sql stable as $$select case when public.has_app_section('receiving') then 'owner' else 'none' end$$;
create table public.direct_inventory_deliveries(id uuid primary key, recorded_by uuid not null default auth.uid());
create table public.vendor_order_queue(id bigint primary key, receipt_history jsonb not null default '[]', received_qty numeric default 0);
create table public.ma_sales_invoices(id bigint primary key,department text not null,revision integer not null default 0);
insert into public.vendor_order_queue(id) values(10);
insert into public.ma_sales_invoices values(5,'kitchen',0);
grant select,insert,update on public.direct_inventory_deliveries,public.vendor_order_queue to authenticated;
grant select on public.ma_sales_invoices to authenticated;
create function public.record_direct_inventory_delivery(p_request_id uuid,p_vendor_id bigint,p_delivery_date date,p_delivery_time text,p_received_by text,p_reference text,p_notes text,p_lines jsonb,p_invoice_photo text) returns uuid language plpgsql security invoker as $$
begin insert into public.direct_inventory_deliveries(id) values(p_request_id) on conflict do nothing;return p_request_id;end $$;
create function public.record_purchase_order_delivery_weight(p_rows jsonb,p_delivery_date date,p_finalize_short boolean) returns numeric language plpgsql security invoker as $$
declare rid uuid:=gen_random_uuid();
begin update public.vendor_order_queue q set received_qty=received_qty+1, receipt_history=q.receipt_history||jsonb_build_array(jsonb_build_object('delivery_id',rid,'at',now(),'recorded_by',auth.uid())) where q.id in (select (j->>'id')::bigint from jsonb_array_elements(p_rows) j);return 1;end $$;
