(()=>{
  const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n=x=>Number(x)||0;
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
  function renderCard(rows){
    const q=rows[0],v=vendorById(q.vendor_id),open=rows.some(x=>x.status==='ordered'),dates=[...new Set(rows.flatMap(x=>Array.isArray(x.receipt_history)&&x.receipt_history.length?x.receipt_history.map(z=>z.date||date(z.at)):(x.received_at?[date(x.received_at)]:[])).filter(Boolean))].sort(),matched=rows.map(x=>x.matched_invoice_id).filter(Boolean),invoiceText=matched.length===rows.length&&new Set(matched).size===1?'Invoice matched':matched.length?'Invoice partially matched':'Invoice not matched';
    return `<section class="card po-receipt-card" style="margin-bottom:12px" data-po-lines="${rows.map(x=>x.id).join(',')}"><div class="queue-title"><div><h3 style="margin:0">${e(v?.vendor||'Vendor')} — ${e(title(rows))}</h3><div class="muted">Date ordered: ${e(date(q.po_issue_date||q.ordered_at||q.closed_at))} · Requested delivery by: ${e(date(q.requested_delivery_date))}</div><div class="muted">Actually delivered: ${e(dates.length?dates.join(', '):'Pending')}</div><b>${e(status(rows))}</b> · <span>${e(invoiceText)}</span></div><div class="row"><button type="button" class="po-view-saved">View / Print PO</button><button type="button" class="po-match-invoice">Match Invoice</button></div></div><div class="po-invoice-panel" hidden></div><div style="overflow-x:auto"><table style="margin-top:12px"><thead><tr><th>Item</th><th>Ordered</th><th>Already received</th>${open?'<th>This delivery</th>':''}<th>Remaining</th><th>Status</th></tr></thead><tbody>${rows.map(x=>{
      const item=x.inventory_item_id?itemById(x.inventory_item_id):null,check=x.inventory_item_id&&(!item||!unit(x.unit)||unit(x.unit)!==unit(item?.unit)),active=x.status==='ordered';
      return `<tr><td>${e(x.item_name)}${!x.inventory_item_id?'<div class="muted">Receipt only — no linked inventory</div>':check&&active?`<label style="display:block;width:auto;font-size:12px"><input type="checkbox" class="po-receipt-only" data-id="${x.id}" style="width:auto"> Receipt only (stock unit differs / unavailable)</label>`:''}</td><td>${e(x.qty)} ${e(x.unit||'')}</td><td>${n(x.received_qty)}</td>${open?`<td>${active?`<input class="po-delivery-qty" type="number" min="0" step="1" data-id="${x.id}" aria-label="Received this delivery" placeholder="0" style="width:90px">`:'—'}</td>`:''}<td>${Math.max(0,n(x.qty)-n(x.received_qty))}</td><td>${x.status==='received'?(n(x.received_qty)<n(x.qty)?'Closed short':'Received'):(n(x.received_qty)>0?'Partial':'Pending')}</td></tr>`
    }).join('')}</tbody></table></div>${open?`<div class="row" style="margin-top:12px;align-items:end"><label>Actual delivery date<input class="po-delivery-date" type="date" value="${today()}" max="${today()}"></label><button type="button" class="po-fill-remaining">Fill remaining quantities</button><button type="button" class="success po-record-delivery">Record Delivery</button><button type="button" class="po-close-short">Close Remaining as Short</button></div><p class="muted">Enter only the quantities arriving in this delivery. Linked items with matching units update stock; invoice matching does not.</p>`:''}<details style="margin-top:8px"><summary>Delivery history</summary>${rows.flatMap(x=>(Array.isArray(x.receipt_history)&&x.receipt_history.length?x.receipt_history:x.received_at?[{qty:x.received_qty,date:date(x.received_at),legacy:true}]:[]).map(h=>`<div style="padding:5px 0">${e(h.date||date(h.at))} — ${e(x.item_name)}: ${e(h.qty)} ${e(x.unit||'')}${h.stock_updated===false?' (receipt only)':h.legacy?' (earlier record)':''}</div>`)).join('')||'<p class="muted">No delivery history yet.</p>'}</details></section>`;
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
    for(const q of active){const el=card.querySelector('.po-delivery-qty[data-id="'+q.id+'"]'),raw=el?.value||'0',v=Number(raw),check=card.querySelector('.po-receipt-only[data-id="'+q.id+'"]');if(!Number.isSafeInteger(v)||v<0)return alert('Enter nonnegative whole quantities.');if(v>0&&check&&!check.checked)return alert('For '+q.item_name+', the order unit differs from the stock unit. Check Receipt only or correct the units first.');payload.push({id:q.id,expected:n(q.received_qty),received:v,skip_stock:!q.inventory_item_id||!!check?.checked})}
    if(!payload.some(x=>x.received>0)&&!short)return alert('Enter at least one received quantity.');
    const d=card.querySelector('.po-delivery-date').value;if(!d||d>today())return alert('Enter an actual delivery date no later than today.');
    if(payload.some(x=>x.expected+x.received>n(active.find(q=>q.id===x.id).qty))&&!confirm('Some quantities exceed the order. Record the actual over-delivery?'))return;
    if(!confirm(short?'Record any entered delivery quantities and close all remaining shortages? Undelivered quantities will not be added to stock.':'Record this delivery and update matching linked inventory quantities? Remaining shortages stay open.'))return;
    busy=true;card.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{const res=await db.rpc('record_purchase_order_delivery',{p_rows:payload,p_delivery_date:d,p_finalize_short:short});if(res.error)throw res.error;await loadAll();alert(short?'Order closed; received quantities recorded.':'Delivery recorded. Remaining items stay open until received or closed short.')}catch(err){alert('Could not record delivery: '+(err.message||err));card.querySelectorAll('button').forEach(b=>b.disabled=false)}finally{busy=false}
  }
  window.renderReceiving=function(){
    const host=document.querySelector('#receivewrap');if(!host)return;const completeOpen=host.querySelector('#po-completed')?.open;
    const groups=grouped((queues||[]).filter(q=>['ordered','received'].includes(q.status))),open=groups.filter(g=>g.some(q=>q.status==='ordered')),closed=groups.filter(g=>g.every(q=>q.status==='received'));
    const sort=(a,b)=>String(b[0].ordered_at||b[0].closed_at||'').localeCompare(String(a[0].ordered_at||a[0].closed_at||''));
    host.innerHTML=(open.length?open.sort(sort).map(renderCard).join(''):'<div class="card">No orders are waiting to be received.</div>')+`<details id="po-completed" ${completeOpen?'open':''} style="margin-top:18px"><summary style="cursor:pointer;font-weight:800;padding:12px">Received / Closed Orders (${closed.length})</summary>${closed.length?closed.sort(sort).map(renderCard).join(''):'<p class="muted">No completed orders yet.</p>'}</details>`;
    host.querySelectorAll('.po-receipt-card').forEach(card=>{
      const ids=card.dataset.poLines.split(','),rows=groups.find(g=>g.length===ids.length&&g.every(q=>ids.includes(String(q.id))));if(!rows)return;
      card.querySelector('.po-view-saved').onclick=()=>window.openSavedPurchaseOrder(rows[0].vendor_id,rows.map(q=>q.id));
      card.querySelector('.po-match-invoice').onclick=()=>invoicePanel(card,rows);
      const fill=card.querySelector('.po-fill-remaining');if(fill)fill.onclick=()=>card.querySelectorAll('.po-delivery-qty').forEach(el=>{const q=rows.find(q=>String(q.id)===el.dataset.id);el.value=Math.max(0,n(q.qty)-n(q.received_qty))});
      const received=card.querySelector('.po-record-delivery');if(received)received.onclick=()=>record(card,rows,false);
      const short=card.querySelector('.po-close-short');if(short)short.onclick=()=>record(card,rows,true);
    })
  };
  window.receiveVendorOrder=function(vendorId){const rows=grouped((queues||[]).filter(q=>q.status==='ordered'&&String(q.vendor_id)===String(vendorId)));if(rows.length!==1)return alert('Choose a specific PO in Receiving.');switchTab('receiving');document.querySelector('.po-receipt-card[data-po-lines="'+rows[0].map(q=>q.id).join(',')+'"]')?.scrollIntoView({behavior:'smooth'})};
  try{window.renderReceiving()}catch{}
})();
