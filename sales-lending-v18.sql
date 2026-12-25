-- New sales and lending records. Existing purchase-order tables are not changed.
create schema if not exists ma_sales_private;
revoke all on schema ma_sales_private from public, anon;
grant usage on schema ma_sales_private to authenticated;

create table public.ma_sales_invoices (
 id bigint generated always as identity primary key,
 invoice_number text generated always as ('MA-INV-' || lpad(id::text,greatest(4,length(id::text)),'0')) stored unique,
 department text not null check (department in ('office','kitchen','hall','transportation')),
 kind text not null check (kind in ('sale','loan')),
 customer_type text not null check (customer_type in ('Vendor','School','Faculty','Other')),
 customer_name text not null check (length(btrim(customer_name)) between 1 and 200),
 customer_email text, customer_phone text, issue_date date not null, due_date date,
 notes text, created_by uuid not null, created_at timestamptz not null default now(),
 check (due_date is null or due_date >= issue_date)
);
create table public.ma_sales_lines (
 id bigint generated always as identity primary key,
 invoice_id bigint not null references public.ma_sales_invoices(id),
 inventory_item_id bigint references public.inventory_items(id) on delete restrict,
 item_name text not null check(length(btrim(item_name)) between 1 and 250),
 description text, unit text not null check(length(btrim(unit)) between 1 and 100),
 qty numeric(14,3) not null check(qty>0), unit_price numeric(14,2) check(unit_price>=0)
);
create table public.ma_sales_events (
 id bigint generated always as identity primary key,
 invoice_id bigint not null references public.ma_sales_invoices(id),
 line_id bigint references public.ma_sales_lines(id),
 event_type text not null check(event_type in ('return','payment','loan_payment','refund')),
 event_date date not null,
 qty numeric(14,3) check(qty>0), amount numeric(14,2) check(amount>0),
 method text check(method in ('Cash','Check','Credit Card','Other')),
 reference text, notes text,
 recorded_by uuid not null, created_at timestamptz not null default now(),
 check ((event_type='return' and line_id is not null and qty is not null and amount is null and method is null)
 or (event_type='loan_payment' and line_id is not null and qty is not null and amount is not null and method is not null)
 or (event_type in ('payment','refund') and line_id is null and qty is null and amount is not null and method is not null))
);
create index ma_sales_dept_idx on public.ma_sales_invoices(department,created_at desc);
create index ma_sales_line_invoice_idx on public.ma_sales_lines(invoice_id);
create index ma_sales_event_invoice_idx on public.ma_sales_events(invoice_id);
alter table public.ma_sales_invoices enable row level security;
alter table public.ma_sales_lines enable row level security;
alter table public.ma_sales_events enable row level security;
revoke all on public.ma_sales_invoices, public.ma_sales_lines, public.ma_sales_events from anon, authenticated;
grant select on public.ma_sales_invoices, public.ma_sales_lines, public.ma_sales_events to authenticated;
create policy ma_sales_invoice_read on public.ma_sales_invoices for select to authenticated using (public.has_app_section('sales_'||department));
create policy ma_sales_line_read on public.ma_sales_lines for select to authenticated using (exists(select 1 from public.ma_sales_invoices i where i.id=invoice_id and public.has_app_section('sales_'||i.department)));
create policy ma_sales_event_read on public.ma_sales_events for select to authenticated using (exists(select 1 from public.ma_sales_invoices i where i.id=invoice_id and public.has_app_section('sales_'||i.department)));

-- All inventory changes and invoice creation are one database transaction.
-- Privileged functions are kept outside the API-exposed schema and authorize each operation.
create function ma_sales_private.create_invoice(p_header jsonb,p_lines jsonb) returns bigint
language plpgsql security definer set search_path='' as $fn$
declare d text; k text; iid bigint; x jsonb; stock public.inventory_items%rowtype;
 product_id bigint; q numeric; p numeric; nm text; u text; issued date; due date;
