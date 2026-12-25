-- Invoice numbering and PO-style invoice fields; never change existing invoice numbers.
lock table public.ma_sales_invoices in access exclusive mode;
do $$ begin if exists(select 1 from public.ma_sales_invoices) then raise exception 'Existing invoices found; numbering change requires review'; end if; end $$;
alter table public.ma_sales_invoices alter column invoice_number set expression as ('MA-I' || lpad(id::text,greatest(4,length(id::text)),'0'));
alter table public.ma_sales_invoices add column customer_rep text check(length(customer_rep)<=200), add column payment_terms text check(length(payment_terms)<=200), add column reference text check(length(reference)<=160), add column shipping numeric(14,2) not null default 0 check(shipping>=0), add column discount numeric(14,2) not null default 0 check(discount>=0);
alter table public.ma_sales_lines add column item_number text check(length(item_number)<=150), add column upc text check(length(upc)<=50), add column lbs numeric(14,3) check(lbs>=0);
create or replace function ma_sales_private.create_invoice(p_header jsonb,p_lines jsonb) returns bigint
language plpgsql security definer set search_path='' as $fn$
declare d text; k text; iid bigint; x jsonb; stock public.inventory_items%rowtype;
 product_id bigint; q numeric; p numeric; nm text; u text; issued date; due date; ship numeric; disc numeric; subtotal numeric;
begin
 d:=p_header->>'department'; k:=p_header->>'kind';
 if auth.uid() is null or d is null or d not in ('office','kitchen','hall','transportation') or not public.can_edit_app_section('sales_'||d) then raise exception 'You do not have permission to create this invoice' using errcode='42501'; end if;
 if k is null or k not in ('sale','loan') then raise exception 'Choose sale or loan'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter 1–100 items'; end if;
 issued:=(p_header->>'issue_date')::date; due:=nullif(p_header->>'due_date','')::date;
 if issued is null or issued>timezone('America/New_York',now())::date or (due is not null and due<issued) then raise exception 'Invalid transaction dates'; end if;
 ship:=coalesce(nullif(p_header->>'shipping','')::numeric,0); disc:=coalesce(nullif(p_header->>'discount','')::numeric,0);
 if ship<0 or disc<0 or ship>1000000 or disc>1000000 or ship<>round(ship,2) or disc<>round(disc,2) or (k='loan' and (ship<>0 or disc<>0)) then raise exception 'Invalid shipping or discount'; end if;
 -- Serialize stock-affecting sales and returns to avoid simultaneous overselling.
 perform pg_advisory_xact_lock(6482619700433::bigint);
 insert into public.ma_sales_invoices(department,kind,customer_type,customer_name,customer_email,customer_phone,issue_date,due_date,notes,created_by,customer_rep,payment_terms,reference,shipping,discount)
 values(d,k,p_header->>'customer_type',btrim(p_header->>'customer_name'),nullif(btrim(p_header->>'customer_email'),''),nullif(btrim(p_header->>'customer_phone'),''),issued,due,nullif(btrim(p_header->>'notes'),''),auth.uid(),nullif(btrim(p_header->>'customer_rep'),''),nullif(btrim(p_header->>'payment_terms'),''),nullif(btrim(p_header->>'reference'),''),ship,disc) returning id into iid;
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
  insert into public.ma_sales_lines(invoice_id,inventory_item_id,item_name,description,unit,qty,unit_price,item_number,upc,lbs) values(iid,product_id,nm,nullif(btrim(x->>'description'),''),u,q,p,nullif(btrim(x->>'item_number'),''),nullif(btrim(x->>'upc'),''),nullif(x->>'lbs','')::numeric);
 end loop;
 select coalesce(sum(round(qty*unit_price,2)),0) into subtotal from public.ma_sales_lines where invoice_id=iid;
 if k='sale' and (subtotal+ship-disc<=0 or disc>subtotal) then raise exception 'Discount cannot exceed merchandise subtotal and invoice total must be positive'; end if;
 return iid;
end $fn$;

create or replace function ma_sales_private.add_event(p_invoice_id bigint,p_event jsonb) returns bigint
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
   due:=greatest(0,due-h.discount)+h.shipping;
   select coalesce(sum(case when event_type='payment' then amount when event_type='refund' then -amount else 0 end),0) into net_paid from public.ma_sales_events where invoice_id=h.id;
   if t='payment' and a>due-net_paid then raise exception 'Payment exceeds the outstanding balance'; end if;
   if t='refund' and a>net_paid-due then raise exception 'Refund exceeds the customer credit balance'; end if;
  end if;
 end if;
 insert into public.ma_sales_events(invoice_id,line_id,event_type,event_date,qty,amount,method,reference,notes,recorded_by) values(h.id,lid,t,ed,q,a,m,nullif(btrim(p_event->>'reference'),''),nullif(btrim(p_event->>'notes'),''),auth.uid()) returning id into eid;
 return eid;
end $fn$;
