alter table public.ma_sales_invoices add column if not exists revision integer not null default 0 check (revision>=0);
alter table public.ma_sales_invoices add column if not exists edited_at timestamptz;
alter table public.ma_sales_invoices add column if not exists edit_history jsonb not null default '[]'::jsonb check (jsonb_typeof(edit_history)='array');

create or replace function ma_sales_private.edit_invoice(p_invoice_id bigint,p_expected_revision integer,p_header jsonb,p_lines jsonb)
returns bigint language plpgsql security definer set search_path to '' as $fn$
declare
 h public.ma_sales_invoices%rowtype; oldline public.ma_sales_lines%rowtype; stock public.inventory_items%rowtype;
 d text; k text; issued date; due date; ship numeric; disc numeric; subtotal numeric;
 dept_label text; txn_label text; locked boolean; replace_lines boolean; old_lines jsonb; normalized jsonb:='[]'::jsonb;
 x jsonb; product_id bigint; lid bigint; q numeric; p numeric; lbs numeric; nm text; u text; adj record; next_revision integer;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(6482619700433::bigint);
 select * into h from public.ma_sales_invoices where id=p_invoice_id for update;
 if not found or not public.can_edit_app_section('sales_'||h.department) then raise exception 'You do not have permission to edit this invoice' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<>h.revision then raise exception 'This invoice was edited elsewhere. Close and reopen it before saving.'; end if;
 d:=p_header->>'department'; k:=p_header->>'kind';
 if d is null or d not in ('office','kitchen','hall','transportation') or not public.can_edit_app_section('sales_'||d) then raise exception 'You do not have permission to use this department' using errcode='42501'; end if;
 if k is null or k not in ('sale','loan') then raise exception 'Choose invoice or loan accounting'; end if;
 dept_label:=nullif(btrim(p_header->>'department_label'),''); txn_label:=nullif(btrim(p_header->>'transaction_label'),'');
 if char_length(dept_label)>100 or char_length(txn_label)>100 then raise exception 'Custom labels must be no more than 100 characters'; end if;
 issued:=(p_header->>'issue_date')::date; due:=nullif(p_header->>'due_date','')::date;
 if issued is null or issued>timezone('America/New_York',now())::date or (due is not null and due<issued) then raise exception 'Invalid invoice dates'; end if;
 ship:=coalesce(nullif(p_header->>'shipping','')::numeric,0); disc:=coalesce(nullif(p_header->>'discount','')::numeric,0);
 if ship<0 or disc<0 or ship>1000000 or disc>1000000 or ship<>round(ship,2) or disc<>round(disc,2) or (k='loan' and (ship<>0 or disc<>0)) then raise exception 'Invalid shipping or discount'; end if;
 select exists(select 1 from public.ma_sales_events where invoice_id=h.id) into locked;
 replace_lines:=p_lines is not null and jsonb_typeof(p_lines)<>'null';
 if locked and (replace_lines or d<>h.department or k<>h.kind or issued<>h.issue_date or ship<>h.shipping or disc<>h.discount) then
   raise exception 'Payment or return history exists. Only customer details, due date, notes and displayed labels can be edited.';
 end if;
 select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) into old_lines from public.ma_sales_lines l where l.invoice_id=h.id;
 if replace_lines then
  if jsonb_typeof(p_lines)<>'array' then raise exception 'Enter 1–100 items'; end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter 1–100 items'; end if;
  for x in select value from jsonb_array_elements(p_lines) loop
   lid:=nullif(x->>'line_id','')::bigint; product_id:=nullif(x->>'inventory_item_id','')::bigint; q:=(x->>'qty')::numeric; p:=nullif(x->>'unit_price','')::numeric; lbs:=nullif(x->>'lbs','')::numeric; nm:=btrim(x->>'item_name'); u:=btrim(x->>'unit');
   if q is null or q<=0 or q>1000000 or q<>round(q,3) or (p is not null and (p<0 or p>1000000 or p<>round(p,2))) or (k='sale' and p is null) or (lbs is not null and (lbs<0 or lbs>1000000000 or lbs<>round(lbs,3))) then raise exception 'Enter valid quantities, weights and prices (price required for sales)'; end if;
   oldline:=null;
   if lid is not null then
    select * into oldline from public.ma_sales_lines where id=lid and invoice_id=h.id;
    if not found or exists(select 1 from jsonb_array_elements(normalized) n where (n->>'line_id')::bigint=lid) then raise exception 'Invalid or repeated invoice line'; end if;
   end if;
   if product_id is not null then
    if oldline.id is not null and oldline.inventory_item_id=product_id and oldline.qty=q then
     nm:=oldline.item_name;u:=oldline.unit;
    else
     select * into stock from public.inventory_items where id=product_id for update;
     if not found or stock.is_active is false then raise exception 'Linked inventory item is unavailable'; end if;
     if not public.can_edit_app_section(case when lower(stock.inventory_type)='maintenance' then 'maintenance' else 'kitchen' end) then raise exception 'You do not have permission to adjust this inventory item' using errcode='42501'; end if;
     if stock.pack_tracking or nullif(btrim(stock.unit),'') is null or (oldline.id is not null and oldline.inventory_item_id=product_id and oldline.unit is distinct from stock.unit) then raise exception 'Stock tracking or unit changed; reconcile inventory before editing its quantity'; end if;
     nm:=stock.item;u:=stock.unit;
    end if;
   end if;
   if nullif(nm,'') is null or char_length(nm)>250 or nullif(u,'') is null or char_length(u)>100 then raise exception 'Enter an item name and unit';end if;
   normalized:=normalized||jsonb_build_array(jsonb_build_object('line_id',lid,'inventory_item_id',product_id,'item_name',nm,'unit',u,'qty',q,'unit_price',p,'lbs',lbs,'description',nullif(btrim(x->>'description'),''),'item_number',nullif(btrim(x->>'item_number'),''),'upc',nullif(btrim(x->>'upc'),'')));
  end loop;
  select coalesce(sum(round((n->>'qty')::numeric*(n->>'unit_price')::numeric,2)),0) into subtotal from jsonb_array_elements(normalized) n;
 else
  if k='sale' and exists(select 1 from public.ma_sales_lines where invoice_id=h.id and unit_price is null) then raise exception 'Enter a unit price for each sale item'; end if;
  select coalesce(sum(round(qty*unit_price,2)),0) into subtotal from public.ma_sales_lines where invoice_id=h.id;
 end if;
 if k='sale' and (subtotal+ship-disc<=0 or disc>subtotal) then raise exception 'Discount cannot exceed merchandise subtotal and invoice total must be positive'; end if;
 if replace_lines then
  -- Apply only the net difference, in product-id order. Header edits perform no inventory updates.
  for adj in
   with diffs as (
    select (l->>'inventory_item_id')::bigint id,-(l->>'qty')::numeric delta from jsonb_array_elements(old_lines) l
    union all select (l->>'inventory_item_id')::bigint id,(l->>'qty')::numeric delta from jsonb_array_elements(normalized) l
   ) select id,sum(delta) delta from diffs where id is not null group by id having sum(delta)<>0 order by id
  loop
   select * into stock from public.inventory_items where id=adj.id for update;
   if not found or not public.can_edit_app_section(case when lower(stock.inventory_type)='maintenance' then 'maintenance' else 'kitchen' end) then raise exception 'You do not have permission to adjust this inventory item' using errcode='42501'; end if;
   if stock.pack_tracking or exists(select 1 from jsonb_array_elements(old_lines||normalized) l where (l->>'inventory_item_id')::bigint=adj.id and (l->>'unit') is distinct from stock.unit) then raise exception 'Stock tracking or unit changed; reconcile inventory before editing this item'; end if;
   if adj.delta>0 and (stock.is_active is false or coalesce(stock.qty_on_hand,0)<adj.delta) then raise exception 'Insufficient or unavailable stock for %',stock.item; end if;
   update public.inventory_items set qty_on_hand=coalesce(qty_on_hand,0)-adj.delta,updated_at=now() where id=adj.id;
  end loop;
  delete from public.ma_sales_lines l where l.invoice_id=h.id and not exists(select 1 from jsonb_array_elements(normalized) n where (n->>'line_id')::bigint=l.id);
  for x in select value from jsonb_array_elements(normalized) loop
   lid:=(x->>'line_id')::bigint;
   if lid is null then
    insert into public.ma_sales_lines(invoice_id,inventory_item_id,item_name,description,unit,qty,unit_price,item_number,upc,lbs)
    values(h.id,(x->>'inventory_item_id')::bigint,x->>'item_name',x->>'description',x->>'unit',(x->>'qty')::numeric,(x->>'unit_price')::numeric,x->>'item_number',x->>'upc',(x->>'lbs')::numeric);
   else
    update public.ma_sales_lines set inventory_item_id=(x->>'inventory_item_id')::bigint,item_name=x->>'item_name',description=x->>'description',unit=x->>'unit',qty=(x->>'qty')::numeric,unit_price=(x->>'unit_price')::numeric,item_number=x->>'item_number',upc=x->>'upc',lbs=(x->>'lbs')::numeric where id=lid and invoice_id=h.id;
   end if;
  end loop;
 end if;
 next_revision:=h.revision+1;
 update public.ma_sales_invoices set department=d,kind=k,customer_type=p_header->>'customer_type',customer_name=btrim(p_header->>'customer_name'),customer_email=nullif(btrim(p_header->>'customer_email'),''),customer_phone=nullif(btrim(p_header->>'customer_phone'),''),issue_date=issued,due_date=due,notes=nullif(btrim(p_header->>'notes'),''),customer_rep=nullif(btrim(p_header->>'customer_rep'),''),payment_terms=nullif(btrim(p_header->>'payment_terms'),''),reference=nullif(btrim(p_header->>'reference'),''),shipping=ship,discount=disc,department_label=dept_label,transaction_label=txn_label,revision=next_revision,edited_at=now(),
 edit_history=h.edit_history||jsonb_build_array(jsonb_build_object('revision',next_revision,'edited_at',now(),'edited_by',auth.uid(),'previous_header',to_jsonb(h)-'edit_history','previous_lines',old_lines))
 where id=h.id;
 return h.id;
end $fn$;
revoke all on function ma_sales_private.edit_invoice(bigint,integer,jsonb,jsonb) from public,anon;
grant execute on function ma_sales_private.edit_invoice(bigint,integer,jsonb,jsonb) to authenticated;
create or replace function public.ma_edit_sales_invoice(p_invoice_id bigint,p_expected_revision integer,p_header jsonb,p_lines jsonb)
returns bigint language sql security invoker set search_path to '' as $fn$ select ma_sales_private.edit_invoice(p_invoice_id,p_expected_revision,p_header,p_lines) $fn$;
revoke all on function public.ma_edit_sales_invoice(bigint,integer,jsonb,jsonb) from public,anon;
grant execute on function public.ma_edit_sales_invoice(bigint,integer,jsonb,jsonb) to authenticated;