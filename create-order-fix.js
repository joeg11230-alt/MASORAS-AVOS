(()=>{
  const n=x=>Number(x)||0;
  const esc=s=>String(s??'').replace(/[&<>\"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
  const money=x=>x===null?'Not recorded':'$'+n(x).toFixed(2);
  const digits=s=>String(s||'').replace(/\D/g,'');
  const DAY_LABELS={sun:'Sunday',mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday'};

  async function fetchOrderData(vendorId,lineIds=null){
    let query=db.from('vendor_order_queue').select('*').eq('vendor_id',vendorId);
    query=lineIds?query.in('id',lineIds).in('status',['ordered','received']):query.eq('status','queued');
    const [qr,vr,or]=await Promise.all([
      query.order('added_at',{ascending:true}),
      db.from('vendors').select('*').eq('id',vendorId).maybeSingle(),
      db.from('organization_profile').select('*').eq('profile_key','masoras_avos').maybeSingle()
    ]);
    if(qr.error)throw qr.error;if(vr.error)throw vr.error;if(or.error)throw or.error;
    const rows=qr.data||[],v=vr.data||null,org=or.data||{};
    const ids=[...new Set(rows.map(r=>r.inventory_item_id).filter(Boolean))];
    let itemMap={};
    if(ids.length){const ir=await db.from('inventory_items').select('id,sku,price').in('id',ids);if(ir.error)throw ir.error;(ir.data||[]).forEach(i=>itemMap[i.id]=i)}
    return {rows,v,itemMap,org};
  }

  function ensureModal(){
    let m=document.querySelector('#poModal');
    const complete=m&&['#poOrgInfo','#poDelivery','#poVendorName','#poMeta','#poTable','#poTotals','#poExtra','#poActions','#poClose'].every(sel=>m.querySelector(sel));
    if(complete)return m;
    if(m)m.remove();
    m=document.createElement('div');m.id='poModal';m.className='modal';
    m.innerHTML=`<div class="box po-modal"><div class="print-area"><div class="queue-title"><div><h2 style="margin:0">Masoras Avos Purchase Order</h2><div id="poVendorName" class="po-vendor"></div></div><button id="poClose" class="print-hide" type="button">Close</button></div><div id="poOrgInfo" style="margin:12px 0;padding:12px;border:1px solid #d9dee7;border-radius:10px;background:#fbfdff"></div><div id="poDelivery" style="margin:12px 0;padding:12px;border:2px solid #1f4e78;border-radius:10px;background:#f5f9ff"></div><div id="poMeta" class="po-meta"></div><div id="poTable"></div><div id="poTotals" class="order-summary"></div><div id="poExtra"></div><div id="poActions" class="actions print-hide" style="margin-top:16px"></div></div></div>`;
    document.body.appendChild(m);
    m.querySelector('#poClose').onclick=()=>m.classList.remove('show');
    return m;
  }

  function formatAddress(org){const cityLine=[org.city,org.state,org.zip].filter(Boolean).join(org.city?', ':' ');return [org.address_line1,org.address_line2,cityLine].filter(Boolean).join(', ');}
  function formatTime(t){if(!t)return '';const [h,m]=t.split(':').map(Number);if(Number.isNaN(h))return t;const d=new Date();d.setHours(h,m||0,0,0);return d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
  function joinDays(days){if(days.length<=1)return days[0]||'';if(days.length===2)return days[0]+' & '+days[1];return days.slice(0,-1).join(', ')+' & '+days[days.length-1];}
  function scheduleLines(schedule){const s=schedule&&typeof schedule==='object'?schedule:{},groups=new Map();Object.entries(DAY_LABELS).forEach(([k,label])=>{if(!s[k]?.enabled)return;const start=formatTime(s[k]?.start),end=formatTime(s[k]?.end),hours=start&&end?start+' – '+end:start||end||'Allowed';if(!groups.has(hours))groups.set(hours,[]);groups.get(hours).push(label);});return [...groups.entries()].map(([hours,days])=>`${joinDays(days)}: ${hours}`);}
  function orgBlock(org){const addr=formatAddress(org);return `<div style="font-size:18px;font-weight:900">${esc(org.organization_name||'Masoras Avos')}</div>${org.contact_name?`<div><b>Contact:</b> ${esc(org.contact_name)}</div>`:''}${addr?`<div><b>Address:</b> ${esc(addr)}</div>`:''}${org.phone?`<div><b>Phone:</b> ${esc(org.phone)}${org.phone_ext?` Ext. ${esc(org.phone_ext)}`:''}</div>`:''}${org.cell?`<div><b>Cell:</b> ${esc(org.cell)}</div>`:''}${org.email?`<div><b>Email:</b> ${esc(org.email)}</div>`:''}`;}
  function deliveryBlock(schedule){const lines=scheduleLines(schedule);return `<div style="font-size:16px;font-weight:900;margin-bottom:5px">Allowed Delivery Days & Hours</div>${lines.length?lines.map(x=>`<div>${esc(x)}</div>`).join(''):'<div class="muted">No delivery schedule has been set for this vendor.</div>'}`;}
  function messageHeader(org,schedule){const addr=formatAddress(org),lines=[org.organization_name||'Masoras Avos'];if(org.contact_name)lines.push('Contact: '+org.contact_name);if(addr)lines.push('Address: '+addr);if(org.phone)lines.push('Phone: '+org.phone+(org.phone_ext?' Ext. '+org.phone_ext:''));if(org.cell)lines.push('Cell: '+org.cell);if(org.email)lines.push('Email: '+org.email);const delivery=scheduleLines(schedule);if(delivery.length)lines.push('','Allowed Delivery Days & Hours:',...delivery);return lines;}
  function sendOrderButtons(v,text,subject){const email=vendorContactLink('email',v?.email,'Email Order','?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(text))||'<button type="button" disabled title="Add an email address to this vendor">Email Order — No Email</button>';const sms=digits(v?.cell||v?.phone),textBtn=sms?`<a class="btn" href="sms:${sms}?body=${encodeURIComponent(text)}"><i class="bi bi-chat-dots-fill"></i> Text Order</a>`:'<button type="button" disabled title="Add a cell or phone number to this vendor">Text Order — No Number</button>';const wa=vendorContactLink('whatsapp',v?.whatsapp||v?.cell||v?.phone,'WhatsApp Order','?text='+encodeURIComponent(text))||'<button type="button" disabled title="Add a WhatsApp or cell number to this vendor">WhatsApp Order — No Number</button>';return email+textBtn+wa;}


  let poBusy=false;
  async function openPO(vendorId,lineIds=null){
    if(poBusy)return false;
    poBusy=true;
    try{
      vendorId=Number(vendorId);if(!vendorId)throw new Error('Vendor could not be identified for this order.');
      const historical=Array.isArray(lineIds);
      let po='';
      if(!historical){
        const initial=await fetchOrderData(vendorId);if(!initial.rows.length)throw new Error('There are no queued items for this vendor.');
        const assigned=await db.rpc('assign_vendor_purchase_order',{p_vendor_id:vendorId});if(assigned.error)throw assigned.error;
        po=String(assigned.data||'').trim();if(!po)throw new Error('No purchase order number was assigned.');
      }
      const {rows:r,v,itemMap,org}=await fetchOrderData(vendorId,lineIds);
      if(historical){if(!r.length||r.length!==lineIds.length)throw new Error('The saved order could not be loaded.');po=r[0].purchase_order_number||'';}
      if(!r.length||r.some(q=>(q.purchase_order_number||'')!==po))throw new Error('The order queue changed. Please reopen the purchase order.');
      const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const dateKey=x=>!x?'':/^\d{4}-\d{2}-\d{2}$/.test(x)?x:new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x));
      const dateLabel=x=>x?dateKey(x).split('-').slice(1).concat(dateKey(x).split('-')[0]).join('/'):'Not set';
      let issue=r[0].po_issue_date||dateKey(r[0].ordered_at||r[0].closed_at)||(!historical?today():'');
      let requested=r[0].requested_delivery_date||'';
      const deliveryDates=[...new Set(r.flatMap(q=>Array.isArray(q.receipt_history)&&q.receipt_history.length?q.receipt_history.map(e=>e.date||dateKey(e.at)):[dateKey(q.received_at)]).filter(Boolean))].sort();
      const dateReceived=deliveryDates.length?deliveryDates.map(dateLabel).join(', '):'Pending';
      const label=po?'PO # '+po:'Regular Order';
      const orderState=!historical?'Draft / not closed':r.some(q=>q.status==='ordered')?(r.some(q=>n(q.received_qty)>0)?'Partially received':'Awaiting delivery'):r.some(q=>n(q.received_qty)<n(q.qty))?'Closed short':'Received';
      try{[queues,window.queues].filter(Array.isArray).forEach(list=>list.forEach(q=>{const row=r.find(row=>Number(row.id)===Number(q.id));if(row)Object.assign(q,row)}))}catch{}
      const price=q=>q.unit_price!=null?n(q.unit_price):historical?null:n(itemMap[q.inventory_item_id]?.price),m=ensureModal(),cases=r.reduce((s,q)=>s+n(q.qty),0),grand=r.some(q=>price(q)===null)?null:r.reduce((s,q)=>s+n(q.qty)*price(q),0);
      m.querySelector('#poVendorName').textContent=v?.vendor||'Vendor';m.querySelector('#poOrgInfo').innerHTML=orgBlock(org);m.querySelector('#poDelivery').innerHTML=deliveryBlock(v?.delivery_schedule||{});
      const showMeta=()=>m.querySelector('#poMeta').innerHTML=`<div><b>PO #:</b> <span id="poNumberPrint">${esc(po||'Regular order')}</span></div><div><b>Ref:</b> <span id="poRefPrint">${esc(r[0]?.po_reference||'Not set')}</span></div><div><b>Date ordered:</b> ${esc(dateLabel(issue))}</div><div><b>Requested delivery by:</b> ${esc(dateLabel(requested))}</div><div><b>Actually delivered:</b> ${esc(dateReceived)}</div><div><b>Status:</b> ${esc(orderState)}</div>${v?.contact_person?`<div><b>Vendor Contact:</b> ${esc(v.contact_person)}</div>`:''}${v?.phone?`<div><b>Vendor Phone:</b> ${esc(v.phone)}${v.phone_ext?` ext. ${esc(v.phone_ext)}`:''}</div>`:''}${v?.email?`<div><b>Vendor Email:</b> ${esc(v.email)}</div>`:''}`;
      showMeta();
      m.querySelector('#poTable').innerHTML='<table><tr><th>Item</th><th>SKU</th><th>Qty</th><th>Unit</th><th>Lbs.</th><th>Unit Price</th><th>Total</th></tr>'+r.map(q=>{const p=price(q);return `<tr><td><b>${esc(q.item_name)}</b></td><td>${esc(itemMap[q.inventory_item_id]?.sku||'')}</td><td>${n(q.qty)}</td><td>${esc(q.unit||'')}</td><td><input type="number" class="po-lbs-edit print-hide" data-id="${q.id}" min="0" step=".01" value="${esc(q.lbs??'')}" style="width:75px"><span class="po-lbs-print" hidden>${esc(q.lbs??'')}</span></td><td>${money(p)}</td><td>${money(p===null?null:n(q.qty)*p)}</td></tr>`}).join('')+'</table>';
      m.querySelector('#poTotals').innerHTML=`<span>Total Quantity: ${cases}</span><span class="po-total">Grand Total: ${money(grand)}</span>`;
      const note=r[0]?.po_notes||'';
      const contactText=()=>{
        const lines=[...messageHeader(org,v?.delivery_schedule||{}),'','PURCHASE ORDER',label];
        if(r[0]?.po_reference)lines.push('Ref: '+r[0].po_reference);
        lines.push('Vendor: '+(v?.vendor||''),'Date ordered: '+dateLabel(issue),'Requested delivery by: '+dateLabel(requested),'');
        r.forEach(q=>lines.push('- '+q.item_name+': '+n(q.qty)+(q.unit?' '+q.unit:'')+(q.lbs?' | '+q.lbs+' lbs':'')+' @ '+money(price(q))+' = '+money(price(q)===null?null:n(q.qty)*price(q))));
        lines.push('','Total Quantity: '+cases,'Grand Total: '+money(grand));if(r[0]?.po_notes)lines.push('','Notes: '+r[0].po_notes);
        return {text:lines.join('\n'),subject:'Masoras Avos '+label+' - '+(v?.vendor||'Vendor')};
      };
      m.querySelector('#poExtra').innerHTML=`<div class="print-hide" style="margin-top:16px;padding:12px;border:1px solid #d9dee7;border-radius:10px;background:#f8fbfd"><div style="font-weight:800;margin-bottom:8px">Send Order Directly to Vendor</div><div class="row" id="poSendLinks"></div><div class="row" style="margin-top:8px"><button id="poDownloadPdf" type="button">Download PDF</button><button id="poSharePdf" type="button">Share PDF</button><button id="poEmailPdf" type="button">Email PDF</button><button id="poWhatsAppPdf" type="button">WhatsApp PDF</button></div><small class="muted">Share attaches the PDF on supported devices. Email / WhatsApp downloads it and opens the message for you to attach.</small></div><div id="poDateEdit" class="row print-hide" style="margin-top:14px"><label>Date ordered<input type="date" id="poIssueDate" value="${esc(issue)}"></label><label>Requested delivery by<input type="date" id="poRequestedDate" value="${esc(requested)}"></label><button type="button" id="poSaveDates">Save Dates</button></div><div id="poRefRow" class="row print-hide" style="margin-top:14px"><label style="flex:1">Reference<input id="poRefEdit" value="${esc(r[0]?.po_reference||'')}"></label><button type="button" id="poSaveRef">Save Reference / Lbs.</button></div><div style="margin-top:14px"><label class="print-hide"><b>Purchase Order Notes</b><textarea id="poNotesFix" rows="3">${esc(note)}</textarea></label><div class="row print-hide" style="margin-top:6px"><button id="savePoNotesFix" type="button">Save Notes</button></div><div id="poPrintedNotesFix" style="margin-top:8px;white-space:pre-wrap">${note?'<b>Notes:</b> '+esc(note):''}</div></div>`;
      const refreshLinks=()=>{const {text,subject}=contactText();m.querySelector('#poSendLinks').innerHTML=sendOrderButtons(v,text,subject)};
      refreshLinks();
      const saved=()=>{if(historical)return true;if(m.querySelector('#poIssueDate').value!==issue||m.querySelector('#poRequestedDate').value!==requested||m.querySelector('#poRefEdit').value.trim()!==(r[0].po_reference||'')||m.querySelector('#poNotesFix').value.trim()!==(r[0].po_notes||'')||[...m.querySelectorAll('.po-lbs-edit')].some(el=>String(r.find(q=>String(q.id)===el.dataset.id)?.lbs??'')!==el.value)){alert('Please save your dates, reference, pounds or notes before sending, printing or closing the order.');return false}return true};
      m.querySelector('#poSendLinks').onclick=e=>{if(e.target.closest('a')&&!saved())e.preventDefault()};
      const pdf=()=>window.createPurchaseOrderPdf({organization:org.organization_name||'Masoras Avos',label:'Purchase Order — '+label,filename:po||'Regular_'+r[0].id,meta:['Vendor: '+(v?.vendor||'Vendor'),'Date ordered: '+dateLabel(issue),'Requested delivery by: '+dateLabel(requested),'Actually delivered: '+dateReceived,'Status: '+orderState,...(r[0].po_reference?['Reference: '+r[0].po_reference]:[])],contact:[...messageHeader(org,v?.delivery_schedule||{}).slice(1),...(v?.contact_person?['Vendor contact: '+v.contact_person]:[]),...(v?.email?['Vendor email: '+v.email]:[])],rows:r.map(q=>[q.item_name,itemMap[q.inventory_item_id]?.sku||'',n(q.qty),q.unit||'',q.lbs??'',money(price(q)),money(price(q)===null?null:n(q.qty)*price(q))]),total:'Total quantity: '+cases+'   |   Grand total: '+money(grand),notes:r[0].po_notes||''});
      const download=()=>{if(!saved())return null;try{const f=pdf();window.downloadPurchaseOrderPdf(f);return f}catch(e){alert('Could not create PDF: '+e.message);return null}};
      m.querySelector('#poDownloadPdf').onclick=download;
      m.querySelector('#poSharePdf').onclick=async()=>{if(!saved())return;try{const f=pdf();if(navigator.canShare?.({files:[f]})){try{await navigator.share({files:[f],title:contactText().subject})}catch(e){if(e.name!=='AbortError')throw e}}else{window.downloadPurchaseOrderPdf(f);alert('PDF downloaded. Attach it to your email or WhatsApp message.')}}catch(e){alert('Could not share PDF: '+e.message)}};
      function sendPdf(kind){if(!saved())return;const link=m.querySelector('#poSendLinks .vendor-contact-'+kind);if(!link)return;const file=download();if(!file)return;const subject=contactText().subject,body='Please see attached purchase order '+(po||'')+'. Requested delivery by: '+dateLabel(requested)+'. Thank you.';
        const href=link.getAttribute('href').split('?')[0];const url=href+(kind==='email'?'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body):'?text='+encodeURIComponent(body));window.open(url,kind==='email'?'_self':'_blank',kind==='email'?'':'noopener');alert('PDF downloaded: '+file.name+'. Attach this file to the message before sending.');}
      m.querySelector('#poEmailPdf').disabled=!m.querySelector('#poSendLinks .vendor-contact-email');m.querySelector('#poEmailPdf').onclick=()=>sendPdf('email');
      m.querySelector('#poWhatsAppPdf').disabled=!m.querySelector('#poSendLinks .vendor-contact-whatsapp');m.querySelector('#poWhatsAppPdf').onclick=()=>sendPdf('whatsapp');
      m.querySelector('#poSaveDates').onclick=async()=>{const i=m.querySelector('#poIssueDate').value,d=m.querySelector('#poRequestedDate').value;if(!i||d&&d<i)return alert('Enter an order date and a requested delivery date on or after the order date.');if(!confirm('Save these order and requested delivery dates?'))return;const ids=r.map(q=>q.id),patch={po_issue_date:i,requested_delivery_date:d||null};const res=await db.from('vendor_order_queue').update(patch).in('id',ids).eq('status','queued').select('id');if(res.error||res.data?.length!==ids.length)return alert(res.error?.message||'Order changed. Please reopen it.');issue=i;requested=d;r.forEach(q=>Object.assign(q,patch));cachePatch(ids,patch);showMeta();refreshLinks();alert('Order dates saved.');};
      const cachePatch=(ids,patch)=>{try{[queues,window.queues].filter(Array.isArray).forEach(list=>list.forEach(q=>{if(ids.some(id=>Number(id)===Number(q.id)))Object.assign(q,patch)}))}catch{}};
      m.querySelector('#savePoNotesFix').onclick=async()=>{if(!confirm('Save purchase order notes?'))return;const val=m.querySelector('#poNotesFix').value.trim()||null,ids=r.map(x=>x.id),res=await db.from('vendor_order_queue').update({po_notes:val}).in('id',ids).eq('status','queued');if(res.error)return alert(res.error.message);r.forEach(q=>q.po_notes=val);cachePatch(ids,{po_notes:val});m.querySelector('#poPrintedNotesFix').innerHTML=val?'<b>Notes:</b> '+esc(val):'';refreshLinks();alert('Purchase order notes saved.');};
      m.querySelector('#poSaveRef').onclick=async()=>{if(!confirm('Save purchase order reference and pounds?'))return;const ref=m.querySelector('#poRefEdit').value.trim()||null,ids=r.map(x=>x.id),updates=[...m.querySelectorAll('.po-lbs-edit')].map(el=>({el,id:Number(el.dataset.id),value:el.value===''?null:Number(el.value)}));if(updates.some(x=>x.value!==null&&(!Number.isFinite(x.value)||x.value<0)))return alert('Enter valid nonnegative pounds.');try{const res=await db.from('vendor_order_queue').update({po_reference:ref}).in('id',ids).eq('status','queued');if(res.error)throw res.error;r.forEach(q=>q.po_reference=ref);cachePatch(ids,{po_reference:ref});m.querySelector('#poRefPrint').textContent=ref||'Not set';for(const u of updates){const q=r.find(row=>Number(row.id)===u.id);if(q&&String(q.lbs??'')!==String(u.value??'')){const res=await db.from('vendor_order_queue').update({lbs:u.value}).eq('id',u.id).eq('status','queued');if(res.error)throw res.error;q.lbs=u.value;cachePatch([u.id],{lbs:u.value});u.el.nextElementSibling.textContent=u.value??''}}refreshLinks();alert('Reference and pounds saved.')}catch(e){refreshLinks();alert('Could not save all changes: '+(e.message||e));}};
      m.querySelector('#poActions').innerHTML=`<button id="poPrintFix" type="button"><i class="bi bi-printer-fill"></i> Print Order</button><button class="primary" id="poVendorFix" type="button">Vendor Profile</button><button class="success" id="poCloseOrderFix" type="button">Close Order</button>`;
      m.querySelector('#poPrintFix').onclick=()=>{if(!saved())return;const style=document.createElement('style');style.textContent='@page{size:Letter portrait;margin:.35in}@media print{body.po-printing{background:white!important;margin:0!important;padding:0!important}body.po-printing>*:not(#poModal){display:none!important}body.po-printing #poModal{display:block!important;visibility:visible!important;position:static!important;background:white!important;padding:0!important}body.po-printing #poModal>.box{max-height:none!important;max-width:none!important;overflow:visible!important;width:100%!important;padding:0!important;background:white!important}body.po-printing #poModal .print-area{position:static!important;width:100%!important;max-width:none!important;background:white!important}#poModal table{font-size:10pt!important}#poModal th,#poModal td{padding:5px!important}#poModal thead{display:table-header-group}#poModal tr{break-inside:avoid}#poModal .po-lbs-print[hidden]{display:inline!important;visibility:visible!important}#poPrintedNotesFix{visibility:visible!important}}';document.body.classList.add('po-printing');document.head.appendChild(style);const clean=()=>{style.remove();document.body.classList.remove('po-printing')};window.addEventListener('afterprint',clean,{once:true});try{window.print()}catch(e){clean();throw e}};m.querySelector('#poVendorFix').onclick=()=>{m.classList.remove('show');try{switchTab('vendors');openVendor(vendorId)}catch(e){alert(e.message||e)}};m.querySelector('#poCloseOrderFix').onclick=()=>{if(!saved())return;closeVendorOrder(vendorId,r.map(q=>q.id)).catch(e=>alert(e.message||e))};if(historical){m.querySelector('#poDateEdit').hidden=true;m.querySelector('#poDateEdit').style.display='none';m.querySelector('#poRefRow').style.display='none';m.querySelector('#poNotesFix').closest('label').style.display='none';m.querySelector('#savePoNotesFix').parentElement.style.display='none';m.querySelector('#poCloseOrderFix').style.display='none';m.querySelectorAll('.po-lbs-edit').forEach(el=>{el.style.display='none';el.nextElementSibling.hidden=false});}m.classList.add('show');return true;
    }catch(e){console.error('Create Order failed',e);alert('Could not create purchase order: '+(e?.message||e));return false;}finally{poBusy=false}
  }

  window.openPurchaseOrder=openPO;
  window.openSavedPurchaseOrder=(vendorId,ids)=>openPO(vendorId,ids);
  document.addEventListener('click',e=>{
    const b=e.target.closest('button,a');if(!b||b.id==='vendorCreatePO')return;const label=(b.textContent||'').trim().toLowerCase();
    const isCreate=b.matches('.create-po,.fix-po,.create-vendor-po')||label==='create order'||label==='create purchase order'||label==='crear pedido';if(!isCreate)return;
    const card=b.closest('[data-queue-vendor]'),id=Number(b.dataset.vid||b.dataset.vendorId||card?.dataset.queueVendor||document.querySelector('#vid')?.value||0);if(!id)return;
    e.preventDefault();e.stopImmediatePropagation();
    Promise.resolve(window.openPurchaseOrder(id)).catch(err=>{console.error(err);alert(err?.message||err);});
  },true);
})();
