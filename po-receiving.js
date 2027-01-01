(()=>{
  const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n=x=>Number(x)||0;
  const CW=window.maCaseWeight;
  const orderWeight=q=>{const x=q.inventory_item_id?itemById(q.inventory_item_id):null;return CW.isCase(q.unit)&&CW.weight(x)?CW.weight(x):null};
  const receivedDisplay=(q,value)=>orderWeight(q)?CW.summary(value,orderWeight(q)):CW.number(value,6)+' '+(q.unit||'');
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const date=x=>!x?'Not set':/^\d{4}-\d{2}-\d{2}$/.test(x)?x:new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x));
  const unit=x=>{let u=String(x||'').trim().toLowerCase();return ({cases:'case',pieces:'piece',bags:'bag',boxes:'box',packs:'pack',packages:'package',pounds:'lb',pound:'lb',lbs:'lb',ounces:'oz',ounce:'oz'}[u]||u)};
  const key=q=>String(q.vendor_id)+'|'+(String(q.purchase_order_number||'').trim()||'REG:'+(q.closed_at||q.ordered_at||q.id));
  const grouped=rows=>{const m=new Map();rows.forEach(q=>{const k=key(q);if(!m.has(k))m.set(k,[]);m.get(k).push(q)});return [...m.values()]};
  const title=rows=>rows[0].purchase_order_number?'PO # '+rows[0].purchase_order_number:'Regular order';
  const status=rows=>rows.some(q=>q.status==='ordered')?(rows.some(q=>n(q.received_qty)>0)?'Partially received':'Awaiting delivery'):(rows.some(q=>n(q.received_qty)<n(q.qty))?'Closed short':'Received in full');
  let busy=false;
  window.closeVendorOrder=async function(vendorId,expectedIds=null){
    if(busy)return;busy=true;
    try{
      const qr=await db.from('vendor_order_queue').select('*').eq('vendor_id',vendorId).eq('status','queued');if(qr.error)throw qr.error;
      const rows=qr.data||[],ids=rows.map(q=>q.id);if(!rows.length)return alert('No queued items.');
      if(expectedIds&&(ids.length!==expectedIds.length||ids.some(id=>!expectedIds.some(x=>String(x)===String(id)))))throw new Error('The order queue changed. Reopen the purchase order before closing.');
      if(new Set(rows.map(q=>q.purchase_order_number||'')).size>1)throw new Error('This queue contains different PO numbers. Reopen the purchase order before closing.');
      if(!confirm('Close this '+title(rows)+' and move it to Receiving? This does not mark the items delivered.'))return;
      const now=new Date().toISOString(),r=await db.from('vendor_order_queue').update({status:'ordered',ordered_at:now,closed_at:now}).in('id',ids).eq('status','queued').select('id');if(r.error)throw r.error;if(r.data?.length!==ids.length)throw new Error('Some order lines changed. Refresh before continuing.');
      let warning=false;
      for(const q of rows)if(q.inventory_item_id){const ir=await db.from('inventory_items').update({last_ordered_date:q.po_issue_date||today(),updated_at:now}).eq('id',q.inventory_item_id);if(ir.error)warning=true}
      document.querySelector('#poModal')?.classList.remove('show');document.querySelector('#vendorModal')?.classList.remove('show');await loadAll();switchTab('receiving');if(warning)alert('Order was closed. Some linked last-ordered dates could not be updated.');
    }catch(err){alert('Could not close order: '+(err.message||err))}finally{busy=false}
  };
  const localTime=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const displayTime=v=>{if(!v)return '';const [h,m]=v.split(':').map(Number);return Number.isFinite(h)&&Number.isFinite(m)?(h%12||12)+':'+String(m).padStart(2,'0')+' '+(h>=12?'PM':'AM'):''};
  const receiverOptions=()=>[...new Set(['Yossi','Henry',...(queues||[]).flatMap(q=>Array.isArray(q.receipt_history)?q.receipt_history.map(h=>h.received_by):[]).filter(x=>typeof x==='string'&&x.trim())])].sort((a,b)=>a.localeCompare(b));
  function deliveryHistory(rows){
    const events=new Map();
    rows.forEach(x=>{const history=Array.isArray(x.receipt_history)&&x.receipt_history.length?x.receipt_history:x.received_at?[{qty:x.received_qty,date:date(x.received_at),legacy:true}]:[];history.forEach((h,i)=>{const k=h.delivery_id||x.id+':'+i;if(!events.has(k))events.set(k,{h,items:[]});events.get(k).items.push({x,h})})});
    return [...events.values()].sort((a,b)=>String(b.h.date||b.h.at||'').localeCompare(String(a.h.date||a.h.at||''))||String(b.h.at||'').localeCompare(String(a.h.at||''))).map(({h,items})=>'<div style="border:1px solid #d9dee7;padding:10px;margin:8px 0;border-radius:8px;background:#f8fbfd"><b>'+e(h.date||date(h.at))+(h.delivery_time?' • '+e(displayTime(h.delivery_time)):'')+'</b><div>Received / recorded by: <b>'+e(h.received_by||'Not recorded (earlier receipt)')+'</b></div>'+(h.reference?'<div>Delivery reference: '+e(h.reference)+'</div>':'')+(h.notes?'<div style="white-space:pre-wrap">Notes: '+e(h.notes)+'</div>':'')+(h.delivery_id?'<div data-receipt-signature="'+e(h.delivery_id)+'"></div>':'')+items.map(({x,h})=>'<div style="margin-top:3px">'+e(x.item_name)+': '+(h.event==='closed_short'?'remaining '+e(h.short_qty)+' closed short':e(h.weight_lb!=null?CW.summary(h.qty,h.pounds_per_case,h.weight_lb):orderWeight(x)?CW.summary(h.qty,orderWeight(x))+' · at current case weight':h.qty+' '+(x.unit||''))+(h.short_qty?' • '+e(h.short_qty)+' closed short':''))+(h.stock_updated===false&&h.event!=='closed_short'?' (receipt only)':'')+'</div>').join('')+'</div>').join('')||'<p class="muted">No delivery history yet.</p>';
  }
  function renderCard(rows){
    const q=rows[0],v=vendorById(q.vendor_id),open=rows.some(x=>x.status==='ordered'),dates=[...new Set(rows.flatMap(x=>Array.isArray(x.receipt_history)&&x.receipt_history.length?x.receipt_history.filter(z=>z.event!=='closed_short'&&n(z.qty)>0).map(z=>z.date||date(z.at)):(x.received_at?[date(x.received_at)]:[])).filter(Boolean))].sort(),matched=rows.map(x=>x.matched_invoice_id).filter(Boolean),invoiceText=matched.length===rows.length&&new Set(matched).size===1?'Invoice matched':matched.length?'Invoice partially matched':'Invoice not matched';
    return `<section class="card po-receipt-card" style="margin-bottom:12px" data-po-lines="${rows.map(x=>x.id).join(',')}"><div class="queue-title"><div><h3 style="margin:0">${e(v?.vendor||'Vendor')} — ${e(title(rows))}</h3><div class="muted">Date ordered: ${e(date(q.po_issue_date||q.ordered_at||q.closed_at))} · Requested delivery by: ${e(date(q.requested_delivery_date))}</div><div class="muted">Actually delivered: ${e(dates.length?dates.join(', '):'Pending')}</div><b>${e(status(rows))}</b> · <span>${e(invoiceText)}</span></div><div class="row"><button type="button" class="po-view-saved">View / Print PO</button><button type="button" class="po-match-invoice">Match Invoice</button></div></div><div class="po-invoice-panel" hidden></div><div style="overflow-x:auto"><table style="margin-top:12px"><thead><tr><th>Item</th><th>Ordered</th><th>Already received</th>${open?'<th>This delivery</th>':''}<th>Remaining</th><th>Status</th></tr></thead><tbody>${rows.map(x=>{
      const item=x.inventory_item_id?itemById(x.inventory_item_id):null,check=x.inventory_item_id&&(!item||!unit(x.unit)||unit(x.unit)!==unit(item?.unit)),active=x.status==='ordered';
      return `<tr><td>${e(x.item_name)}${!x.inventory_item_id?'<div class="muted">Receipt only — no linked inventory</div>':check&&active?`<label style="display:block;width:auto;font-size:12px"><input type="checkbox" class="po-receipt-only" data-id="${x.id}" style="width:auto"> Receipt only (stock unit differs / unavailable)</label>`:''}</td><td>${e(receivedDisplay(x,x.qty))}</td><td>${e(receivedDisplay(x,n(x.received_qty)))}</td>${open?`<td>${active?`<input class="po-delivery-qty" type="number" min="0" max="1000000" step="any" data-id="${x.id}" aria-label="Received this delivery" placeholder="0" style="width:100px">${orderWeight(x)?`<select class="po-delivery-mode" data-id="${x.id}" aria-label="Enter quantity in cases or pounds" style="margin-top:4px;min-width:105px"><option value="stock">Cases</option><option value="lb">Pounds (lb)</option></select><div class="po-delivery-weight muted" aria-live="polite">${e(CW.number(orderWeight(x)))} lb per case</div>`:''}`:'—'}</td>`:''}<td>${e(receivedDisplay(x,Math.max(0,n(x.qty)-n(x.received_qty))))}</td><td>${x.status==='received'?(n(x.received_qty)<n(x.qty)?'Closed short':'Received'):(n(x.received_qty)>0?'Partial':'Pending')}</td></tr>`
    }).join('')}</tbody></table></div>${open?`<div class="row" style="margin-top:12px;align-items:end"><label>Received by<select class="po-receiver" required><option value="">Select employee…</option>${receiverOptions().map(name=>`<option value="${e(name)}">${e(name)}</option>`).join('')}<option value="__other">Other — enter name</option></select></label><label class="po-other-receiver-label" hidden>Employee name<input class="po-other-receiver" maxlength="100" placeholder="Enter employee name"></label><label>Actual delivery date<input class="po-delivery-date" type="date" value="${today()}" max="${today()}"></label><label>Delivery time<input class="po-delivery-time" type="time" value="${localTime()}"></label><label>Invoice / delivery slip #<input class="po-delivery-reference" maxlength="160" placeholder="Optional"></label><label style="flex:1">Receiving notes<textarea class="po-delivery-notes" maxlength="2000" rows="2" placeholder="Shortages, damages, notes…"></textarea></label><button type="button" class="po-scan-barcode">Scan Product Barcode</button><button type="button" class="po-scan-document">Scan Invoice / Delivery Slip</button><button type="button" class="po-fill-remaining">Fill remaining quantities</button><button type="button" class="success po-record-delivery">Record Delivery</button><button type="button" class="po-close-short">Close Remaining as Short</button></div><p class="muted">Enter only the quantities arriving in this delivery. Case-weight products accept cases or pounds; the equivalent in both units is shown. Linked items with matching units update stock; invoice matching does not.</p>`:''}<details style="margin-top:8px"><summary>Delivery history</summary>${deliveryHistory(rows)}</details></section>`;
  }
  async function invoicePanel(card,rows){
    const panel=card.querySelector('.po-invoice-panel');if(!panel.hidden){panel.hidden=true;return}panel.hidden=false;panel.textContent='Loading vendor invoices…';
    try{
      const q=await db.from('vendor_invoices').select('id,invoice_number,invoice_date,amount').eq('vendor_id',rows[0].vendor_id).order('invoice_date',{ascending:false});if(q.error)throw q.error;
      const current=rows[0].matched_invoice_id||'',invoices=q.data||[];
      panel.innerHTML=`<div style="padding:12px;background:#f5f8fc;border-radius:8px;margin:8px 0"><label>Match to a saved invoice<select class="po-invoice-select"><option value="">Choose invoice / remove match</option>${invoices.map(i=>`<option value="${i.id}" ${String(i.id)===String(current)?'selected':''}>${e(i.invoice_number||'Invoice '+i.id)} · ${e(date(i.invoice_date))}${i.amount!=null?' · $'+n(i.amount).toFixed(2):''}</option>`).join('')}</select></label><div class="row" style="margin-top:8px"><button class="po-save-invoice" type="button">Save Invoice Match</button><button class="po-vendor-invoice" type="button">Open Vendor Invoices / Add Invoice</button></div><p class="muted">Matching an invoice does not mark items received, change stock, or mark the invoice paid.</p></div>`;
      panel.querySelector('.po-vendor-invoice').onclick=()=>{switchTab('vendors');openVendor(rows[0].vendor_id)};
      panel.querySelector('.po-save-invoice').onclick=async()=>{if(busy)return;const val=panel.querySelector('select').value;if(!val&&!current&&!rows.some(q=>q.matched_invoice_id))return alert('Choose an invoice first.');if(!confirm(val?'Match this PO to the selected invoice? No inventory quantities will change.':'Remove the invoice match?'))return;busy=true;try{const r=await db.rpc('match_purchase_order_invoice',{p_line_ids:rows.map(x=>x.id),p_invoice_id:val?Number(val):null});if(r.error)throw r.error;await loadAll();alert(val?'Invoice matched. Stock unchanged.':'Invoice match removed.')}catch(err){alert(err.message||err)}finally{busy=false}};
    }catch(err){panel.textContent='Could not load invoices: '+(err.message||err)}
  }
  async function record(card,rows,short){
    if(busy)return;const active=rows.filter(q=>q.status==='ordered'),payload=[];
    for(const q of active){const el=card.querySelector('.po-delivery-qty[data-id="'+q.id+'"]'),raw=el?.value||'0',v=Number(raw),check=card.querySelector('.po-receipt-only[data-id="'+q.id+'"]'),w=orderWeight(q),mode=card.querySelector('.po-delivery-mode[data-id="'+q.id+'"]')?.value||'stock';if(!Number.isFinite(v)||v<0||v>1000000)return alert('Enter valid nonnegative quantities.');if(v>0&&check&&!check.checked)return alert('For '+q.item_name+', the order unit differs from the stock unit. Check Receipt only or correct the units first.');if(mode==='lb'&&!w)return alert('Case weight is not set. Refresh this order.');payload.push({id:q.id,expected:n(q.received_qty),received:v,quantity_unit:mode,expected_case_weight:w,skip_stock:!q.inventory_item_id||!!check?.checked})}
    if(!payload.some(x=>x.received>0)&&!short)return alert('Enter at least one received quantity.');
    const selected=card.querySelector('.po-receiver').value,receiver=(selected==='__other'?card.querySelector('.po-other-receiver').value:selected).trim();if(!receiver||receiver.length>100)return alert('Select or enter the employee who received the delivery.');const d=card.querySelector('.po-delivery-date').value;if(!d||d>today())return alert('Enter an actual delivery date no later than today.');const deliveryTime=card.querySelector('.po-delivery-time').value||null;if(deliveryTime&&d===today()&&deliveryTime>localTime())return alert('Delivery time cannot be in the future.');const reference=card.querySelector('.po-delivery-reference').value.trim(),notes=card.querySelector('.po-delivery-notes').value.trim();payload.forEach(x=>Object.assign(x,{received_by:receiver,delivery_time:deliveryTime,reference,notes}));
    if(payload.some(x=>x.expected+(x.quantity_unit==='lb'&&x.expected_case_weight?x.received/x.expected_case_weight:x.received)>n(active.find(q=>q.id===x.id).qty)+1e-9)&&!confirm('Some quantities exceed the order. Record the actual over-delivery?'))return;
    if(reference&&payload.some(x=>x.received>0&&!x.skip_stock)){
      const prior=await db.from('direct_inventory_deliveries').select('id,reference').eq('vendor_id',rows[0].vendor_id).eq('delivery_date',d);
      if(prior.error)return alert('Could not check delivery history. Refresh and retry.');
      if(prior.data?.some(x=>String(x.reference||'').trim().toLowerCase()===reference.toLowerCase())&&!confirm('This invoice/slip was already recorded under Direct Deliveries. Verify that these quantities are separate and not already counted. Continue?'))return;
    }
    let signature=null;try{signature=card._maReceiptPad?.value()||null}catch(err){return alert(err.message)}
    if(!confirm(short?'Record any entered delivery quantities and close all remaining shortages? Undelivered quantities will not be added to stock.':'Record this delivery and update matching linked inventory quantities? Remaining shortages stay open.'))return;
    busy=true;card.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{const args={p_rows:payload,p_delivery_date:d,p_finalize_short:short};if(signature)args.p_signature=signature;const res=await db.rpc(signature?'record_signed_po_delivery':'record_purchase_order_delivery_weight',args);if(res.error)throw res.error;await loadAll();alert(short?'Order closed; received quantities recorded.':'Delivery recorded. Remaining items stay open until received or closed short.')}catch(err){alert('Could not record delivery: '+(err.message||err));card.querySelectorAll('button').forEach(b=>b.disabled=false)}finally{busy=false}
  }
  window.renderReceiving=function(){
    const host=document.querySelector('#receivewrap');if(!host)return;const completeOpen=host.querySelector('#po-completed')?.open;
    const groups=grouped((queues||[]).filter(q=>['ordered','received'].includes(q.status))),open=groups.filter(g=>g.some(q=>q.status==='ordered')),closed=groups.filter(g=>g.every(q=>q.status==='received'));
    const sort=(a,b)=>String(b[0].ordered_at||b[0].closed_at||'').localeCompare(String(a[0].ordered_at||a[0].closed_at||''));
    host.innerHTML=(open.length?open.sort(sort).map(renderCard).join(''):'<div class="card">No orders are waiting to be received.</div>')+`<details id="po-completed" ${completeOpen?'open':''} style="margin-top:18px"><summary style="cursor:pointer;font-weight:800;padding:12px">Received / Closed Orders (${closed.length})</summary>${closed.length?closed.sort(sort).map(renderCard).join(''):'<p class="muted">No completed orders yet.</p>'}</details>`;
    if(open.length){
      const toolbar=document.createElement('div');toolbar.className='row';toolbar.style.marginBottom='12px';
      const scan=document.createElement('button');scan.type='button';scan.className='primary';scan.textContent='Scan PO / Delivery Barcode';toolbar.append(scan);host.prepend(toolbar);
      scan.onclick=async()=>{
        const scanner=window.maProductScanner,code=await scanner.scan('Scan purchase order or product barcode');if(!code)return;
        const poMatches=open.filter(g=>g[0].purchase_order_number&&String(g[0].purchase_order_number).trim().toUpperCase()===code.trim().replace(/^\*|\*$/g,'').toUpperCase());
        let candidates=poMatches.map(g=>({id:g[0].id,item:'PO '+title(g),vendor:vendorById(g[0].vendor_id)?.vendor,group:g}));
        if(!candidates.length)candidates=open.flatMap(g=>g.filter(q=>q.status==='ordered'&&q.inventory_item_id&&scanner.match([itemById(q.inventory_item_id)].filter(Boolean),code).length).map(q=>({id:q.id,item:q.item_name+' — '+title(g),vendor:vendorById(q.vendor_id)?.vendor,group:g,line:q.id})));
        if(!candidates.length)return alert('No open PO matches this barcode. If this is an unplanned delivery, use Receive Without PO and scan the product there.');
        const hit=await scanner.choose(candidates,'Choose open purchase order');if(!hit)return;
        const card=host.querySelector('.po-receipt-card[data-po-lines="'+hit.group.map(q=>q.id).join(',')+'"]');if(!card)return alert('The order list changed. Scan again.');
        card.scrollIntoView({behavior:'smooth',block:'start'});
        if(hit.line){const field=card.querySelector('.po-delivery-qty[data-id="'+hit.line+'"]');field?.focus();field?.select()}else card.querySelector('.po-receiver')?.focus();
      };
    }
    host.querySelectorAll('.po-receipt-card').forEach(card=>{
      const ids=card.dataset.poLines.split(','),rows=groups.find(g=>g.length===ids.length&&g.every(q=>ids.includes(String(q.id))));if(!rows)return;
      card.querySelector('.po-view-saved').onclick=()=>window.openSavedPurchaseOrder(rows[0].vendor_id,rows.map(q=>q.id));
      card.querySelector('.po-match-invoice').onclick=()=>invoicePanel(card,rows);
      const receiver=card.querySelector('.po-receiver');if(receiver)receiver.onchange=()=>{const label=card.querySelector('.po-other-receiver-label');label.hidden=receiver.value!=='__other';if(!label.hidden)label.querySelector('input').focus()};
      card.querySelectorAll('.po-delivery-qty').forEach(el=>{const q=rows.find(q=>String(q.id)===el.dataset.id),w=orderWeight(q),mode=card.querySelector('.po-delivery-mode[data-id="'+q.id+'"]'),preview=el.closest('td').querySelector('.po-delivery-weight');if(!w||!mode||!preview)return;let previous='stock';const refresh=()=>{const v=Number(el.value);preview.textContent=CW.number(w)+' lb per case'+(el.value!==''&&Number.isFinite(v)&&v>=0?' · '+CW.summary(mode.value==='lb'?v/w:v,w,mode.value==='lb'?v:null):'')};el.oninput=refresh;mode.onchange=()=>{const v=Number(el.value);if(el.value!==''&&Number.isFinite(v)&&previous!==mode.value)el.value=String(Number((mode.value==='lb'?v*w:v/w).toPrecision(12)));previous=mode.value;refresh()};});
      const scanBarcode=card.querySelector('.po-scan-barcode');if(scanBarcode)scanBarcode.onclick=async()=>{
        const scanner=window.maProductScanner,code=await scanner.scan();if(!code||!card.isConnected)return;
        const candidates=rows.filter(q=>q.status==='ordered'&&q.inventory_item_id&&scanner.match([itemById(q.inventory_item_id)].filter(Boolean),code).length);
        if(!candidates.length)return alert('This barcode does not match an open item on this PO. Check the product or use Receive Without PO for a separate delivery.');
        const choice=await scanner.choose(candidates.map(q=>({id:q.id,item:q.item_name,vendor:vendorById(q.vendor_id)?.vendor,unit:q.unit})));
        if(choice){const field=card.querySelector('.po-delivery-qty[data-id="'+choice.id+'"]');field?.scrollIntoView({block:'center'});field?.focus();field?.select()}
      };
      const scanDoc=card.querySelector('.po-scan-document');if(scanDoc)scanDoc.onclick=async()=>{
        const products=rows.filter(q=>q.status==='ordered').map(q=>({...itemById(q.inventory_item_id),id:q.id,item:q.item_name,unit:q.unit}));
        const r=await window.maInvoiceScanner.open({products,vendor:vendorById(rows[0].vendor_id)?.vendor||''});if(!r||!card.isConnected)return;
        if(r.po&&rows[0].purchase_order_number&&r.po.toLowerCase()!==String(rows[0].purchase_order_number).toLowerCase()&&!confirm('The scanned PO number differs from this PO. Continue reviewing this delivery?'))return;
        if(r.lines.some(z=>card.querySelector('.po-delivery-qty[data-id="'+z.id+'"]')?.value)&&!confirm('Replace entered quantities for the selected lines?'))return;
        if(r.invoice){const ref=card.querySelector('.po-delivery-reference');if(!ref.value||confirm('Replace the delivery reference?'))ref.value=r.invoice}
        for(const z of r.lines){const f=card.querySelector('.po-delivery-qty[data-id="'+z.id+'"]');if(!f)continue;const m=card.querySelector('.po-delivery-mode[data-id="'+z.id+'"]');if(m&&m.value!=='stock'){m.value='stock';m.onchange?.()}f.value=String(z.quantity);f.oninput?.()}
        const note=card.querySelector('.po-delivery-notes');const txt=[r.date?'Invoice date: '+r.date:'',r.total?'Invoice total: $'+r.total:'',...r.lines.filter(z=>z.price!=null).map(z=>'Invoice price for '+(rows.find(q=>String(q.id)===String(z.id))?.item_name||z.id)+': $'+z.price.toFixed(2))].filter(Boolean).join(' · ');if(txt&&note.value.length+txt.length<2000)note.value+=(note.value?'\n':'')+txt;
        if(r.file){window.maPendingScannedInvoice={vendorId:rows[0].vendor_id,result:r};alert('Delivery details are ready for review. To save the original scanned invoice, use Match Invoice → Open Vendor Invoices / Add Invoice → Scan Invoice. This does not add stock.')}
      };
      const fill=card.querySelector('.po-fill-remaining');if(fill)fill.onclick=()=>card.querySelectorAll('.po-delivery-qty').forEach(el=>{const q=rows.find(q=>String(q.id)===el.dataset.id),w=orderWeight(q),mode=card.querySelector('.po-delivery-mode[data-id="'+q.id+'"]')?.value;const remaining=Math.max(0,n(q.qty)-n(q.received_qty));el.value=String(Number((mode==='lb'&&w?remaining*w:remaining).toPrecision(12)));el.oninput?.()});
      const received=card.querySelector('.po-record-delivery');if(received&&window.maReceiptSignature){const p=window.maReceiptSignature.pad({title:'Optional receiving signature',acknowledgement:'I acknowledge receipt of the listed delivery quantities.'});card._maReceiptPad=p;received.parentElement.before(p.root)}
      if(received)received.onclick=()=>record(card,rows,false);
      const short=card.querySelector('.po-close-short');if(short)short.onclick=()=>record(card,rows,true);
    });
    window.maReceiptSignature?.hydrate(host,'po');
  };
  window.receiveVendorOrder=function(vendorId){const rows=grouped((queues||[]).filter(q=>q.status==='ordered'&&String(q.vendor_id)===String(vendorId)));if(rows.length!==1)return alert('Choose a specific PO in Receiving.');switchTab('receiving');document.querySelector('.po-receipt-card[data-po-lines="'+rows[0].map(q=>q.id).join(',')+'"]')?.scrollIntoView({behavior:'smooth'})};
  try{window.renderReceiving()}catch{}
})();

