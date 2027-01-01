/* Direct receiving: a delivery with no order or PO, recorded atomically with inventory. */
(()=>{
  'use strict';
  if(window.maDirectReceivingInstalled)return;
  window.maDirectReceivingInstalled=true;
  const section=document.querySelector('#receiving'), host=document.querySelector('#receivewrap');
  if(!section||!host)return;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const eastDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const eastTime=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const dateLabel=v=>{const [y,m,d]=String(v||'').split('-');return y&&m&&d?m+'/'+d+'/'+y:'Not recorded'};
  const timeLabel=v=>{const [h,m]=String(v||'').split(':').map(Number);return Number.isInteger(h)&&Number.isInteger(m)?(h%12||12)+':'+String(m).padStart(2,'0')+' '+(h>=12?'PM':'AM'):'Not recorded'};
  const CW=window.maCaseWeight;
  const panel=document.createElement('section');panel.className='card';panel.id='directReceivingPanel';
  panel.innerHTML=`
    <style>
      #directReceivingPanel [hidden]{display:none!important}
      #directReceivingPanel{border-top:4px solid #188047;margin-bottom:14px}
      #directReceivingPanel .dr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:12px 0}
      #directReceivingPanel label{display:flex;flex-direction:column;gap:4px;font-weight:600}
      #directReceivingPanel input,#directReceivingPanel select,#directReceivingPanel textarea{width:100%;box-sizing:border-box}
      #directReceivingPanel .dr-row{border:1px solid #d9dee7;border-radius:10px;padding:11px;margin:8px 0;background:#fafbfd}
      #directReceivingPanel .dr-check{display:flex;flex-direction:row;align-items:center;font-size:13px;font-weight:400}
      #directReceivingPanel .dr-check input{width:auto}
      #directReceivingPanel .dr-history-entry{border-top:1px solid #d9dee7;padding:12px 0}
      #directReceivingPanel .dr-history-entry:first-child{border-top:0}
      #directReceivingPanel .dr-image{display:block;max-width:100%;max-height:75vh;border-radius:8px;margin:10px 0}
      #directReceivingPanel .dr-new{border-left:3px solid #188047;padding-left:10px}
      #directReceivingPanel .dr-actions{display:flex;gap:9px;flex-wrap:wrap;align-items:center}
    </style>
    <div class="dr-actions" style="justify-content:space-between"><h2 style="margin:0">Direct Deliveries</h2><button type="button" class="success" id="drOpen" hidden>+ Receive Without PO</button></div>
    <p id="drStatus" class="muted" role="status"></p>
    <form id="drForm" hidden>
      <div class="dr-grid">
        <label>Vendor<select id="drVendor" required><option value="">Select vendor…</option></select></label>
        <label>Delivery date (month / day / year)<input id="drDate" type="date" required min="1900-01-01"></label>
        <label>Delivery time (ET)<input id="drTime" type="time" required step="60"></label>
        <label>Received by<select id="drReceiver" required><option value="">Select employee…</option><option>Yossi</option><option>Henry</option><option value="__other">Other — enter name</option></select></label>
        <label id="drOtherLabel" hidden>Employee name<input id="drOther" maxlength="100"></label>
        <label>Invoice / delivery slip #<input id="drRef" maxlength="160" placeholder="Optional"></label>
        <label>Invoice / delivery slip photo<input id="drPhoto" type="file" accept="image/*"></label><button type="button" id="drScanInvoice">Scan Invoice / Delivery Slip</button>
        <label>Receiving notes<textarea id="drNotes" maxlength="2000" rows="2" placeholder="Optional"></textarea></label>
      </div>
      <div id="drLines"></div>
      <div class="dr-actions"><button id="drAdd" type="button">+ Add Product Line</button><button id="drSave" type="submit" class="success">Record Delivery &amp; Update Stock</button><button id="drCancel" type="button">Cancel</button></div>
      <p class="muted">Enter quantities in the product’s inventory unit, or choose pounds when a pounds-per-case weight is saved. Both measurements are shown automatically. Check “Already counted” if the delivery is already included in the on-hand stock so it is not added again.</p>
      <p id="drFormMsg" role="alert" class="muted"></p>
    </form>
    <details id="drHistory" style="margin-top:10px"><summary style="font-weight:700;cursor:pointer">Direct Delivery History</summary>
      <div class="dr-actions" style="margin:10px 0"><button id="drRefresh" type="button">Refresh History</button><button id="drMore" type="button" hidden>Load More</button></div><div id="drHistoryList" role="status" class="muted"></div>
    </details>`;
  section.insertBefore(panel,host);
  const $=s=>panel.querySelector(s), form=$('#drForm'), msg=$('#drStatus'), formMsg=$('#drFormMsg'), lines=$('#drLines');
  const receiptPad=window.maReceiptSignature?.pad({title:'Optional receiving signature',acknowledgement:'I acknowledge receipt of the listed delivery quantities.'});
  if(receiptPad){lines.after(receiptPad.root);form.addEventListener('reset',()=>receiptPad.clear())}
  let vendorList=[], productList=[], busy=false, loadGeneration=0, offset=0, canReceive=false, activeUser=null;
  const errorMessage=err=>String(err?.message||err||'Unknown error');
  const setMessage=(el,text,error=false)=>{el.textContent=text;el.style.color=error?'#a52020':''};
  const setBusy=val=>{busy=val;form.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=val)};
  function setReceiverOptions(names=[]){
    const list=[...new Set(['Yossi','Henry',...names.filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
    $('#drReceiver').innerHTML='<option value="">Select employee…</option>'+list.map(x=>'<option>'+esc(x)+'</option>').join('')+'<option value="__other">Other — enter name</option>';
  }
  $('#drReceiver').onchange=()=>{const other=$('#drReceiver').value==='__other';$('#drOtherLabel').hidden=!other;$('#drOther').required=other};
  async function getPermission(){
    const sess=await db.auth.getSession();activeUser=sess.data?.session?.user?.id||null;
    if(!activeUser){canReceive=false;$('#drOpen').hidden=true;form.hidden=true;$('#drHistoryList').replaceChildren();return false}
    const p=await db.rpc('can_edit_app_section',{section_name:'receiving'});canReceive=!p.error&&p.data===true;
    $('#drOpen').hidden=!canReceive;return canReceive;
  }
  async function startForm(){
    if(busy)return;
    setMessage(msg,'Loading vendors and products…');
    try{
      if(!await getPermission())throw Error('Your user account does not have permission to receive deliveries.');
      const [v,p,h]=await Promise.all([
        db.from('vendors').select('id,vendor').eq('is_active',true).order('vendor'),
        db.from('inventory_items').select('id,item,vendor,unit,brand,qty_on_hand,inventory_type,is_active,pounds_per_case,barcode,case_barcode,sku,case_pack,vendor_item_description').eq('is_active',true).order('item'),
        db.from('direct_inventory_deliveries').select('received_by').order('recorded_at',{ascending:false}).limit(100)
      ]);
      if(v.error||p.error)throw v.error||p.error;
      vendorList=v.data||[];productList=p.data||[];setReceiverOptions((h.data||[]).map(x=>x.received_by));
      form.reset();lines.replaceChildren();$('#drOtherLabel').hidden=true;$('#drOther').required=false;
      $('#drDate').max=eastDate();$('#drDate').value=eastDate();$('#drTime').value=eastTime();
      $('#drVendor').innerHTML='<option value="">Select vendor…</option>'+vendorList.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.vendor)+'</option>').join('');
      addLine();form.hidden=false;setMessage(msg,'');setMessage(formMsg,'');$('#drVendor').focus();
    }catch(err){setMessage(msg,errorMessage(err),true)}
  }
  const selectedVendor=()=>vendorList.find(x=>String(x.id)===$('#drVendor').value);
  function productOptions(){
    const vendor=selectedVendor();
    const p=vendor?productList.filter(x=>x.vendor===vendor.vendor):[];
    return '<option value="">Select product…</option>'+p.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.item+(x.brand?' — '+x.brand:'')+' ('+(x.unit||'unit not set')+')')+'</option>').join('')+(vendor?'<option value="__new">+ New inventory product</option>':'');
  }
  function addLine(){
    if(lines.children.length>=100)return;
    const el=document.createElement('div');el.className='dr-row';
    el.innerHTML=`
      <div class="dr-grid">
        <label>Product<select class="dr-product" required>${productOptions()}</select><button type="button" class="dr-scan-product">Scan Barcode</button></label>
        <label>Received quantity<input class="dr-qty" type="number" min="0.000001" max="1000000" step="any" required placeholder="0"></label><label class="dr-qty-mode-label" hidden>Enter quantity as<select class="dr-qty-mode"><option value="stock">Cases</option><option value="lb">Pounds (lb)</option></select></label>
        <label>Stock unit<input class="dr-unit" readonly placeholder="Select a product"></label>
      </div>
      <div class="dr-new" hidden>
        <div class="dr-grid">
          <label>New product name<input class="dr-name" maxlength="180"></label>
          <label>Unit<select class="dr-newunit"><option>Case</option><option>Piece</option><option>Bag</option><option>Box</option><option>Jar</option><option>Tray</option><option>Package</option><option>lb</option><option>oz</option><option>Each</option><option value="__other">Other…</option></select></label>
          <label class="dr-custom-unit-label" hidden>Custom unit<input class="dr-custom-unit" maxlength="80"></label>
          <label>Inventory<select class="dr-type"><option>Kitchen</option><option>Maintenance</option></select></label>
          <label>Category<input class="dr-category" maxlength="100" placeholder="Frozen, dry goods, etc."></label>
          <label class="dr-case-weight-label" hidden>Pounds per case<input class="dr-case-weight" type="number" min="0.000001" max="1000000" step="any" placeholder="e.g. 12"></label><label>Brand<input class="dr-brand" maxlength="120"></label>
          <label>Item #<input class="dr-sku" maxlength="100"></label><label>Individual product UPC<input class="dr-barcode" maxlength="256"></label><label>Case barcode<input class="dr-case-barcode" maxlength="256"></label><label>Case pack<input class="dr-case-pack" maxlength="120" placeholder="e.g. 4 x 1 gal"></label><label>Price per stock unit ($)<input class="dr-new-price" min="0" step="0.01" type="number"></label>
        </div>
      </div>
      <div class="dr-actions"><span class="dr-stock muted"></span><b class="dr-weight-preview" style="color:#176741" aria-live="polite"></b><label class="dr-check"><input type="checkbox" class="dr-only"> Already counted — record receipt only</label><button type="button" class="dr-remove">Remove</button></div>`;
    lines.appendChild(el);
    const sel=el.querySelector('.dr-product'), newArea=el.querySelector('.dr-new'), unit=el.querySelector('.dr-unit'), nu=el.querySelector('.dr-newunit'), custom=el.querySelector('.dr-custom-unit'), only=el.querySelector('.dr-only'), stock=el.querySelector('.dr-stock'), name=el.querySelector('.dr-name'),qty=el.querySelector('.dr-qty'),mode=el.querySelector('.dr-qty-mode'),modeLabel=el.querySelector('.dr-qty-mode-label'),weightInput=el.querySelector('.dr-case-weight'),weightLabel=el.querySelector('.dr-case-weight-label'),preview=el.querySelector('.dr-weight-preview');
    let lastMode='stock';
    const weight=()=>sel.value==='__new'?CW.weight({unit:unit.value,pounds_per_case:weightInput.value}):CW.weight(productList.find(x=>String(x.id)===sel.value));
    function showWeight(){const w=weight(),val=Number(qty.value);modeLabel.hidden=!w;if(!w){mode.value='stock';lastMode='stock';preview.textContent='';return;}preview.textContent=CW.number(w)+' lb per case'+(qty.value!==''&&Number.isFinite(val)&&val>0?' · Received: '+CW.summary(mode.value==='lb'?val/w:val,w,mode.value==='lb'?val:null):'');}
    el.currentCaseWeight=weight;
    qty.oninput=showWeight;mode.onchange=()=>{const w=weight(),val=Number(qty.value);if(qty.value!==''&&Number.isFinite(val)&&w&&lastMode!==mode.value)qty.value=String(Number((mode.value==='lb'?val*w:val/w).toPrecision(12)));lastMode=mode.value;showWeight()};weightInput.oninput=showWeight;
    function syncUnit(){const isOther=nu.value==='__other';el.querySelector('.dr-custom-unit-label').hidden=!isOther;custom.required=sel.value==='__new'&&isOther;if(sel.value==='__new')unit.value=isOther?custom.value.trim():nu.value;weightLabel.hidden=sel.value!=='__new'||!CW.isCase(unit.value);showWeight()}
    function update(){const isNew=sel.value==='__new',product=productList.find(x=>String(x.id)===sel.value);newArea.hidden=!isNew;name.required=isNew;only.disabled=isNew||!product;if(isNew||!product)only.checked=false;unit.value=isNew?'':product?.unit||'';mode.value='stock';lastMode='stock';qty.value='';stock.textContent=isNew?'New product will be created with the received quantity.':product?'On hand: '+(CW.weight(product)?CW.summary(product.qty_on_hand??0,CW.weight(product)):(product.qty_on_hand??0)+' '+(product.unit||'')):'';
      syncUnit()}
    sel.onchange=update;nu.onchange=syncUnit;custom.oninput=syncUnit;
    el.querySelector('.dr-remove').onclick=()=>{el.remove();if(!lines.children.length)addLine()};
    el.querySelector('.dr-scan-product').onclick=async()=>{
      if(!selectedVendor())return alert('Select the vendor first.');
      const scanner=window.maProductScanner;if(!scanner)return alert('Scanner unavailable. Refresh the app.');
      const code=await scanner.scan();if(!code||!el.isConnected)return;
      const allMatches=scanner.match(productList,code),matches=allMatches.filter(p=>p.vendor===selectedVendor()?.vendor);
      if(matches.length){const hit=await scanner.choose(matches);if(!hit)return;if(sel.value&&sel.value!==String(hit.id)&&!confirm('Replace the product in this line?'))return;const oldQty=qty.value;sel.value=String(hit.id);update();if(oldQty&&confirm('Keep the entered quantity for the scanned item?')){qty.value=oldQty;showWeight()}qty.focus();return}
      if(allMatches.length&&!confirm('This barcode matches '+allMatches.map(x=>x.item+' ('+x.vendor+')').join(', ')+'. Create a separate item for this selected vendor?'))return;
      if(sel.value&&sel.value!=='__new'&&!confirm('Replace this line with a new item?'))return;
      if(!confirm('Barcode not found under this vendor. Add a new product to the delivery?'))return;
      const type=await scanner.codeType();if(!type||!el.isConnected)return;
      if(sel.value!=='__new'){sel.value='__new';update()}
      el.querySelector(type==='barcode'?'.dr-barcode':'.dr-case-barcode').value=code;name.focus();
    };
    update();return el;
  }
  $('#drVendor').onchange=()=>{lines.querySelectorAll('.dr-product').forEach(el=>{el.innerHTML=productOptions();el.value='';el.onchange()})};
  $('#drAdd').onclick=addLine;
  $('#drScanInvoice').onclick=async()=>{
    const vendor=selectedVendor();if(!vendor)return alert('Select the vendor first.');
    if(!window.maInvoiceScanner)return alert('Invoice scanner unavailable. Refresh the app.');
    const reviewed=await window.maInvoiceScanner.open({vendor:vendor.vendor,products:productList.filter(p=>p.vendor===vendor.vendor),file:$('#drPhoto').files[0]||null});
    if(!reviewed||form.hidden||selectedVendor()?.id!==vendor.id)return;
    if(reviewed.invoice&&(!$('#drRef').value||confirm('Replace the invoice / slip number?')))$('#drRef').value=reviewed.invoice;
    if(reviewed.preview&&(!$('#drPhoto').files.length||confirm('Replace the attached delivery photo?')))if(!window.maInvoiceScanner.assignFile($('#drPhoto'),reviewed.preview))alert('Please attach the delivery photo manually.');
    if(reviewed.pages>1)alert('The first PDF page is attached to Direct Delivery History. Save the full PDF in Vendor Invoices if needed.');
    const duplicates=reviewed.lines.filter(p=>[...lines.children].some(el=>el.querySelector('.dr-product').value===String(p.id)));
    if(duplicates.length&&!confirm('Some reviewed items are already in this delivery. Replace their quantities with the reviewed amounts?'))return;
    for(const r of reviewed.lines){let el=[...lines.children].find(x=>x.querySelector('.dr-product').value===String(r.id))||[...lines.children].find(x=>!x.querySelector('.dr-product').value&&!x.querySelector('.dr-qty').value)||addLine();if(!el){alert('Maximum 100 product lines reached.');break}const sel=el.querySelector('.dr-product');sel.value=String(r.id);sel.onchange();const qty=el.querySelector('.dr-qty');qty.value=String(r.quantity);qty.oninput();if(r.price!=null){const notes=$('#drNotes');const txt='Invoice price for '+(productList.find(x=>String(x.id)===String(r.id))?.item||r.id)+': $'+r.price.toFixed(2);if(!notes.value.includes(txt)&&notes.value.length+txt.length<2000)notes.value+=(notes.value?'\n':'')+txt}}
    if(reviewed.date||reviewed.total){const notes=$('#drNotes');const txt=[reviewed.date?'Invoice date: '+reviewed.date:'',reviewed.total?'Invoice total: $'+reviewed.total:''].filter(Boolean).join(' · ');if(!notes.value.includes(txt)&&notes.value.length+txt.length<2000)notes.value+=(notes.value?'\n':'')+txt}
    setMessage(formMsg,'Review the delivery quantities, receipt date/time and employee. Nothing has been recorded yet.');
  };
  $('#drOpen').onclick=startForm;
  $('#drCancel').onclick=()=>{if(!busy&&confirm('Discard this unsaved delivery?')){form.hidden=true;form.reset();lines.replaceChildren();setMessage(formMsg,'')}};
  async function compressedPhoto(file){
    if(!file)return null;
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();img.src=url;await img.decode();
      const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
      let data=c.toDataURL('image/jpeg',0.84);if(data.length>1500000)data=c.toDataURL('image/jpeg',0.65);
      if(data.length>1500000)throw Error('Invoice photo is too large. Choose a smaller image.');return data;
    }catch(err){throw Error('Could not prepare invoice photo: '+errorMessage(err))}finally{URL.revokeObjectURL(url)}
  }
  async function requestId(payload){
    const bytes=new TextEncoder().encode(JSON.stringify(payload)),digest=await crypto.subtle.digest('SHA-256',bytes);
    const tag=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join(''),key='maDirectReceipt:'+activeUser+':'+tag;
    let id;try{id=sessionStorage.getItem(key)}catch{}
    if(!id){id=crypto.randomUUID();try{sessionStorage.setItem(key,id)}catch{}}
    return {id,key}
  }
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();if(busy||!canReceive||!form.reportValidity())return;
    const vendor=selectedVendor(),date=$('#drDate').value,time=$('#drTime').value,receiver=$('#drReceiver').value==='__other'?$('#drOther').value.trim():$('#drReceiver').value;
    try{
      if(!vendor||!receiver||!date||!time)throw Error('Enter vendor, full delivery date, time and receiver.');
      const selected=new Set(),pLines=[...lines.children].map(el=>{
        const get=s=>el.querySelector(s),id=get('.dr-product').value,qty=Number(get('.dr-qty').value),u=get('.dr-unit').value.trim(),weight=el.currentCaseWeight(),inputMode=weight?get('.dr-qty-mode').value:'stock';
        if(!id||!Number.isFinite(qty)||qty<=0||qty>1000000||!u)throw Error('Each line needs a product, positive quantity and valid stock unit.');
        if(id==='__new'){
          const name=get('.dr-name').value.trim();if(!name)throw Error('Enter the new product name.');const k='new:'+name.toLowerCase();if(selected.has(k))throw Error('Combine duplicate product lines.');selected.add(k);
          return {item_id:null,name,quantity:qty,unit:u,quantity_unit:inputMode,expected_case_weight:weight,pounds_per_case:weight,inventory_type:get('.dr-type').value,category:get('.dr-category').value.trim(),brand:get('.dr-brand').value.trim(),sku:get('.dr-sku').value.trim(),barcode:get('.dr-barcode').value.trim(),case_barcode:get('.dr-case-barcode').value.trim(),case_pack:get('.dr-case-pack').value.trim(),price:get('.dr-new-price').value||null,receipt_only:false}
        }
        if(selected.has(id))throw Error('Combine duplicate product lines.');selected.add(id);
        return {item_id:Number(id),quantity:qty,unit:u,quantity_unit:inputMode,expected_case_weight:weight,receipt_only:get('.dr-only').checked}
      });
      if(!pLines.length)throw Error('Add at least one product.');
      const signature=receiptPad?.value()||null;
      const count=pLines.filter(x=>!x.receipt_only).length;
      const reference=$('#drRef').value.trim();
      if(count&&reference&&Array.isArray(queues)&&queues.some(q=>String(q.vendor_id)===String(vendor.id)&&Array.isArray(q.receipt_history)&&q.receipt_history.some(h=>String(h.reference||'').trim().toLowerCase()===reference.toLowerCase()))&&!confirm('This invoice/slip number is already recorded on a PO for this vendor. Verify these are separate quantities. Continue only if the stock has not already been counted.'))return;
      if(!confirm('Record delivery for '+vendor.vendor+' on '+dateLabel(date)+' at '+timeLabel(time)+' ET? '+count+' line(s) will increase inventory; '+(pLines.length-count)+' will be receipt only.'))return;
      setBusy(true);setMessage(formMsg,'Recording delivery…');
      const photo=await compressedPhoto($('#drPhoto').files[0]);
      const payload={p_vendor_id:Number(vendor.id),p_delivery_date:date,p_delivery_time:time,p_received_by:receiver,p_reference:$('#drRef').value.trim(),p_notes:$('#drNotes').value.trim(),p_lines:pLines,p_invoice_photo:photo};
      if(signature)payload.p_signature=signature;
      const token=await requestId(payload);
      const result=await db.rpc(signature?'record_signed_direct_delivery':'record_direct_inventory_delivery',{p_request_id:token.id,...payload});
      if(result.error)throw result.error;
      try{sessionStorage.removeItem(token.key)}catch{}
      form.hidden=true;form.reset();lines.replaceChildren();setMessage(msg,'Delivery saved for '+vendor.vendor+' — '+dateLabel(date)+' '+timeLabel(time)+' ET. Inventory updated for the selected lines.');
      $('#drHistory').open=true;
      await Promise.allSettled([loadHistory(true),typeof loadAll==='function'?loadAll():Promise.resolve()]);
    }catch(err){setMessage(formMsg,errorMessage(err),true)}finally{setBusy(false)}
  });
  function historyQuantity(z){if(z.weight_lb!=null)return CW.summary(z.quantity,z.pounds_per_case,z.weight_lb);if(CW.isCase(z.unit)){const current=(typeof itemById==='function'?itemById(z.item_id):null)||productList.find(x=>Number(x.id)===Number(z.item_id));const w=CW.weight(current);return w?CW.summary(z.quantity,w)+' · at current case weight':CW.cases(z.quantity);}return z.quantity+' '+z.unit;}
  const pageSize=25;
  async function loadHistory(reset=true){
    if(!activeUser)return;const generation=++loadGeneration,list=$('#drHistoryList');
    if(reset){offset=0;list.replaceChildren();list.textContent='Loading direct deliveries…'}
    $('#drMore').disabled=true;
    try{
      const r=await db.from('direct_inventory_deliveries').select('id,vendor_name,delivery_date,delivery_time,received_by,reference,notes,lines,has_photo,recorded_at').order('delivered_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize-1);
      if(generation!==loadGeneration)return;if(r.error)throw r.error;
      const rows=r.data||[];if(reset)list.replaceChildren();
      if(!rows.length&&reset){list.textContent='No direct deliveries recorded yet.';$('#drMore').hidden=true;return}
      for(const x of rows){
        const entry=document.createElement('article');entry.className='dr-history-entry';const p=(x.lines||[]).map(z=>'<div>'+esc(z.item_name)+': <b>'+esc(historyQuantity(z))+'</b>'+(z.stock_updated?'':' — receipt only')+'</div>').join('');
        entry.innerHTML='<b>'+esc(x.vendor_name)+'</b> — '+esc(dateLabel(x.delivery_date))+' · '+esc(timeLabel(x.delivery_time))+' ET<div>Received by: '+esc(x.received_by)+'</div>'+(x.reference?'<div>Invoice / slip # '+esc(x.reference)+'</div>':'')+p+(x.notes?'<div style="white-space:pre-wrap">'+esc(x.notes)+'</div>':'')+(x.has_photo?'<button type="button" class="dr-show-photo">View Invoice Photo</button><div class="dr-photo-box"></div>':'');
        const b=entry.querySelector('.dr-show-photo');if(b)b.onclick=async()=>{const box=entry.querySelector('.dr-photo-box');if(box.firstChild){box.replaceChildren();b.textContent='View Invoice Photo';return}b.disabled=true;try{const a=await db.from('direct_inventory_deliveries').select('invoice_photo').eq('id',x.id).single();if(a.error)throw a.error;const src=a.data?.invoice_photo;if(!src||!/^data:image\/jpeg;base64,/.test(src))throw Error('Invoice photo unavailable.');const img=document.createElement('img');img.src=src;img.className='dr-image';img.alt='Invoice or delivery slip';box.appendChild(img);b.textContent='Hide Invoice Photo'}catch(err){setMessage(box,errorMessage(err),true)}finally{b.disabled=false}};
        if(window.maReceiptSignature){const signature=document.createElement('div');signature.dataset.receiptSignature=String(x.id);entry.append(signature)}
        list.appendChild(entry)
      }
      window.maReceiptSignature?.hydrate(list,'direct');
      offset+=rows.length;$('#drMore').hidden=rows.length<pageSize;
    }catch(err){if(generation===loadGeneration){setMessage(list,'Could not load history: '+errorMessage(err),true);$('#drMore').hidden=true}}finally{if(generation===loadGeneration)$('#drMore').disabled=false}
  }
  $('#drHistory').addEventListener('toggle',()=>{if($('#drHistory').open)loadHistory(true)});
  $('#drRefresh').onclick=()=>loadHistory(true);$('#drMore').onclick=()=>loadHistory(false);
  async function shown(){try{await getPermission();if($('#drHistory').open)await loadHistory(true)}catch(err){setMessage(msg,errorMessage(err),true)}}
  const mo=new MutationObserver(()=>{if(section.classList.contains('active')&&!document.querySelector('#app')?.hidden)shown()});
  mo.observe(section,{attributes:true,attributeFilter:['class']});
  db.auth.onAuthStateChange((_event,session)=>setTimeout(()=>{if(!session){activeUser=null;loadGeneration++;canReceive=false;form.hidden=true;form.reset();lines.replaceChildren();$('#drOpen').hidden=true;$('#drHistoryList').replaceChildren();$('#drHistory').open=false;setMessage(msg,'')}else shown()},0));
  shown();
})();

