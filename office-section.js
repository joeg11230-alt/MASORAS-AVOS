(function officeModule(){
  const devicesTable='office_printers', suppliesTable='office_printer_supplies';
  const BOGEN_URL='https://192.168.6.230/dashboard';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const byId=id=>document.getElementById(id);
  const validIP=s=>/^(?:\d{1,3}\.){3}\d{1,3}$/.test(s)&&s.split('.').every(n=>Number(n)<=255&&String(Number(n))===n);
  const deviceFields=[
    ['make','Manufacturer','text',true],['model','Model','text',true],['device_type','Device type',['Printer','B&W','Color','Copier','Multifunction'],true],
    ['location','Building location','text',true],['serial','Serial number','text'],['ip','IPv4 address','text'],['mac_address','MAC address','text'],
    ['protocol','Dashboard protocol',['https','http'],true],['status','Status',['Active','Needs Service','Out of Service','Retired'],true],
    ['vendor','Service vendor / contact','text'],['notes','Notes','textarea']
  ];
  const supplyFields=[
    ['category','Supply type',['Staples','Waste Toner','Other'],true],['name','Supply name','text',true],
    ['part_number','Part / item number','text'],['color','Toner color',['','Black','Cyan','Magenta','Yellow','Other']],
    ['compatible_models','Compatible printer models','text'],['storage_location','Storage location','text'],['vendor','Supplier','text'],
    ['unit','Stock unit (e.g. cartridge, box, pack)','text',true],['on_hand','Quantity on hand','number',true],
    ['reorder_point','Low-stock threshold','number',true],['target_stock','Target quantity','number',true],['notes','Notes','textarea']
  ];
  let printers=[],supplies=[],readings=[],collectors=[],tonerError='',canEdit=false,loaded=false,loading=false,epoch=0,dialogRow=null,currentPage='copiers';
  const low=s=>s.on_hand<=s.reorder_point;
  const needed=s=>low(s)?Math.max(0,s.target_stock-s.on_hand):0;
  const matches=(row,q)=>Object.values(row).some(v=>String(v??'').toLowerCase().includes(q));
  const val=(label,v)=>`<div><dt>${label}</dt><dd>${esc(v||'—')}</dd></div>`;
  function card(p){
    const isColor=p.device_type==='Color';
    const ip=p.ip&&validIP(p.ip);
    return `<article class="office-copier-card ${isColor?'office-copier-color':'office-copier-bw'}">
      <div class="office-copier-card-head"><div><span class="office-device-badge">${esc(p.make)} · ${esc(p.device_type)}</span><h3>${esc(p.location)}</h3><div class="muted">${esc(p.status)}</div></div><i class="bi ${isColor?'bi-palette':'bi-printer'}"></i></div>
      <div class="office-toner-label"><i class="bi bi-check-circle"></i> Toner automatically managed</div>
      <dl class="office-device-details">${val('Model',p.model)}${val('Serial number',p.serial)}${val('IP address',p.ip)}${val('MAC address',p.mac_address)}${val('Service vendor',p.vendor)}</dl>
      ${p.notes?`<p class="office-notes">${esc(p.notes)}</p>`:''}
      ${ip?`<button type="button" class="office-open-device" data-office-action="open" data-id="${esc(p.id)}"><i class="bi bi-box-arrow-up-right"></i> Open Printer Dashboard</button>`:'<div class="office-device-missing">No network address configured</div>'}
      <div class="row office-card-actions"><button type="button" data-office-action="compatible" data-id="${esc(p.id)}">Find Supplies</button>${canEdit?`<button type="button" data-office-action="edit-printer" data-id="${esc(p.id)}">Edit</button>`:''}</div>
      </article>`;
  }
  function supplyCard(s){
    const state=low(s)?'office-low':'office-stock-ok';
    return `<article class="office-supply-card"><div class="office-copier-card-head"><div><span class="office-device-badge">${esc(s.category)}${s.color?' · '+esc(s.color):''}</span><h3>${esc(s.name)}</h3></div><span class="office-supply-status ${state}">${low(s)?'LOW STOCK':'IN STOCK'}</span></div>
      <div class="office-qty"><strong>${s.on_hand}</strong><span>${esc(s.unit)} on hand</span></div>
      <dl class="office-device-details">${val('Part #',s.part_number)}${val('Compatible models',s.compatible_models)}${val('Storage',s.storage_location)}${val('Supplier',s.vendor)}${val('Low-stock threshold',String(s.reorder_point))}${val('Target stock',String(s.target_stock))}${low(s)?val('Suggested reorder',String(needed(s))):''}</dl>
      ${s.notes?`<p class="office-notes">${esc(s.notes)}</p>`:''}
      ${canEdit?`<div class="row office-card-actions"><button type="button" data-office-action="adjust" data-delta="-1" data-id="${esc(s.id)}" ${s.on_hand===0?'disabled':''}>−1 Used</button><button type="button" data-office-action="adjust" data-delta="1" data-id="${esc(s.id)}">+1 Received</button><button type="button" data-office-action="edit-supply" data-id="${esc(s.id)}">Edit</button></div>`:''}
      </article>`;
  }
  function readingStatus(p,r){
    if(!p.ip||!validIP(p.ip))return 'IP not configured';
    if(!r||r.ip!==p.ip)return 'Awaiting first reading';
    if(p.serial&&r.serial&&p.serial.trim().toUpperCase()!==r.serial.trim().toUpperCase())return 'Serial number mismatch';
    if(r.state==='identity_mismatch')return 'Serial number mismatch';
    if(Date.now()-Date.parse(r.checked_at)>45*60*1000)return 'Last reading is stale';
    return ({ok:'Communicating',no_response:'No SNMP response',unsupported:'Online · supply data unavailable'})[r.state]||'Unknown';
  }
  function dateLabel(s){return s?new Date(s).toLocaleString():'Never';}
  function suppliesReading(r){
    if(!r||r.state!=='ok'||!Array.isArray(r.levels))return '';
    return r.levels.map(l=>{
      const pct=typeof l.percent==='number'&&l.percent>=0&&l.percent<=100?l.percent:null;
      const c=/waste/i.test(l.name)?'#64748b':pct!==null&&pct<=15?'#b45309':'#16805c';
      return `<div class="office-meter"><div><span>${esc(l.name)}</span><strong>${pct===null?'Unknown':pct+'%'}</strong></div>${pct===null?'':`<div class="office-meter-track"><i style="width:${pct}%;background:${c}"></i></div>`}</div>`;
    }).join('');
  }
  function renderCollectors(){
    byId('officeCollectorPanel').hidden=!canEdit;
    byId('officeTonerError').textContent=tonerError;
    byId('officeTonerError').hidden=!tonerError;
    if(!canEdit)return;
    const active=collectors.filter(c=>!c.revoked_at);
    byId('officeCollectorList').innerHTML=active.length?active.map(c=>`<div class="office-collector-row"><div><b>${esc(c.label)}</b><div class="muted">Last report: ${esc(dateLabel(c.last_seen))}</div></div><button type="button" data-office-action="revoke-collector" data-id="${esc(c.id)}">Revoke</button></div>`).join(''):'<div class="muted">No office computer connected yet.</div>';
  }
  async function createCollector(b){
    if(!canEdit||b.disabled)return;
    const label=prompt('Name this office computer','Masoras Avos Office PC');
    if(!label?.trim())return;
    const sessionEpoch=epoch;
    b.disabled=true;
    try{
      const code=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))),x=>x.toString(16).padStart(2,'0')).join('');
      const {error}=await db.from('office_toner_collectors').insert({label:label.trim().slice(0,80),token_hash:hash});
      if(error)throw error;
      if(!canEdit||epoch!==sessionEpoch)return;
      byId('officeCollectorCode').value=code;
      byId('officeCollectorCodeBox').hidden=false;
      byId('officeCollectorCode').select();
      await loadData();
    }catch(e){setStatus('Unable to generate connection code: '+e.message,true);}
    finally{b.disabled=false;}
  }
  async function revokeCollector(id,b){
    if(!canEdit||b.disabled||!confirm('Revoke this computer’s connection? It will no longer be able to report toner levels.'))return;
    b.disabled=true;
    try{
      const {error}=await db.from('office_toner_collectors').update({revoked_at:new Date().toISOString()}).eq('id',id);
      if(error)throw error;
      byId('officeCollectorCode').value='';byId('officeCollectorCodeBox').hidden=true;
      await loadData();
    }catch(e){setStatus(e.message,true);b.disabled=false;}
  }
  function tonerCard(p){
    const ip=p.ip&&validIP(p.ip);
    const r=readings.find(x=>x.printer_id===p.id&&x.ip===p.ip), status=readingStatus(p,r);
    const usable=r&&status!=='Serial number mismatch';
    return `<article class="office-supply-card office-toner-card"><div class="office-copier-card-head"><div><span class="office-device-badge">${esc(p.make)} · ${esc(p.device_type)}</span><h3>${esc(p.location)}</h3><div class="muted">${esc(p.model)}</div></div><i class="bi bi-droplet-half"></i></div>
      <div class="office-toner-label"><i class="bi bi-check-circle"></i> Automatically managed by printer</div>
      <div class="office-toner-level"><span>SNMP status</span><strong style="color:${status==='Communicating'?'#16805c':'#64748b'}">${esc(status)}</strong></div>
      ${usable?suppliesReading(r):''}
      ${usable&&r.checked_at?`<div class="muted" style="font-size:12px;margin:9px 0">Last checked: ${esc(dateLabel(r.checked_at))}</div>`:''}
      ${ip?`<button type="button" class="office-open-device" data-office-action="open" data-id="${esc(p.id)}"><i class="bi bi-box-arrow-up-right"></i> View Printer Toner Status</button>`:'<div class="office-device-missing">Add the printer IP address to open its dashboard.</div>'}</article>`;
  }
  function render(){
    if(!byId('officePrinterGrid')||!loaded)return;
    const pq=byId('officePrinterSearch').value.trim().toLowerCase(),sq=byId('officeSupplySearch').value.trim().toLowerCase();
    const filter=byId('officeSupplyType').value, lowOnly=byId('officeLowOnly').checked;
    const manual=supplies.filter(x=>x.category!=='Toner'),legacyToner=supplies.filter(x=>x.category==='Toner');
    const p=printers.filter(x=>matches(x,pq)),s=manual.filter(x=>matches(x,sq)&&(!filter||x.category===filter)&&(!lowOnly||low(x)));
    byId('officePrinterCount').textContent=`${printers.length} machines`;
    byId('officeSupplyCount').textContent=`${manual.filter(low).length} low stock · ${manual.length} supplies`;
    byId('officePrinterGrid').innerHTML=p.length?p.map(card).join(''):'<div class="office-empty">No matching printers or copiers.</div>';
    byId('officeSupplyGrid').innerHTML=s.length?s.map(supplyCard).join(''):'<div class="office-empty">'+(manual.length?'No matching supplies.':'No manually managed supplies entered. Add staple packs or other items you manage.')+'</div>';
    byId('officeTonerGrid').innerHTML=printers.length?printers.map(tonerCard).join(''):'<div class="office-empty">Add a printer to view its toner dashboard.</div>';
    byId('officeLegacyToner').innerHTML=legacyToner.length?`<div class="office-network-note"><div><b>Previously entered toner records (reference only)</b><br>${legacyToner.map(x=>esc(x.name)+(x.part_number?' · '+esc(x.part_number):'')+' · '+esc(x.on_hand)+' '+esc(x.unit)+' previously recorded').join('<br>')}</div></div>`:'';
    byId('officeAddPrinter').hidden=!canEdit;byId('officeAddSupply').hidden=!canEdit;renderCollectors();
  }
  function setStatus(message,error=false){
    const el=byId('officeLoadStatus');if(el){el.textContent=message;el.classList.toggle('office-error',error);el.hidden=!message;}
  }
  function clear(){
    epoch++;printers=[];supplies=[];readings=[];collectors=[];tonerError='';canEdit=false;loaded=false;loading=false;
    ['officePrinterGrid','officeSupplyGrid','officePrinterCount','officeSupplyCount','officeTonerGrid','officeLegacyToner'].forEach(k=>{if(byId(k))byId(k).textContent='';});
    ['officeAddPrinter','officeAddSupply'].forEach(k=>{if(byId(k))byId(k).hidden=true;});
    if(byId('officeCollectorPanel')){byId('officeCollectorPanel').hidden=true;byId('officeCollectorCodeBox').hidden=true;byId('officeCollectorCode').value='';byId('officeCollectorList').textContent='';byId('officeTonerError').hidden=true;}
    if(byId('officeDeviceDialog')?.open)byId('officeDeviceDialog').close();
  }
  async function loadData(){
    if(loading)return;
    loading=true;const token=++epoch;setStatus('Loading office inventory…');
    try{
      const {data:{session}}=await db.auth.getSession();
      if(token!==epoch)return;
      if(!session){clear();setStatus('Sign in to view office inventory.');return;}
      const [permission,editing]=await Promise.all([db.rpc('has_app_section',{section_name:'office'}),db.rpc('can_edit_app_section',{section_name:'office'})]);
      if(token!==epoch)return;
      if(permission.error||editing.error)throw new Error(permission.error?.message||editing.error?.message);
      if(!permission.data){clear();setStatus('Office access has not been assigned.',true);return;}
      const [p,s,r,c]=await Promise.all([db.from(devicesTable).select('*').order('location').order('model'),db.from(suppliesTable).select('*').order('category').order('name'),db.from('office_toner_readings').select('*'),editing.data?db.from('office_toner_collectors').select('id,label,created_at,last_seen,revoked_at').order('created_at',{ascending:false}):Promise.resolve({data:[]})]);
      if(token!==epoch)return;
      if(p.error||s.error)throw new Error(p.error?.message||s.error?.message);
      printers=p.data||[];supplies=s.data||[];readings=r.data||[];collectors=c.data||[];tonerError=r.error||c.error?'Unable to load collector information. Try Refresh.':'';canEdit=!!editing.data;if(!canEdit){byId('officeCollectorCode').value='';byId('officeCollectorCodeBox').hidden=true;}loaded=true;render();
      setStatus(canEdit?'':'View-only access.');
    }catch(e){if(token===epoch){clear();setStatus('Unable to load inventory: '+e.message+' — use Refresh to retry.',true);}}
    finally{if(token===epoch)loading=false;}
  }
  function showPage(page){
    currentPage=page;
    const section=byId('officeHub');
    section.querySelectorAll('.office-page').forEach(x=>x.classList.toggle('active',x.id===`office${page[0].toUpperCase()+page.slice(1)}`));
    section.querySelectorAll('#officeSubTabs [data-office-page]').forEach(x=>x.classList.toggle('active',x.dataset.officePage===page));
  }
  function formField(f){
    const [key,label,type,required]=f;const attr=`name="${key}" ${required?'required':''}`;
    return `<label class="${type==='textarea'?'office-full':''}">${esc(label)}${Array.isArray(type)?`<select ${attr}>${type.map(o=>`<option value="${esc(o)}">${esc(o||'Not specified')}</option>`).join('')}</select>`:type==='textarea'?`<textarea ${attr} rows="3"></textarea>`:`<input ${attr} type="${type}" ${type==='number'?'min="0" max="1000000" step="1"':'maxlength="300"'}>`}</label>`;
  }
  function openEditor(kind,row){
    if(!canEdit||!loaded||(kind==='supply'&&row?.category==='Toner'))return;
    dialogRow={kind,row};const dialog=byId('officeDeviceDialog'),form=byId('officeDeviceForm'),fields=kind==='printer'?deviceFields:supplyFields;
    byId('officeDialogTitle').textContent=`${row?'Edit':'Add'} ${kind==='printer'?'printer / copier':'supply'}`;
    byId('officeFormFields').innerHTML=fields.map(formField).join('');
    const defaults=kind==='printer'?{device_type:'Printer',protocol:'https',status:'Active'}:{category:'Staples',unit:'Each',on_hand:0,reorder_point:1,target_stock:2};
    fields.forEach(([key])=>{form.elements[key].value=row?.[key]??defaults[key]??'';});
    byId('officeDeleteRecord').hidden=!row;
    byId('officeFormMsg').textContent='';
    byId('officeSaveRecord').disabled=false;byId('officeDeleteRecord').disabled=false;
    if(!dialog.open)dialog.showModal();
  }
  async function saveRecord(e){
    e.preventDefault();
    if(!canEdit||!dialogRow)return;
    const {kind,row}=dialogRow,table=kind==='printer'?devicesTable:suppliesTable;
    const fields=kind==='printer'?deviceFields:supplyFields,form=byId('officeDeviceForm'),msg=byId('officeFormMsg'),save=byId('officeSaveRecord'),del=byId('officeDeleteRecord');
    if(save.disabled)return;
    const payload={updated_at:new Date().toISOString()};
    for(const [key,label,type,required] of fields){
      const v=form.elements[key].value.trim();
      if(required&&!v){msg.textContent=`Enter ${label}.`;return;}
      payload[key]=type==='number'?Number(v):v||null;
    }
    if(kind==='printer'&&payload.ip&&!validIP(payload.ip)){msg.textContent='Enter a valid IPv4 address (e.g. 192.168.1.20).';return;}
    if(kind==='supply'&&payload.target_stock<payload.reorder_point){msg.textContent='Target quantity must be at least the low-stock threshold.';return;}
    save.disabled=del.disabled=true;msg.textContent='Saving…';
    try{
      const result=row?await db.from(table).update(payload).eq('id',row.id).eq('updated_at',row.updated_at).select('id').maybeSingle():await db.from(table).insert(payload).select('id').single();
      if(result.error)throw new Error(result.error.message);
      if(!result.data)throw new Error('This record changed or is no longer editable. Close and refresh before editing again.');
      byId('officeDeviceDialog').close();dialogRow=null;await loadData();
    }catch(err){msg.textContent=err.message;}
    finally{save.disabled=del.disabled=false;}
  }
  async function deleteRecord(){
    if(!canEdit||!dialogRow?.row)return;
    const {kind,row}=dialogRow,table=kind==='printer'?devicesTable:suppliesTable;
    const msg=byId('officeFormMsg'),save=byId('officeSaveRecord'),del=byId('officeDeleteRecord');
    if(save.disabled||!confirm(`Delete this ${kind==='printer'?'printer / copier':'supply'} record?`))return;
    save.disabled=del.disabled=true;msg.textContent='Deleting…';
    try{
      const r=await db.from(table).delete().eq('id',row.id).eq('updated_at',row.updated_at).select('id').maybeSingle();
      if(r.error||!r.data)throw new Error(r.error?.message||'Record changed or access denied. Refresh and try again.');
      byId('officeDeviceDialog').close();dialogRow=null;await loadData();
    }catch(err){msg.textContent=err.message;}
    finally{save.disabled=del.disabled=false;}
  }
  async function adjust(button,s){
    if(!canEdit||!s||s.category==='Toner'||loading||button.disabled)return;
    const amount=Number(button.dataset.delta),next=s.on_hand+amount;
    if(![-1,1].includes(amount)||next<0)return;
    button.disabled=true;
    try{
      const r=await db.from(suppliesTable).update({on_hand:next,updated_at:new Date().toISOString()}).eq('id',s.id).eq('updated_at',s.updated_at).select('id').maybeSingle();
      if(r.error||!r.data)throw new Error(r.error?.message||'Stock changed. Please retry with the refreshed quantity.');
      await loadData();
    }catch(e){await loadData();setStatus(e.message,true);}
    finally{button.disabled=false;}
  }
  function ensureOffice(){
    const nav=document.querySelector('nav'),main=document.querySelector('main.wrap');if(!nav||!main)return;
    let btn=byId('officeMainTab');
    if(!btn){btn=document.createElement('button');btn.type='button';btn.id='officeMainTab';btn.className='tab';btn.dataset.tab='officeHub';btn.textContent='Office';}
    const profile=nav.querySelector('.tab[data-tab="profile"]'),kitchen=byId('kitchenMainTab');
    if(profile&&profile.nextElementSibling!==btn)profile.after(btn);else if(!profile&&kitchen&&kitchen.previousElementSibling!==btn)kitchen.before(btn);else if(!btn.parentElement)nav.prepend(btn);
    if(byId('officeHub'))return;
    const section=document.createElement('section');section.id='officeHub';section.className='section';main.prepend(section);
    section.innerHTML=`<div class="card office-card">
      <div class="section-head" style="margin-top:0;border-top:0;padding-top:0"><div><h2 style="margin:0">Office</h2><div class="muted">Office equipment, printer supplies and building communication systems</div></div></div>
      <div id="officeSubTabs" class="office-subtabs">
        <button type="button" data-office-page="copiers" class="active"><i class="bi bi-printer"></i> Printers &amp; Copiers</button>
        <button type="button" data-office-page="toner"><i class="bi bi-droplet-half"></i> Toner Status</button>
        <button type="button" data-office-page="supplies"><i class="bi bi-box-seam"></i> Staples &amp; Supplies</button>
        <button type="button" data-office-page="bogen"><i class="bi bi-broadcast-pin"></i> Bogen</button>
      </div>
      <div class="office-toolbar"><span id="officeLoadStatus" role="status" hidden></span><button type="button" data-office-action="refresh"><i class="bi bi-arrow-clockwise"></i> Refresh</button></div>
      <div id="officeCopiers" class="office-page active">
        <div class="office-page-head"><div><h3>Printer &amp; Copier Inventory</h3><div class="muted">Locations, serial numbers and network addresses</div></div><span id="officePrinterCount" class="office-count"></span><button id="officeAddPrinter" class="primary" type="button" data-office-action="add-printer" hidden>+ Add Printer / Copier</button></div>
        <label class="office-search">Search printers<input id="officePrinterSearch" placeholder="Model, location, serial or IP address"></label>
        <div id="officePrinterGrid" class="office-copier-grid"></div>
        <div class="office-network-note"><i class="bi bi-wifi"></i> Printer dashboards are available while connected to the Masoras Avos building network.</div>
      </div>
      <div id="officeSupplies" class="office-page">
        <div class="office-page-head"><div><h3>Staples &amp; Supplies Inventory</h3><div class="muted">Manually manage items you order and keep on hand. Toner is managed by the printers.</div></div><span id="officeSupplyCount" class="office-count"></span><button id="officeAddSupply" class="primary" type="button" data-office-action="add-supply" hidden>+ Add Supply</button></div>
        <div class="office-filters"><label>Search supplies<input id="officeSupplySearch" placeholder="Part number, compatible model or supplier"></label><label>Supply type<select id="officeSupplyType"><option value="">All supplies</option><option>Staples</option><option>Waste Toner</option><option>Other</option></select></label><label class="office-check"><input id="officeLowOnly" type="checkbox"> Low stock only</label></div>
        <div id="officeSupplyGrid" class="office-copier-grid"></div>
      </div>
      <div id="officeToner" class="office-page">
        <div class="office-page-head"><div><h3>Printer Toner Status</h3><div class="muted">Read-only monitoring. Toner orders remain automatically managed by the printers.</div></div></div>
        <div id="officeTonerError" class="office-error" hidden></div>
        <div id="officeTonerGrid" class="office-copier-grid"></div>
        <div id="officeLegacyToner"></div>
        <div class="office-network-note"><i class="bi bi-info-circle"></i> Latest reported readings are available from home or work. Waste toner is the device-reported level, not necessarily the amount remaining. The collector checks every 15 minutes while running. Use Refresh for the latest report.</div>
        <div id="officeCollectorPanel" class="office-collector-panel" hidden>
          <h3>Connect office computer</h3>
          <p class="muted">Set up monitoring on a Windows computer at Masoras Avos. Generate a private connection code, open the setup script and copy the entire text into Windows PowerShell.</p>
          <div class="row office-card-actions"><button type="button" class="primary" data-office-action="create-collector">Generate connection code</button></div>
          <div style="display:grid;gap:10px;margin:12px 0">
            <div style="padding:12px;border:1px solid #bbf7d0;border-radius:10px;background:#f0fdf4"><b>Automatic background monitoring</b><div class="muted" style="margin:4px 0 8px">Recommended. Checks every 15 minutes while the Windows user is signed in, even when the computer is locked. Starts again at sign-in. Use a new connection code for this task.</div><a href="office-toner-background-setup.txt" target="_blank" rel="noopener noreferrer">Open automatic background setup</a></div>
            <div style="padding:12px;border:1px solid #cbd5e1;border-radius:10px"><b>Temporary monitor</b><div class="muted" style="margin:4px 0 8px">Keep the PowerShell window open while monitoring.</div><a href="office-toner-collector.txt" target="_blank" rel="noopener noreferrer">Open PowerShell setup script</a></div>
          </div>
          <div id="officeCollectorCodeBox" hidden><label>Connection code (copy and keep private)<input id="officeCollectorCode" readonly type="text" autocomplete="off" spellcheck="false"></label><button type="button" data-office-action="copy-collector">Copy code</button><button type="button" data-office-action="hide-collector">Hide code</button></div>
          <div id="officeCollectorList"></div>
        </div>
      </div>
      <div id="officeBogen" class="office-page"><div class="office-bogen-panel"><div class="office-bogen-icon"><i class="bi bi-broadcast-pin"></i></div><div class="office-bogen-content"><h3>Bogen System Dashboard</h3><p>Open the building Bogen dashboard for system access and status.</p><div class="office-address"><span>IP Address</span><strong>192.168.6.230</strong></div><button type="button" class="office-open-bogen" data-office-action="bogen"><i class="bi bi-box-arrow-up-right"></i> Open Bogen Dashboard</button><div class="office-network-note"><i class="bi bi-shield-lock"></i> This internal address is available while connected to the Masoras Avos building network.</div></div></div></div>
      </div>`;
    let dialog=byId('officeDeviceDialog');
    if(!dialog){dialog=document.createElement('dialog');dialog.id='officeDeviceDialog';dialog.innerHTML=`<div class="office-dialog-head"><h3 id="officeDialogTitle"></h3><button type="button" id="officeCloseDialog" aria-label="Close">Close</button></div><form id="officeDeviceForm"><div id="officeFormFields" class="office-form-grid"></div><p id="officeFormMsg" role="status" class="office-error"></p><div class="row"><button type="button" class="danger" id="officeDeleteRecord">Delete</button><button type="submit" class="primary" id="officeSaveRecord">Save</button></div></form>`;section.append(dialog);}
    byId('officeCloseDialog').onclick=()=>dialog.close();dialog.onclose=()=>{dialogRow=null;};byId('officeDeviceForm').onsubmit=saveRecord;byId('officeDeleteRecord').onclick=deleteRecord;
    section.querySelectorAll('[data-office-page]').forEach(x=>x.onclick=()=>{showPage(x.dataset.officePage);if((!loaded&&currentPage!=='bogen')||currentPage==='toner')loadData();});
    byId('officePrinterSearch').oninput=render;byId('officeSupplySearch').oninput=render;byId('officeSupplyType').onchange=render;byId('officeLowOnly').onchange=render;
    section.addEventListener('click',e=>{
      const b=e.target.closest('[data-office-action]');if(!b)return;
      const a=b.dataset.officeAction,p=printers.find(x=>x.id===b.dataset.id),s=supplies.find(x=>x.id===b.dataset.id);
      if(a==='refresh')loadData();
      else if(a==='create-collector')createCollector(b);
      else if(a==='revoke-collector')revokeCollector(b.dataset.id,b);
      else if(a==='hide-collector'){byId('officeCollectorCode').value='';byId('officeCollectorCodeBox').hidden=true;}
      else if(a==='copy-collector'){const input=byId('officeCollectorCode');input.select();navigator.clipboard?.writeText(input.value).catch(()=>{setStatus('Code selected. Press Ctrl+C to copy.');});}
      else if(a==='add-printer')openEditor('printer',null);
      else if(a==='add-supply')openEditor('supply',null);
      else if(a==='edit-printer'&&p)openEditor('printer',p);
      else if(a==='edit-supply'&&s)openEditor('supply',s);
      else if(a==='adjust')adjust(b,s);
      else if(a==='open'&&p&&validIP(p.ip))window.open(`${p.protocol==='http'?'http':'https'}://${p.ip}`,'_blank','noopener,noreferrer');
      else if(a==='bogen')window.open(BOGEN_URL,'_blank','noopener,noreferrer');
      else if(a==='compatible'&&p){byId('officeSupplySearch').value=p.model;byId('officeSupplyType').value='';byId('officeLowOnly').checked=false;showPage('supplies');render();}
    });
    btn.onclick=()=>{document.querySelectorAll('.section').forEach(s=>s.classList.remove('active'));section.classList.add('active');nav.querySelectorAll('.tab').forEach(b=>b.classList.remove('active'));btn.classList.add('active');showPage(currentPage);loadData();};
    if(!byId('officeStyles')){const st=document.createElement('style');st.id='officeStyles';st.textContent="\n        .office-card{border-top:5px solid #b45309}\n        .office-subtabs{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-bottom:12px;border-bottom:1px solid #d9dee7}\n        .office-subtabs button{font-weight:800;color:#fff;border-width:2px;box-shadow:none}\n        .office-subtabs button[data-office-page=\"copiers\"]{background:#2563eb;border-color:#2563eb}\n        .office-subtabs button[data-office-page=\"bogen\"]{background:#0f766e;border-color:#0f766e}\n        .office-subtabs button.active{box-shadow:0 0 0 3px rgba(23,32,51,.20)}\n        .office-page{display:none;padding-top:18px}\n        .office-page.active{display:block}\n        .office-page-head{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}\n        .office-page-head h3,.office-bogen-content h3{margin:0 0 4px}\n        .office-count{padding:6px 10px;border-radius:999px;background:#dbeafe;color:#1d4ed8;font-size:12px;font-weight:800}\n        .office-copier-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:12px}\n        .office-copier-card{border:2px solid #cbd5e1;border-radius:13px;padding:15px;background:#fff;box-shadow:0 4px 12px rgba(23,32,51,.08)}\n        .office-copier-bw{border-top:5px solid #2563eb;background:linear-gradient(145deg,#eff6ff,#fff 55%)}\n        .office-copier-color{border-top:5px solid #7c3aed;background:linear-gradient(145deg,#f5f3ff,#fff 55%)}\n        .office-copier-card-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}\n        .office-copier-card-head h3{margin:7px 0 0;font-size:17px}\n        .office-copier-card-head>i{font-size:28px;color:#2563eb}\n        .office-copier-color .office-copier-card-head>i{color:#7c3aed}\n        .office-device-badge{display:inline-block;padding:4px 8px;border-radius:999px;background:#dbeafe;color:#1d4ed8;font-size:11px;font-weight:900}\n        .office-copier-color .office-device-badge{background:#ede9fe;color:#6d28d9}\n        .office-device-details{margin:14px 0;display:grid;gap:8px}\n        .office-device-details div{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #e8edf3;padding-bottom:7px}\n        .office-device-details dt{color:#687386;font-size:12px;font-weight:700}\n        .office-device-details dd{margin:0;text-align:right;font-size:13px;font-weight:800;overflow-wrap:anywhere}\n        .office-open-device,.office-open-bogen{background:#1f4e78;color:#fff;border-color:#1f4e78;font-weight:800;width:100%}\n        .office-device-missing{padding:9px 10px;border-radius:9px;background:#f1f5f9;color:#52697f;font-size:12px;font-weight:800;text-align:center}\n        .office-network-note{display:flex;gap:8px;align-items:flex-start;margin-top:14px;padding:10px 12px;border-radius:10px;background:#f1f5f9;color:#475569;font-size:12px;font-weight:700}\n        .office-bogen-panel{display:grid;grid-template-columns:92px 1fr;gap:18px;padding:20px;border:2px solid #0f766e;border-radius:14px;background:linear-gradient(135deg,#ecfdf5,#fff);max-width:760px}\n        .office-bogen-icon{width:82px;height:82px;border-radius:18px;background:#0f766e;color:#fff;display:flex;align-items:center;justify-content:center;font-size:38px}\n        .office-bogen-content p{margin:5px 0 14px;color:#687386}\n        .office-address{display:flex;justify-content:space-between;gap:14px;padding:12px;border:1px solid #a7f3d0;border-radius:10px;background:#fff;margin-bottom:12px}\n        .office-address span{color:#687386;font-size:13px;font-weight:700}.office-address strong{overflow-wrap:anywhere}\n        @media(max-width:700px){.office-copier-grid{grid-template-columns:1fr}.office-bogen-panel{grid-template-columns:1fr}.office-bogen-icon{width:64px;height:64px}.office-address{flex-direction:column;gap:4px}}\n      \n.office-subtabs button[data-office-page=\"supplies\"]{background:#854d0e;border-color:#854d0e}\n.office-toolbar{display:flex;justify-content:flex-end;align-items:center;gap:12px;margin-top:12px;flex-wrap:wrap}.office-toolbar span{margin-right:auto;font-size:13px;color:#52697f}\n.office-toolbar .office-error,.office-error{color:#991b1b;font-weight:700}\n.office-search{display:block;margin:0 0 14px;max-width:460px}.office-filters{display:grid;grid-template-columns:minmax(180px,2fr) minmax(140px,1fr) auto;gap:12px;align-items:end;margin-bottom:14px}\n.office-check{display:flex;align-items:center;gap:8px;padding:10px 0;font-weight:700}.office-check input{width:auto}\n.office-card-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.office-notes{white-space:pre-wrap;font-size:13px;overflow-wrap:anywhere;color:#475569}\n.office-supply-card{border:1px solid #cbd5e1;border-top:4px solid #b45309;border-radius:13px;padding:15px;background:#fff;min-width:0}\n.office-supply-status{font-weight:800;font-size:10px;padding:5px 7px;border-radius:999px;white-space:nowrap}.office-low{background:#fee2e2;color:#991b1b}.office-stock-ok{background:#dcfce7;color:#166534}\n.office-qty{display:flex;align-items:baseline;gap:7px;margin:12px 0 4px;color:#334155}.office-qty strong{font-size:30px;color:#1f4e78}.office-empty{grid-column:1/-1;padding:20px;border:1px dashed #cbd5e1;border-radius:12px;color:#64748b;background:#fafcff}\n#officeDeviceDialog{border:1px solid #cbd5e1;border-radius:15px;padding:20px;width:min(680px,92vw);max-height:88vh;overflow:auto;color:#172033;background:white}\n#officeDeviceDialog::backdrop{background:rgba(15,23,42,.55)}.office-dialog-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}.office-dialog-head h3{margin:0}\n.office-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.office-form-grid label{display:flex;flex-direction:column;gap:6px}.office-full{grid-column:1/-1}\n#officeHub [hidden],#officeDeviceDialog [hidden]{display:none!important}.office-copier-card h3,.office-supply-card h3{overflow-wrap:anywhere}\n@media(max-width:700px){.office-form-grid,.office-filters{grid-template-columns:1fr}.office-full{grid-column:auto}}\n";st.textContent+=`
.office-subtabs button[data-office-page="toner"]{background:#4338ca;border-color:#4338ca}
.office-toner-card{border-top-color:#4338ca}.office-toner-card .office-copier-card-head>i{color:#4338ca}
.office-toner-label{display:flex;align-items:center;gap:6px;background:#dcfce7;color:#166534;font-size:12px;font-weight:800;border-radius:8px;padding:8px 10px;margin:10px 0}
.office-toner-level{display:flex;gap:8px;justify-content:space-between;padding:12px 0;font-size:13px;color:#64748b;flex-wrap:wrap}
.office-toner-level strong{color:#475569}
.office-meter{margin-bottom:10px}.office-meter>div:first-child{display:flex;justify-content:space-between;gap:10px;font-size:13px;margin-bottom:5px}.office-meter-track{height:8px;border-radius:20px;background:#e2e8f0;overflow:hidden}.office-meter-track i{display:block;height:100%;border-radius:20px}
.office-collector-panel{margin-top:16px;padding:16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff}.office-collector-panel h3{margin:0}.office-collector-panel p{font-size:13px}.office-collector-row{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid #e2e8f0;margin-top:12px;padding-top:10px}#officeCollectorCodeBox{padding:12px;margin-top:10px;background:#f1f5f9;border-radius:8px}#officeCollectorCodeBox input{font-family:monospace;margin:5px 0;width:100%}
`;document.head.append(st);}
    db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){clear();setStatus('Sign in to view office inventory.');}else if(event==='SIGNED_IN'){setTimeout(()=>{if(byId('officeHub')?.classList.contains('active'))loadData();},0);}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ensureOffice);else ensureOffice();
  setTimeout(ensureOffice,400);setTimeout(ensureOffice,1200);
})();
