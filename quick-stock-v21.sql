-- Dated quick inventory updates. Existing inventory RLS remains authoritative.
alter table public.inventory_items add column if not exists quick_stock_history jsonb not null default '[]'::jsonb;

create or replace function public.quick_inventory_stock_update(
  p_item_id bigint, p_request_id uuid, p_date date, p_mode text,
  p_unit text, p_amount numeric, p_expected_qty numeric, p_expected_stock_unit text,
  p_reverse_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $function$
declare
  r public.inventory_items%rowtype;
  h jsonb; prior jsonb; entry jsonb;
  before_qty numeric; next_qty numeric; used_delta numeric; converted numeric;
  base_count integer; divisor integer; stock_unit text; event_date date;
begin
  if p_request_id is null or p_mode is null or p_mode not in ('used','remaining','undo') then
    raise exception 'Select a valid stock update';
  end if;
  select * into r from public.inventory_items where id=p_item_id for update;
  if not found or not public.can_edit_app_section(case when lower(coalesce(r.inventory_type,'kitchen'))='maintenance' then 'maintenance' else 'kitchen' end) then
    raise exception 'You do not have permission to update this item';
  end if;
  if r.is_active is false then raise exception 'This product is inactive'; end if;
  h:=coalesce(r.quick_stock_history,'[]'::jsonb);
  before_qty:=coalesce(r.qty_on_hand,0);
  stock_unit:=coalesce(nullif(trim(r.unit),''),'stock unit');
  select e into prior from jsonb_array_elements(h) e where e->>'id'=p_request_id::text limit 1;
  if found then return jsonb_build_object('qty_on_hand',before_qty,'entry',prior,'duplicate',true); end if;
  if p_expected_qty is null or p_expected_qty::text in ('NaN','Infinity','-Infinity') or abs(before_qty-p_expected_qty)>0.00000001 or stock_unit is distinct from p_expected_stock_unit then
    raise exception 'Stock changed since you opened this update. Refresh the item, then try again.';
  end if;
  if before_qty<0 or before_qty::text in ('NaN','Infinity','-Infinity') then raise exception 'Correct the existing stock count first'; end if;
  if r.pack_tracking then base_count:=coalesce(r.pieces_per_unit,r.bags_per_unit); end if;
  if base_count is not null and abs(before_qty*base_count-round(before_qty*base_count))>0.000001 then raise exception 'Current stock does not match the pack configuration. Set an actual count in the item editor first.'; end if;
  if p_mode='undo' then
    select e into prior from jsonb_array_elements(h) e where e->>'id'=p_reverse_id::text and e->>'mode' in ('used','remaining') limit 1;
    if not found then raise exception 'The original entry was not found'; end if;
    if exists(select 1 from jsonb_array_elements(h) e where e->>'reverse_id'=p_reverse_id::text) then raise exception 'This entry has already been undone'; end if;
    if prior->>'stock_unit' is distinct from stock_unit then raise exception 'The stock unit has changed. Correct the count manually instead.'; end if;
    event_date:=(prior->>'date')::date;
    next_qty:=before_qty-(prior->>'stock_delta')::numeric;
    used_delta:=-(prior->>'used_delta')::numeric;
  else
    if p_date is null or p_date>(now() at time zone 'America/New_York')::date then raise exception 'Select today or an earlier date'; end if;
    if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<0 or p_amount>1000000 or (p_mode='used' and p_amount=0) then raise exception 'Enter a valid quantity'; end if;
    if p_unit='stock' then converted:=p_amount;
    elsif p_unit in ('pieces','bags') and r.pack_tracking then
      divisor:=case when p_unit='pieces' then r.pieces_per_unit else r.bags_per_unit end;
      if divisor is null or divisor<=0 or p_amount<>round(p_amount) then raise exception 'Enter a whole number in a configured pack unit'; end if;
      converted:=p_amount/divisor;
    else raise exception 'This unit is not configured for this item'; end if;
    if base_count is not null then
      if abs(converted*base_count-round(converted*base_count))>0.000001 then raise exception 'Choose an amount that equals a whole piece or bag'; end if;
      converted:=round(converted*base_count)/base_count;
    end if;
    event_date:=p_date;
    next_qty:=case when p_mode='used' then before_qty-converted else converted end;
    used_delta:=greatest(before_qty-next_qty,0);
  end if;
  if base_count is not null then
    if abs(next_qty*base_count-round(next_qty*base_count))>0.000001 then raise exception 'The pack configuration has changed. Use the item editor to correct the count'; end if;
    next_qty:=round(next_qty*base_count)/base_count;
  end if;
  if next_qty<0 then raise exception 'Not enough stock remaining'; end if;
  if p_mode<>'undo' then used_delta:=greatest(before_qty-next_qty,0); end if;
  entry:=jsonb_build_object('id',p_request_id,'date',event_date,'at',now(),'mode',p_mode,'input_unit',p_unit,'amount',p_amount,'stock_unit',stock_unit,'before',before_qty,'after',next_qty,'stock_delta',next_qty-before_qty,'used_delta',used_delta,'reverse_id',p_reverse_id,'recorded_by',coalesce(auth.jwt()->>'email',''));
  update public.inventory_items set qty_on_hand=next_qty,quick_stock_history=h||jsonb_build_array(entry),updated_at=now() where id=p_item_id;
  if not found then raise exception 'Stock update was not saved'; end if;
  return jsonb_build_object('qty_on_hand',next_qty,'entry',entry,'duplicate',false);
end;
$function$;
revoke execute on function public.quick_inventory_stock_update(bigint,uuid,date,text,text,numeric,numeric,text,uuid) from public, anon;
grant execute on function public.quick_inventory_stock_update(bigint,uuid,date,text,text,numeric,numeric,text,uuid) to authenticated;
