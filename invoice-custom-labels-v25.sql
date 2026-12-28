alter table public.ma_sales_invoices add column if not exists department_label text check (department_label is null or char_length(department_label) between 1 and 100);
alter table public.ma_sales_invoices add column if not exists transaction_label text check (transaction_label is null or char_length(transaction_label) between 1 and 100);
CREATE OR REPLACE FUNCTION ma_sales_private.create_invoice(p_header jsonb, p_lines jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d text; k text; iid bigint; x jsonb; stock public.inventory_items%rowtype;
 product_id bigint; q numeric; p numeric; nm text; u text; issued date; due date; ship numeric; disc numeric; subtotal numeric; dept_label text; txn_label text;
begin
 d:=p_header->>'department'; k:=p_header->>'kind';
 if auth.uid() is null or d is null or d not in ('office','kitchen','hall','transportation') or not public.can_edit_app_section('sales_'||d) then raise exception 'You do not have permission to create this invoice' using errcode='42501'; end if;
 if k is null or k not in ('sale','loan') then raise exception 'Choose sale or loan'; end if;
 dept_label:=nullif(btrim(p_header->>'department_label'),''); txn_label:=nullif(btrim(p_header->>'transaction_label'),'');
 if char_length(dept_label)>100 or char_length(txn_label)>100 then raise exception 'Custom labels must be no more than 100 characters'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter 1–100 items'; end if;
 issued:=(p_header->>'issue_date')::date; due:=nullif(p_header->>'due_date','')::date;
 if issued is null or issued>timezone('America/New_York',now())::date or (due is not null and due<issued) then raise exception 'Invalid transaction dates'; end if;
 ship:=coalesce(nullif(p_header->>'shipping','')::numeric,0); disc:=coalesce(nullif(p_header->>'discount','')::numeric,0);
 if ship<0 or disc<0 or ship>1000000 or disc>1000000 or ship<>round(ship,2) or disc<>round(disc,2) or (k='loan' and (ship<>0 or disc<>0)) then raise exception 'Invalid shipping or discount'; end if;
 -- Serialize stock-affecting sales and returns to avoid simultaneous overselling.
 perform pg_advisory_xact_lock(6482619700433::bigint);
 insert into public.ma_sales_invoices(department,kind,customer_type,customer_name,customer_email,customer_phone,issue_date,due_date,notes,created_by,customer_rep,payment_terms,reference,shipping,discount,department_label,transaction_label)
 values(d,k,p_header->>'customer_type',btrim(p_header->>'customer_name'),nullif(btrim(p_header->>'customer_email'),''),nullif(btrim(p_header->>'customer_phone'),''),issued,due,nullif(btrim(p_header->>'notes'),''),auth.uid(),nullif(btrim(p_header->>'customer_rep'),''),nullif(btrim(p_header->>'payment_terms'),''),nullif(btrim(p_header->>'reference'),''),ship,disc,dept_label,txn_label) returning id into iid;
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
end $function$