begin
 d:=p_header->>'department'; k:=p_header->>'kind';
 if auth.uid() is null or d is null or d not in ('office','kitchen','hall','transportation') or not public.can_edit_app_section('sales_'||d) then raise exception 'You do not have permission to create this invoice' using errcode='42501'; end if;
 if k is null or k not in ('sale','loan') then raise exception 'Choose sale or loan'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter 1–100 items'; end if;
 issued:=(p_header->>'issue_date')::date; due:=nullif(p_header->>'due_date','')::date;
 if issued is null or issued>timezone('America/New_York',now())::date or (due is not null and due<issued) then raise exception 'Invalid transaction dates'; end if;
 -- Serialize stock-affecting sales and returns to avoid simultaneous overselling.
 perform pg_advisory_xact_lock(6482619700433::bigint);
 insert into public.ma_sales_invoices(department,kind,customer_type,customer_name,customer_email,customer_phone,issue_date,due_date,notes,created_by)
 values(d,k,p_header->>'customer_type',btrim(p_header->>'customer_name'),nullif(btrim(p_header->>'customer_email'),''),nullif(btrim(p_header->>'customer_phone'),''),issued,due,nullif(btrim(p_header->>'notes'),''),auth.uid()) returning id into iid;
 for x in select value from jsonb_array_elements(p_lines) loop
  product_id:=nullif(x->>'inventory_item_id','')::bigint; q:=(x->>'qty')::numeric; p:=nullif(x->>'unit_price','')::numeric; nm:=btrim(x->>'item_name'); u:=btrim(x->>'unit');
  if q is null or q<=0 or q>1000000 or q<>round(q,3) or (p is not null and (p<0 or p>1000000 or p<>round(p,2))) or (k='sale' and p is null) then raise exception 'Enter valid quantities and prices (price required for sales)'; end if;
  if product_id is not null then
   select * into stock from public.inventory_items where id=product_id for update;
   if not found or stock.is_active is false then raise exception 'Linked inventory item is unavailable'; end if;
   if not public.can_edit_app_section(case when lower(stock.inventory_type)='maintenance' then 'maintenance' else 'kitchen' end) then raise exception 'You do not have permission to adjust this inventory item' using errcode='42501'; end if;
   if stock.pack_tracking then raise exception 'Pack-tracked products require the existing stock adjustment workflow; use a manual item if needed'; end if;
   if coalesce(stock.qty_on_hand,0)<q then raise exception 'Insufficient stock for %',stock.item; end if;
   if nullif(btrim(stock.unit),'') is null then raise exception 'Set the stock unit before linking this item'; end if;
   nm:=stock.item;u:=stock.unit;
   update public.inventory_items set qty_on_hand=qty_on_hand-q,updated_at=now() where id=product_id;
  end if;
  insert into public.ma_sales_lines(invoice_id,inventory_item_id,item_name,description,unit,qty,unit_price) values(iid,product_id,nm,nullif(btrim(x->>'description'),''),u,q,p);
 end loop;
 if k='sale' and not exists(select 1 from public.ma_sales_lines where invoice_id=iid and unit_price>0) then raise exception 'A sale requires a positive total; use Take / Lend for no-price merchandise'; end if;
 return iid;
end $fn$;

