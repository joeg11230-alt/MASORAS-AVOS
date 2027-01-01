-- Optional signatures; additive migration. Existing delivery/invoice rows, RLS,
-- inventory updates, and unsigned RPCs remain unchanged. Apply after v24/v26.
begin;
create table if not exists public.receipt_signatures (
  receipt_type text not null check (receipt_type in ('direct','po','sale')),
  receipt_id text not null check (length(receipt_id) between 1 and 80),
  receipt_revision integer not null default 0 check (receipt_revision>=0 and (receipt_type='sale' or receipt_revision=0)),
  signed_by text not null check (length(btrim(signed_by)) between 1 and 100),
  signature_png text not null check (length(signature_png)<=250000 and signature_png ~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$'),
  recorded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (receipt_type,receipt_id,receipt_revision)
);
alter table public.receipt_signatures enable row level security;
revoke all on public.receipt_signatures from public,anon,authenticated;
grant select,insert on public.receipt_signatures to authenticated;

drop policy if exists receipt_signature_read on public.receipt_signatures;
create policy receipt_signature_read on public.receipt_signatures for select to authenticated using (
  (receipt_type='direct' and exists (
    select 1 from public.direct_inventory_deliveries d where d.id::text=receipt_id
      and (public.has_app_section('receiving') or public.current_app_role()='owner')
  )) or
  (receipt_type='po' and (public.has_app_section('receiving') or public.has_app_section('order_queues') or public.current_app_role()='owner') and exists (
    select 1 from public.vendor_order_queue q cross join lateral jsonb_array_elements(coalesce(q.receipt_history,'[]'::jsonb)) h
    where h->>'delivery_id'=receipt_id
  )) or
  (receipt_type='sale' and exists (
    select 1 from public.ma_sales_invoices i where i.id::text=receipt_id and public.has_app_section('sales_'||i.department)
  ))
);
drop policy if exists receipt_signature_insert on public.receipt_signatures;
create policy receipt_signature_insert on public.receipt_signatures for insert to authenticated with check (
  recorded_by=(select auth.uid()) and (
    (receipt_type='direct' and public.can_edit_app_section('receiving') and exists (
      select 1 from public.direct_inventory_deliveries d where d.id::text=receipt_id and d.recorded_by=(select auth.uid())
    )) or
    (receipt_type='po' and (public.can_edit_app_section('receiving') or public.can_edit_app_section('order_queues')) and exists (
      select 1 from public.vendor_order_queue q cross join lateral jsonb_array_elements(coalesce(q.receipt_history,'[]'::jsonb)) h
      where h->>'delivery_id'=receipt_id and h->>'recorded_by'=(select auth.uid())::text
    )) or
    (receipt_type='sale' and exists (
      select 1 from public.ma_sales_invoices i where i.id::text=receipt_id and i.revision=receipt_revision and public.can_edit_app_section('sales_'||i.department)
    ))
  )
);

-- Signed and unsigned receipts share the same atomic stock update functions.
-- If signature storage fails, the signed transaction rolls back with its stock changes.
create or replace function public.record_signed_direct_delivery(
  p_request_id uuid, p_vendor_id bigint, p_delivery_date date, p_delivery_time text,
  p_received_by text, p_reference text, p_notes text, p_lines jsonb, p_invoice_photo text, p_signature jsonb
) returns uuid
language plpgsql security invoker set search_path to ''
as $fn$
declare
  rid uuid; signer text:=nullif(btrim(p_signature->>'signed_by'),''); png text:=p_signature->>'signature_png';
  old public.receipt_signatures%rowtype;
begin
  if auth.uid() is null or not public.can_edit_app_section('receiving') then raise exception 'No receiving edit permission' using errcode='42501'; end if;
  if signer is null or length(signer)>100 or png is null or length(png)>250000 or png !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then raise exception 'A signer name and valid handwritten signature are required'; end if;
  rid:=public.record_direct_inventory_delivery(p_request_id,p_vendor_id,p_delivery_date,p_delivery_time,p_received_by,p_reference,p_notes,p_lines,p_invoice_photo);
  insert into public.receipt_signatures(receipt_type,receipt_id,signed_by,signature_png)
    values('direct',rid::text,signer,png) on conflict do nothing;
  select * into old from public.receipt_signatures where receipt_type='direct' and receipt_id=rid::text and receipt_revision=0;
  if not found or old.signed_by<>signer or old.signature_png<>png then raise exception 'This receipt already has a different signature'; end if;
  return rid;
end $fn$;

create or replace function public.record_signed_po_delivery(
  p_rows jsonb,p_delivery_date date,p_finalize_short boolean,p_signature jsonb
) returns numeric
language plpgsql security invoker set search_path to ''
as $fn$
declare
  total numeric; events text[]; signer text:=nullif(btrim(p_signature->>'signed_by'),'');png text:=p_signature->>'signature_png';
begin
  if auth.uid() is null or not (public.can_edit_app_section('receiving') or public.can_edit_app_section('order_queues')) then raise exception 'No receiving edit permission' using errcode='42501'; end if;
  if signer is null or length(signer)>100 or png is null or length(png)>250000 or png !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then raise exception 'A signer name and valid handwritten signature are required'; end if;
  total:=public.record_purchase_order_delivery_weight(p_rows,p_delivery_date,p_finalize_short);
  -- The original RPC creates a unique delivery_id for all lines and timestamps
  -- it with this same transaction's now(). Find only that authenticated event.
  select array_agg(distinct h->>'delivery_id') into events
  from public.vendor_order_queue q cross join lateral jsonb_array_elements(coalesce(q.receipt_history,'[]'::jsonb)) h
  where q.id in (select (j->>'id')::bigint from jsonb_array_elements(p_rows) j)
    and h->>'recorded_by'=auth.uid()::text and h->>'at'=(to_jsonb(now())#>>'{}')
    and h->>'delivery_id' is not null;
  if coalesce(cardinality(events),0)<>1 then raise exception 'Could not identify the new receipt for signature; delivery was not saved'; end if;
  insert into public.receipt_signatures(receipt_type,receipt_id,signed_by,signature_png)
    values('po',events[1],signer,png);
  return total;
end $fn$;

-- Sign an existing saved sales invoice at the exact revision being reviewed.
-- A later edit does not carry the old signature forward to a different revision.
create or replace function public.ma_sign_sales_invoice(p_invoice_id bigint,p_expected_revision integer,p_signature jsonb)
returns void language plpgsql security invoker set search_path to ''
as $fn$
declare
  invoice public.ma_sales_invoices%rowtype;
  signer text:=nullif(btrim(p_signature->>'signed_by'),''); png text:=p_signature->>'signature_png';
begin
  select * into invoice from public.ma_sales_invoices where id=p_invoice_id;
  if not found or auth.uid() is null or not public.can_edit_app_section('sales_'||invoice.department) then raise exception 'No invoice edit permission' using errcode='42501'; end if;
  if p_expected_revision is null or invoice.revision<>p_expected_revision then raise exception 'Invoice was edited on another device. Reopen it before signing'; end if;
  if signer is null or length(signer)>100 or png is null or length(png)>250000 or png !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then raise exception 'A signer name and valid handwritten signature are required'; end if;
  insert into public.receipt_signatures(receipt_type,receipt_id,receipt_revision,signed_by,signature_png)
    values('sale',invoice.id::text,invoice.revision,signer,png);
end $fn$;

revoke all on function public.record_signed_direct_delivery(uuid,bigint,date,text,text,text,text,jsonb,text,jsonb),
  public.record_signed_po_delivery(jsonb,date,boolean,jsonb),public.ma_sign_sales_invoice(bigint,integer,jsonb) from public,anon;
grant execute on function public.record_signed_direct_delivery(uuid,bigint,date,text,text,text,text,jsonb,text,jsonb),
  public.record_signed_po_delivery(jsonb,date,boolean,jsonb),public.ma_sign_sales_invoice(bigint,integer,jsonb) to authenticated;
commit;
