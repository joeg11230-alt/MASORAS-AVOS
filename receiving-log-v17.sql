-- Preserve existing receipt history, permissions, stock logic and function signature.
CREATE OR REPLACE FUNCTION public.record_purchase_order_delivery(p_rows jsonb, p_delivery_date date, p_finalize_short boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  ids bigint[]; group_count integer; found_count integer; x jsonb;
  q public.vendor_order_queue%rowtype; item public.inventory_items%rowtype;
  delta integer; expected_qty integer; next_qty integer; skip_stock boolean;
  h jsonb; qty_sum integer:=0; receipt_time timestamptz;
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
    delta:=(x->>'received')::integer;expected_qty:=(x->>'expected')::integer;skip_stock:=coalesce((x->>'skip_stock')::boolean,false);
    if delta is null or delta<0 or delta>1000000 or expected_qty is distinct from q.received_qty then raise exception 'Receipt quantity changed or is invalid; refresh and retry'; end if;
    if delta=0 and not coalesce(p_finalize_short,false) then continue; end if;
    receiver:=nullif(btrim(x->>'received_by'),''); delivery_clock:=nullif(btrim(x->>'delivery_time'),'');
    delivery_ref:=nullif(btrim(x->>'reference'),''); delivery_notes:=nullif(btrim(x->>'notes'),'');
    if x ? 'received_by' and receiver is null then raise exception 'Receiver name is required'; end if;
    if length(receiver)>100 or length(delivery_ref)>160 or length(delivery_notes)>2000 then raise exception 'Receiving metadata is too long'; end if;
    if delivery_clock is not null and delivery_clock !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Invalid delivery time'; end if;
    receipt_time:=case when delivery_clock is not null then (p_delivery_date + delivery_clock::time) at time zone 'America/New_York' when p_delivery_date=timezone('America/New_York',now())::date then now() else (p_delivery_date::timestamp+interval '12 hours') at time zone 'America/New_York' end;
    if receipt_time>now()+interval '1 minute' then raise exception 'Delivery time cannot be in the future'; end if;
    next_qty:=q.received_qty+delta;
    if delta>0 and q.inventory_item_id is not null and not skip_stock then
      select * into item from public.inventory_items where id=q.inventory_item_id for update;
      if not found then raise exception 'Linked stock item not found; choose record receipt only'; end if;
      a:=lower(btrim(coalesce(q.unit,'')));b:=lower(btrim(coalesce(item.unit,'')));
      a:=case a when 'cases' then 'case' when 'pieces' then 'piece' when 'bags' then 'bag' when 'boxes' then 'box' when 'packs' then 'pack' when 'packages' then 'package' when 'pounds' then 'lb' when 'pound' then 'lb' when 'lbs' then 'lb' when 'ounces' then 'oz' when 'ounce' then 'oz' else a end;
      b:=case b when 'cases' then 'case' when 'pieces' then 'piece' when 'bags' then 'bag' when 'boxes' then 'box' when 'packs' then 'pack' when 'packages' then 'package' when 'pounds' then 'lb' when 'pound' then 'lb' when 'lbs' then 'lb' when 'ounces' then 'oz' when 'ounce' then 'oz' else b end;
      if a='' or a<>b then raise exception 'Order unit differs from inventory unit; use record receipt only and adjust stock separately'; end if;
      update public.inventory_items set qty_on_hand=coalesce(qty_on_hand,0)+delta,updated_at=now() where id=item.id;
      if not found then raise exception 'You do not have permission to update the linked inventory item'; end if;
    end if;
    h:=coalesce(q.receipt_history,'[]'::jsonb);
    if q.received_qty>0 and jsonb_array_length(h)=0 then h:=jsonb_build_array(jsonb_build_object('qty',q.received_qty,'at',q.received_at,'date',case when q.received_at is not null then timezone('America/New_York',q.received_at)::date else null end,'legacy',true)); end if;
    if delta>0 or (coalesce(p_finalize_short,false) and receiver is not null and next_qty<q.qty) then
      h:=h||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('qty',delta,'date',p_delivery_date,'at',recorded_time,'stock_updated',delta>0 and q.inventory_item_id is not null and not skip_stock,'delivery_id',delivery_id,'event',case when delta=0 then 'closed_short' else 'delivery' end,'received_by',receiver,'delivery_time',delivery_clock,'reference',delivery_ref,'notes',delivery_notes,'recorded_by',auth.uid(),'short_qty',case when coalesce(p_finalize_short,false) and next_qty<q.qty then q.qty-next_qty else null end)));
    end if;
    finalized:=next_qty>=q.qty or coalesce(p_finalize_short,false);
    update public.vendor_order_queue set received_qty=next_qty,received_at=case when delta>0 then receipt_time else received_at end,receipt_history=h,status=case when finalized then 'received' else 'ordered' end,receipt_finalized_at=case when finalized then now() else receipt_finalized_at end where id=q.id and status='ordered';
    if not found then raise exception 'Order changed while receiving'; end if;
    qty_sum:=qty_sum+delta;
  end loop;
  if qty_sum=0 and not coalesce(p_finalize_short,false) then raise exception 'Enter at least one received quantity';end if;
  return qty_sum;
end $function$;
