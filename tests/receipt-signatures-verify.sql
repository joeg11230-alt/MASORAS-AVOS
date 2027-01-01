set role authenticated;
set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
-- Signature wrappers store private proof tied to the original receipt, not an extra stock operation.
select public.record_signed_direct_delivery('22222222-2222-4222-8222-222222222222',1,current_date,'08:00','Receiver','INV1','', '[]', null,'{"signed_by":"Receiver","signature_png":"data:image/png;base64,AAAA"}');
select public.record_signed_direct_delivery('22222222-2222-4222-8222-222222222222',1,current_date,'08:00','Receiver','INV1','', '[]', null,'{"signed_by":"Receiver","signature_png":"data:image/png;base64,AAAA"}');
select public.record_signed_po_delivery('[{"id":10}]',current_date,false,'{"signed_by":"Receiver","signature_png":"data:image/png;base64,AAAA"}');
select public.ma_sign_sales_invoice(5,0,'{"signed_by":"Customer","signature_png":"data:image/png;base64,AAAA"}');
do $$ begin
  if (select count(*) from public.receipt_signatures)<>3 then raise exception 'Expected three receipt signatures'; end if;
  if (select count(*) from public.direct_inventory_deliveries)<>1 then raise exception 'Direct retry must not duplicate delivery'; end if;
  if (select received_qty from public.vendor_order_queue where id=10)<>1 then raise exception 'PO stock increment mismatch'; end if;
  begin perform public.record_signed_po_delivery('[{"id":10}]',current_date,false,'{"signed_by":"Receiver","signature_png":"invalid"}');raise exception 'should have rejected';exception when others then if sqlerrm='should have rejected' then raise;end if;end;
  if (select received_qty from public.vendor_order_queue where id=10)<>1 then raise exception 'Invalid signature changed PO'; end if;
  begin perform public.ma_sign_sales_invoice(5,0,'{"signed_by":"Other","signature_png":"data:image/png;base64,AAAA"}');raise exception 'should have rejected';exception when unique_violation then null;end;
end $$;
reset role;
update public.ma_sales_invoices set revision=1 where id=5;
set role authenticated;
do $$ begin
  begin perform public.ma_sign_sales_invoice(5,0,'{"signed_by":"Customer","signature_png":"data:image/png;base64,AAAA"}');raise exception 'should have rejected';exception when others then if sqlerrm='should have rejected' then raise;end if;end;
end $$;
select public.ma_sign_sales_invoice(5,1,'{"signed_by":"Customer","signature_png":"data:image/png;base64,BBBB"}');
do $$ begin
  if (select count(*) from public.receipt_signatures where receipt_type='sale')<>2 then raise exception 'Revisions should retain independent signatures';end if;
end $$;
set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
do $$ begin
 if exists(select 1 from public.receipt_signatures) then raise exception 'Unauthorized account can see signatures';end if;
 begin perform public.ma_sign_sales_invoice(5,1,'{"signed_by":"Unauthorized","signature_png":"data:image/png;base64,AAAA"}');raise exception 'should have rejected';exception when insufficient_privilege then null;end;
end $$;
reset role;
