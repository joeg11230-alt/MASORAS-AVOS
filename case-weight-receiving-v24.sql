-- Keep purchase-order quantities unchanged; allow fractional receipt quantities.
alter table public.vendor_order_queue alter column received_qty type numeric using received_qty::numeric;
CREATE OR REPLACE FUNCTION public.record_direct_inventory_delivery(p_request_id uuid, p_vendor_id bigint, p_delivery_date date, p_delivery_time text, p_received_by text, p_reference text, p_notes text, p_lines jsonb, p_invoice_photo text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v public.vendors%rowtype; item public.inventory_items%rowtype; prior public.direct_inventory_deliveries%rowtype;
  x jsonb; q numeric; before_qty numeric; after_qty numeric; seen_ids bigint[]:='{}'; seen_names text[]:='{}';
  result_lines jsonb:='[]'::jsonb; requested_at timestamptz;
  receiver text:=nullif(btrim(p_received_by),''); ref text:=nullif(btrim(p_reference),''); note_text text:=nullif(btrim(p_notes),'');
  row_unit text; row_name text; row_category text; row_type text; row_brand text; row_sku text; row_section text;
  receipt_only boolean; input_hash text; item_id bigint;
  input_mode text; input_amount numeric; case_weight numeric; expected_weight numeric; received_lb numeric; new_case_weight numeric;
begin
  if auth.uid() is null or not public.can_edit_app_section('receiving') then
    raise exception 'You do not have permission to record deliveries' using errcode='42501';
  end if;
  if p_request_id is null or p_vendor_id is null or p_delivery_date is null or p_delivery_time is null or p_delivery_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Vendor, full delivery date and time are required'; end if;
  if receiver is null or length(receiver)>100 or length(ref)>160 or length(note_text)>2000 then raise exception 'Enter a receiver and valid delivery details'; end if;
  requested_at:=(p_delivery_date + p_delivery_time::time) at time zone 'America/New_York';
  if requested_at>now()+interval '1 minute' or p_delivery_date<date '1900-01-01' then raise exception 'Enter a valid delivery date and time no later than now'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter 1 to 100 product lines'; end if;
  if p_invoice_photo is not null and (length(p_invoice_photo)>1500000 or p_invoice_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$') then raise exception 'Invoice attachment must be a JPEG photo under the size limit'; end if;
  input_hash:=md5(jsonb_build_array(p_vendor_id,p_delivery_date,p_delivery_time,receiver,ref,note_text,p_lines,p_invoice_photo)::text);
  -- Same transaction lock used by PO receiving; stock updates and receipt save are atomic.
  perform pg_advisory_xact_lock(6482619700422::bigint);
  select * into prior from public.direct_inventory_deliveries where id=p_request_id;
  if found then
    if prior.recorded_by=auth.uid() and prior.request_hash=input_hash then return prior.id; end if;
    raise exception 'This delivery record ID has already been used';
  end if;
  select * into v from public.vendors where id=p_vendor_id and is_active;
  if not found then raise exception 'Choose an active vendor'; end if;
  -- An exact repeat with a different request ID is blocked too, for example after a refresh.
  if exists(select 1 from public.direct_inventory_deliveries d where d.vendor_id=v.id and d.request_hash=input_hash) then
    raise exception 'This exact delivery is already recorded. Check Direct Delivery History before retrying.';
  end if;
  for x in select value from jsonb_array_elements(p_lines) loop
    q:=(x->>'quantity')::numeric; input_amount:=q;
    input_mode:=coalesce(nullif(x->>'quantity_unit',''),'stock');
    if input_mode not in ('stock','lb') then raise exception 'Choose inventory unit or pounds'; end if;
    if q is null or q::text in ('NaN','Infinity','-Infinity') or q<=0 or q>1000000 then raise exception 'Received quantity must be greater than zero'; end if;
    receipt_only:=coalesce((x->>'receipt_only')::boolean,false);
    item_id:=nullif(x->>'item_id','')::bigint;
    row_unit:=nullif(btrim(x->>'unit'),'');
    if row_unit is null or length(row_unit)>80 then raise exception 'Choose the stock unit'; end if;
    if item_id is not null then
      select * into item from public.inventory_items where id=item_id and vendor=v.vendor and is_active for update;
      if not found then raise exception 'Product is unavailable or does not belong to this vendor'; end if;
      if lower(btrim(coalesce(item.unit,'')))<>lower(row_unit) then raise exception 'Stock unit changed; refresh and retry'; end if;
    else
      if receipt_only then raise exception 'New products cannot be marked already counted'; end if;
      row_name:=nullif(btrim(x->>'name'),''); row_brand:=nullif(btrim(x->>'brand'),''); row_sku:=nullif(btrim(x->>'sku'),''); row_category:=nullif(btrim(x->>'category'),'');
      row_type:=coalesce(nullif(btrim(x->>'inventory_type'),''),'Kitchen');
      if row_name is null or length(row_name)>180 or length(row_brand)>120 or length(row_sku)>100 or length(row_category)>100 or row_type not in ('Kitchen','Maintenance') then raise exception 'Enter valid new product details'; end if;
      if lower(row_name)=any(seen_names) or exists(select 1 from public.inventory_items i where i.vendor=v.vendor and lower(btrim(i.item))=lower(row_name)) then raise exception 'Product already exists. Select the existing item instead.'; end if;
      row_section:=case when row_type='Maintenance' then 'maintenance' else 'kitchen' end;
      if not public.can_edit_app_section(row_section) then raise exception 'You do not have permission to add this product' using errcode='42501'; end if;
      new_case_weight:=nullif(x->>'pounds_per_case','')::numeric;
      if new_case_weight is not null and (new_case_weight::text in ('NaN','Infinity','-Infinity') or new_case_weight<=0 or new_case_weight>1000000 or lower(row_unit) not in ('case','cases')) then raise exception 'Enter a positive pounds-per-case weight for case products only'; end if;
      insert into public.inventory_items (vendor,item,brand,sku,category,inventory_type,unit,qty_on_hand,is_active,pounds_per_case)
      values(v.vendor,row_name,row_brand,row_sku,row_category,row_type,row_unit,0,true,new_case_weight) returning * into item;
      seen_names:=array_append(seen_names,lower(row_name));
    end if;
    if item.id=any(seen_ids) then raise exception 'Combine multiple quantities for the same product on one line'; end if;
    seen_ids:=array_append(seen_ids,item.id);
    case_weight:=case when lower(btrim(coalesce(item.unit,''))) in ('case','cases') and item.pounds_per_case>0 and item.pounds_per_case::text not in ('NaN','Infinity','-Infinity') then item.pounds_per_case else null end;
    if input_mode='lb' then
      expected_weight:=nullif(x->>'expected_case_weight','')::numeric;
      if case_weight is null or expected_weight is distinct from case_weight then raise exception 'Case weight is missing or changed. Reopen the delivery and try again.'; end if;
      q:=input_amount/case_weight;
      if q>1000000 then raise exception 'Converted case quantity exceeds the limit'; end if;
    end if;
    if item.pack_tracking and coalesce(item.pieces_per_unit,item.bags_per_unit) is not null then
      if abs(q*coalesce(item.pieces_per_unit,item.bags_per_unit)-round(q*coalesce(item.pieces_per_unit,item.bags_per_unit)))>0.000001 then raise exception 'Received quantity must equal a whole piece or bag in the configured stock unit'; end if;
      q:=round(q*coalesce(item.pieces_per_unit,item.bags_per_unit))/coalesce(item.pieces_per_unit,item.bags_per_unit);
    end if;
    received_lb:=case when case_weight is not null then case when input_mode='lb' then input_amount else q*case_weight end else null end;
    before_qty:=coalesce(item.qty_on_hand,0);
    after_qty:=before_qty;
    if not receipt_only then
      row_section:=case when lower(item.inventory_type)='maintenance' then 'maintenance' else 'kitchen' end;
      if not public.can_edit_app_section(row_section) then raise exception 'You do not have permission to update the linked inventory item' using errcode='42501'; end if;
      after_qty:=before_qty+q;
      if item.pack_tracking and coalesce(item.pieces_per_unit,item.bags_per_unit) is not null
        and abs(q*coalesce(item.pieces_per_unit,item.bags_per_unit)-round(q*coalesce(item.pieces_per_unit,item.bags_per_unit)))>0.000001 then
        raise exception 'Received quantity must equal a whole piece or bag in the configured stock unit';
      end if;
      update public.inventory_items set qty_on_hand=after_qty,updated_at=now() where id=item.id;
      if not found then raise exception 'Could not update the linked inventory item'; end if;
    end if;
    result_lines:=result_lines||jsonb_build_array(jsonb_build_object('item_id',item.id,'item_name',item.item,'quantity',q,'unit',item.unit,'inventory_type',item.inventory_type,'stock_updated',not receipt_only,'stock_before',before_qty,'stock_after',after_qty,'pounds_per_case',case_weight,'weight_lb',received_lb,'input_unit',input_mode,'input_quantity',input_amount));
  end loop;
  -- Compare normalized item quantities as well as raw request IDs. A physical receipt
  -- entered again in pounds rather than cases must not add inventory a second time.
  if exists (
    select 1 from public.direct_inventory_deliveries d
    where d.vendor_id=v.id and d.delivery_date=p_delivery_date
      and ((ref is not null and lower(btrim(d.reference))=lower(ref))
           or (d.delivery_time=p_delivery_time::time and coalesce(lower(btrim(d.reference)),'')=coalesce(lower(ref),'')))
      and (select jsonb_agg(jsonb_build_array((l->>'item_id')::bigint,round((l->>'quantity')::numeric,9)) order by (l->>'item_id')::bigint) from jsonb_array_elements(d.lines) l)
        = (select jsonb_agg(jsonb_build_array((l->>'item_id')::bigint,round((l->>'quantity')::numeric,9)) order by (l->>'item_id')::bigint) from jsonb_array_elements(result_lines) l)
  ) then raise exception 'A matching delivery is already recorded in cases or pounds. Check Direct Delivery History before retrying.'; end if;
  insert into public.direct_inventory_deliveries(id,vendor_id,vendor_name,delivery_date,delivery_time,delivered_at,received_by,reference,notes,lines,invoice_photo,request_hash)
  values(p_request_id,v.id,v.vendor,p_delivery_date,p_delivery_time::time,requested_at,receiver,ref,note_text,result_lines,p_invoice_photo,input_hash);
  return p_request_id;
end
$function$;
CREATE OR REPLACE FUNCTION public.record_purchase_order_delivery_weight(p_rows jsonb, p_delivery_date date, p_finalize_short boolean DEFAULT false)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  ids bigint[]; group_count integer; found_count integer; x jsonb;
  q public.vendor_order_queue%rowtype; item public.inventory_items%rowtype;
  delta numeric; expected_qty numeric; next_qty numeric; skip_stock boolean; input_mode text; input_amount numeric; case_weight numeric; expected_weight numeric; received_lb numeric; item_found boolean;
  h jsonb; qty_sum numeric:=0; receipt_time timestamptz;
  a text; b text; finalized boolean;
  receiver text; delivery_clock text; delivery_ref text; delivery_notes text;
  delivery_id uuid := pg_catalog.gen_random_uuid(); recorded_time timestamptz := now();
begin
  if auth.uid() is null or not (public.can_edit_app_section('receiving') or public.can_edit_app_section('order_queues')) then raise exception 'You do not have permission to receive orders' using errcode='42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)=0 or jsonb_array_length(p_rows)>500 then raise exception 'Select order lines to receive'; end if;
  if p_delivery_date is null or p_delivery_date>timezone('America/New_York',now())::date then raise exception 'Enter a delivery date no later than today'; end if;
  receipt_time:=case when p_delivery_date=timezone('America/New_York',now())::date then now() else (p_delivery_date::timestamp+interval '12 hours') at time zone 'America/New_York' end;
  select array_agg((j->>'id')::bigint) into ids from jsonb_array_elements(p_rows) j;
  if (select count(distinct v) from unnest(ids) v)<>cardinality(ids) then raise exception 'Duplicate or invalid order lines'; end if;
  perform pg_advisory_xact_lock(6482619700422::bigint);
  select count(*),count(distinct (vendor_id,coalesce(nullif(btrim(purchase_order_number),''),'REG:'||coalesce(closed_at::text,ordered_at::text,id::text)))) into found_count,group_count
  from (select * from public.vendor_order_queue where id=any(ids) and status='ordered' for update) l;
  if found_count<>cardinality(ids) or group_count<>1 then raise exception 'The order has changed or these lines belong to different orders. Refresh and retry.'; end if;
  for x in select value from jsonb_array_elements(p_rows) order by (value->>'id')::bigint loop
    select * into strict q from public.vendor_order_queue where id=(x->>'id')::bigint and status='ordered';
    delta:=(x->>'received')::numeric;input_amount:=delta;expected_qty:=(x->>'expected')::numeric;skip_stock:=coalesce((x->>'skip_stock')::boolean,false);
    input_mode:=coalesce(nullif(x->>'quantity_unit',''),'stock');
    if delta is null or delta::text in ('NaN','Infinity','-Infinity') or delta<0 or delta>1000000 or expected_qty is null or expected_qty::text in ('NaN','Infinity','-Infinity') or abs(expected_qty-q.received_qty)>0.000000001 or input_mode not in ('stock','lb') then raise exception 'Receipt quantity changed or is invalid; refresh and retry'; end if;
    if delta=0 and not coalesce(p_finalize_short,false) then continue; end if;
    receiver:=nullif(btrim(x->>'received_by'),''); delivery_clock:=nullif(btrim(x->>'delivery_time'),'');
    delivery_ref:=nullif(btrim(x->>'reference'),''); delivery_notes:=nullif(btrim(x->>'notes'),'');
    if x ? 'received_by' and receiver is null then raise exception 'Receiver name is required'; end if;
    if length(receiver)>100 or length(delivery_ref)>160 or length(delivery_notes)>2000 then raise exception 'Receiving metadata is too long'; end if;
    if delivery_clock is not null and delivery_clock !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Invalid delivery time'; end if;
    receipt_time:=case when delivery_clock is not null then (p_delivery_date + delivery_clock::time) at time zone 'America/New_York' when p_delivery_date=timezone('America/New_York',now())::date then now() else (p_delivery_date::timestamp+interval '12 hours') at time zone 'America/New_York' end;
    if receipt_time>now()+interval '1 minute' then raise exception 'Delivery time cannot be in the future'; end if;
    case_weight:=null; received_lb:=null; item_found:=false;
    if q.inventory_item_id is not null then
      if delta>0 and not skip_stock then
        select * into item from public.inventory_items where id=q.inventory_item_id for update;
      else
        select * into item from public.inventory_items where id=q.inventory_item_id;
      end if;
      item_found:=found;
      if item_found then
      a:=lower(btrim(coalesce(q.unit,'')));b:=lower(btrim(coalesce(item.unit,'')));
      a:=case a when 'cases' then 'case' when 'pieces' then 'piece' when 'bags' then 'bag' when 'boxes' then 'box' when 'packs' then 'pack' when 'packages' then 'package' when 'pounds' then 'lb' when 'pound' then 'lb' when 'lbs' then 'lb' when 'ounces' then 'oz' when 'ounce' then 'oz' else a end;
      b:=case b when 'cases' then 'case' when 'pieces' then 'piece' when 'bags' then 'bag' when 'boxes' then 'box' when 'packs' then 'pack' when 'packages' then 'package' when 'pounds' then 'lb' when 'pound' then 'lb' when 'lbs' then 'lb' when 'ounces' then 'oz' when 'ounce' then 'oz' else b end;
        if a='case' and b='case' and item.pounds_per_case>0 and item.pounds_per_case::text not in ('NaN','Infinity','-Infinity') then case_weight:=item.pounds_per_case; end if;
      end if;
    end if;
    if input_mode='lb' and delta>0 then
      expected_weight:=nullif(x->>'expected_case_weight','')::numeric;
      if case_weight is null or expected_weight is distinct from case_weight then raise exception 'Case weight is missing or changed; refresh and retry'; end if;
      delta:=input_amount/case_weight;
      if delta>1000000 then raise exception 'Converted case quantity exceeds the limit'; end if;
    end if;
    if delta>0 and item_found and not skip_stock and item.pack_tracking and coalesce(item.pieces_per_unit,item.bags_per_unit) is not null then
      if abs(delta*coalesce(item.pieces_per_unit,item.bags_per_unit)-round(delta*coalesce(item.pieces_per_unit,item.bags_per_unit)))>0.000001 then raise exception 'Received quantity must equal a whole piece or bag in the configured stock unit'; end if;
      delta:=round(delta*coalesce(item.pieces_per_unit,item.bags_per_unit))/coalesce(item.pieces_per_unit,item.bags_per_unit);
    end if;
    received_lb:=case when case_weight is not null then case when input_mode='lb' then input_amount else delta*case_weight end else null end;
    next_qty:=q.received_qty+delta;
    if abs(next_qty-q.qty)<0.000000001 then next_qty:=q.qty;end if;
    if delta>0 and q.inventory_item_id is not null and not skip_stock then
      if not item_found then raise exception 'Linked stock item not found; choose record receipt only'; end if;
      if a='' or a<>b then raise exception 'Order unit differs from inventory unit; use record receipt only and adjust stock separately'; end if;
      update public.inventory_items set qty_on_hand=coalesce(qty_on_hand,0)+delta,updated_at=now() where id=item.id;
      if not found then raise exception 'You do not have permission to update the linked inventory item'; end if;
    end if;
    h:=coalesce(q.receipt_history,'[]'::jsonb);
    if q.received_qty>0 and jsonb_array_length(h)=0 then h:=jsonb_build_array(jsonb_build_object('qty',q.received_qty,'at',q.received_at,'date',case when q.received_at is not null then timezone('America/New_York',q.received_at)::date else null end,'legacy',true)); end if;
    if delta>0 or (coalesce(p_finalize_short,false) and receiver is not null and next_qty<q.qty) then
      h:=h||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('qty',delta,'date',p_delivery_date,'at',recorded_time,'stock_updated',delta>0 and q.inventory_item_id is not null and not skip_stock,'delivery_id',delivery_id,'event',case when delta=0 then 'closed_short' else 'delivery' end,'received_by',receiver,'delivery_time',delivery_clock,'reference',delivery_ref,'notes',delivery_notes,'recorded_by',auth.uid(),'short_qty',case when coalesce(p_finalize_short,false) and next_qty<q.qty then q.qty-next_qty else null end,'pounds_per_case',case_weight,'weight_lb',received_lb,'input_unit',input_mode,'input_quantity',input_amount)));
    end if;
    finalized:=next_qty>=q.qty or coalesce(p_finalize_short,false);
    update public.vendor_order_queue set received_qty=next_qty,received_at=case when delta>0 then receipt_time else received_at end,receipt_history=h,status=case when finalized then 'received' else 'ordered' end,receipt_finalized_at=case when finalized then now() else receipt_finalized_at end where id=q.id and status='ordered';
    if not found then raise exception 'Order changed while receiving'; end if;
    qty_sum:=qty_sum+delta;
  end loop;
  if qty_sum=0 and not coalesce(p_finalize_short,false) then raise exception 'Enter at least one received quantity';end if;
  return qty_sum;
end $function$;
revoke execute on function public.record_purchase_order_delivery_weight(jsonb,date,boolean) from public, anon;
grant execute on function public.record_purchase_order_delivery_weight(jsonb,date,boolean) to authenticated;
-- Retain the existing signature for cached/older clients; all stock updates use the same transaction.
create or replace function public.record_purchase_order_delivery(p_rows jsonb,p_delivery_date date,p_finalize_short boolean default false)
returns integer language sql security invoker set search_path to '' as $legacy$
select public.record_purchase_order_delivery_weight(p_rows,p_delivery_date,p_finalize_short)::integer;
$legacy$;