create function ma_sales_private.add_event(p_invoice_id bigint,p_event jsonb) returns bigint
language plpgsql security definer set search_path='' as $fn$
declare h public.ma_sales_invoices%rowtype; l public.ma_sales_lines%rowtype; stock public.inventory_items%rowtype;
 t text; lid bigint; q numeric; a numeric; m text; ed date; remaining numeric; net_paid numeric; due numeric; eid bigint;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(6482619700433::bigint);
 select * into h from public.ma_sales_invoices where id=p_invoice_id for update;
 if not found or not public.can_edit_app_section('sales_'||h.department) then raise exception 'You do not have permission to record this transaction' using errcode='42501'; end if;
 t:=p_event->>'event_type'; lid:=nullif(p_event->>'line_id','')::bigint; q:=nullif(p_event->>'qty','')::numeric; a:=nullif(p_event->>'amount','')::numeric; m:=nullif(p_event->>'method',''); ed:=(p_event->>'event_date')::date;
 if ed is null or ed<h.issue_date or ed>timezone('America/New_York',now())::date then raise exception 'Invalid event date'; end if;
 if t is null or t not in ('return','payment','loan_payment','refund') then raise exception 'Invalid transaction type'; end if;
 if t in ('return','loan_payment') then
  select * into l from public.ma_sales_lines where id=lid and invoice_id=h.id for update;
  if not found then raise exception 'Select an item on this transaction'; end if;
  select l.qty-coalesce(sum(qty),0) into remaining from public.ma_sales_events where line_id=l.id and event_type in ('return','loan_payment');
  if q is null or q<=0 or q<>round(q,3) or q>remaining then raise exception 'Quantity exceeds the outstanding item quantity'; end if;
 end if;
 if t='return' then
  a:=null;m:=null;
  if l.inventory_item_id is not null then
   select * into stock from public.inventory_items where id=l.inventory_item_id for update;
   if not found or not public.can_edit_app_section(case when lower(stock.inventory_type)='maintenance' then 'maintenance' else 'kitchen' end) then raise exception 'You do not have permission to restore this inventory item' using errcode='42501'; end if;
   if stock.pack_tracking or stock.unit is distinct from l.unit then raise exception 'Stock tracking or unit changed; reconcile inventory before recording a return'; end if;
   update public.inventory_items set qty_on_hand=coalesce(qty_on_hand,0)+q,updated_at=now() where id=stock.id;
  end if;
 else
  if a is null or a<=0 or a>1000000000 or a<>round(a,2) or m is null or m not in ('Cash','Check','Credit Card','Other') then raise exception 'Enter a valid payment amount and method'; end if;
  if t='loan_payment' then
   if h.kind<>'loan' then raise exception 'Use Record Payment for a sale'; end if;
  else
   if h.kind<>'sale' then raise exception 'Select the quantity of a loan to settle by payment'; end if;
   lid:=null;q:=null;
   select coalesce(sum(round(lx.qty*lx.unit_price,2)-round(coalesce((select sum(ex.qty) from public.ma_sales_events ex where ex.line_id=lx.id and ex.event_type='return'),0)*lx.unit_price,2)),0) into due from public.ma_sales_lines lx where lx.invoice_id=h.id;
   select coalesce(sum(case when event_type='payment' then amount when event_type='refund' then -amount else 0 end),0) into net_paid from public.ma_sales_events where invoice_id=h.id;
   if t='payment' and a>due-net_paid then raise exception 'Payment exceeds the outstanding balance'; end if;
   if t='refund' and a>net_paid-due then raise exception 'Refund exceeds the customer credit balance'; end if;
  end if;
 end if;
 insert into public.ma_sales_events(invoice_id,line_id,event_type,event_date,qty,amount,method,reference,notes,recorded_by) values(h.id,lid,t,ed,q,a,m,nullif(btrim(p_event->>'reference'),''),nullif(btrim(p_event->>'notes'),''),auth.uid()) returning id into eid;
 return eid;
end $fn$;
revoke all on function ma_sales_private.create_invoice(jsonb,jsonb), ma_sales_private.add_event(bigint,jsonb) from public,anon;
grant execute on function ma_sales_private.create_invoice(jsonb,jsonb), ma_sales_private.add_event(bigint,jsonb) to authenticated;
create function public.ma_create_sales_invoice(p_header jsonb,p_lines jsonb) returns bigint language sql security invoker set search_path='' as $fn$ select ma_sales_private.create_invoice(p_header,p_lines) $fn$;
create function public.ma_add_sales_event(p_invoice_id bigint,p_event jsonb) returns bigint language sql security invoker set search_path='' as $fn$ select ma_sales_private.add_event(p_invoice_id,p_event) $fn$;
revoke all on function public.ma_create_sales_invoice(jsonb,jsonb),public.ma_add_sales_event(bigint,jsonb) from public,anon;
grant execute on function public.ma_create_sales_invoice(jsonb,jsonb),public.ma_add_sales_event(bigint,jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('ma-sales-documents','ma-sales-documents',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
create policy ma_sales_docs_read on storage.objects for select to authenticated using(bucket_id='ma-sales-documents' and exists(select 1 from public.ma_sales_invoices i where i.id::text=split_part(name,'/',1) and public.has_app_section('sales_'||i.department)));
create policy ma_sales_docs_insert on storage.objects for insert to authenticated with check(bucket_id='ma-sales-documents' and exists(select 1 from public.ma_sales_invoices i where i.id::text=split_part(name,'/',1) and public.can_edit_app_section('sales_'||i.department) and (split_part(name,'/',2)='general' or exists(select 1 from public.ma_sales_events ev where ev.invoice_id=i.id and ev.id::text=split_part(name,'/',2)))));