(()=>{
  // Populate from inventory already loaded by the app. Never observe dropdown mutations.
  const byId=id=>document.getElementById(id);
  const norm=v=>String(v??'').trim().toLowerCase();
  const MANUAL='__manual__';
  let productCache=[],serial=0,activeVendorId='',activeVendorName='';
  function addOption(select,value,label){const o=document.createElement('option');o.value=String(value);o.textContent=label;select.appendChild(o);return o;}
  function vendorName(vendorSel){
    const id=Number(vendorSel.value);
    let list=null;
    try{if(typeof vendors!=='undefined'&&Array.isArray(vendors))list=vendors;}catch{}
    if(!list&&Array.isArray(window.vendors))list=window.vendors;
    return list?.find(v=>Number(v.id)===id)?.vendor||vendorSel.selectedOptions?.[0]?.textContent?.trim()||'';
  }
  function inventoryCache(){
    try{if(typeof items!=='undefined'&&Array.isArray(items))return items;}catch{}
    return Array.isArray(window.items)?window.items:null;
  }
  function matchProducts(rows,name){return (rows||[]).filter(p=>p?.is_active!==false&&p?.item&&norm(p.vendor)===norm(name)).sort((a,b)=>String(a.item).localeCompare(String(b.item))||Number(a.id)-Number(b.id));}
  function getSelected(){
    const vendorSel=byId('manualVendor'),select=byId('manualItemSelect');
    if(!vendorSel||String(vendorSel.value)!==activeVendorId||!select||select.value===MANUAL)return null;
    return productCache.find(p=>String(p.id)===select.value)||null;
  }
  function setUnit(unit,value){
    if(!unit)return;
    if(unit.tagName==='SELECT'&&value&&!Array.from(unit.options).some(o=>String(o.value)===String(value)))addOption(unit,value,value);
    unit.value=value||'';
  }
  function syncSelection(reset=false){
    const select=byId('manualItemSelect'),input=byId('manualItem'),unit=byId('manualUnit'),price=byId('manualPrice');
    if(!select||!input)return;
    const p=getSelected(),manual=select.value===MANUAL;
    input.style.display=manual?'':'none';
    input.required=manual;
    if(p){
      input.value=p.item;setUnit(unit,p.unit);
      if(unit){unit.disabled=!!p.unit;unit.title=p.unit?'Unit comes from the selected inventory product.':''}
      if(price)price.value=p.price??'';
    }else{
      if(!manual||reset)input.value='';
      if(unit){unit.disabled=false;unit.title='';if(reset)setUnit(unit,'')}
      if(price&&reset)price.value='';
    }
  }
  function ensure(){
    const vendorSel=byId('manualVendor'),input=byId('manualItem');
    if(!vendorSel||!input)return null;
    let select=byId('manualItemSelect');
    if(!select){
      select=document.createElement('select');select.id='manualItemSelect';select.required=true;select.setAttribute('aria-label','Inventory item');
      input.parentElement.insertBefore(select,input);
      const status=document.createElement('small');status.id='manualProductStatus';status.className='muted';status.setAttribute('role','status');input.parentElement.appendChild(status);
      select.addEventListener('change',()=>syncSelection(true));
    }
    if(!vendorSel.dataset.manualProductLinked){vendorSel.dataset.manualProductLinked='1';vendorSel.addEventListener('change',loadProducts);}
    return select;
  }
  function draw(select,products,statusText,preserve=false,autoManual=true){
    const previous=preserve?select.value:'';
    // Preserve the manually typed name and unit if a background request finishes.
    productCache=products;
    select.replaceChildren();
    addOption(select,'',products.length?'Select '+activeVendorName+' product…':'Select an item or enter manually…');
    for(const p of products)addOption(select,p.id,p.item+(p.brand?' — '+p.brand:'')+(p.sku?' — SKU '+p.sku:''));
    addOption(select,MANUAL,'+ Enter new item manually');
    select.disabled=!activeVendorId;
    const valid=Array.from(select.options).some(o=>o.value===previous)&&previous!=='';
    select.value=valid?previous:(!products.length&&autoManual&&activeVendorId?MANUAL:'');
    const status=byId('manualProductStatus');if(status)status.textContent=statusText||'';
    if(!valid)syncSelection(true);
  }
  async function loadProducts(){
    const select=ensure(),vendorSel=byId('manualVendor'),input=byId('manualItem');
    if(!select||!vendorSel||!input)return;
    const run=++serial;
    activeVendorId=String(vendorSel.value||'');activeVendorName=vendorName(vendorSel);
    input.value='';
    const unit=byId('manualUnit');if(unit){unit.disabled=false;unit.title='';setUnit(unit,'')}
    const price=byId('manualPrice');if(price)price.value='';
    if(!activeVendorId||!activeVendorName){draw(select,[],'Select a vendor first.');return}
    const cache=inventoryCache(),local=matchProducts(cache,activeVendorName);
    if(cache&&local.length){draw(select,local,local.length+' inventory item'+(local.length===1?'':'s')+' available');return}
    // If the app cache is unavailable or has no match, make one bounded request.
    // Manual entry remains enabled even if retrieval fails.
    draw(select,[],'Checking vendor inventory…',false,false);
    let timer;
    try{
      const name=activeVendorName;
      const client=window.db||(typeof db!=='undefined'?db:null);if(!client)throw Error('Inventory connection unavailable');
      const request=client.from('inventory_items').select('id,item,vendor,brand,sku,unit,price,is_active').eq('vendor',name).order('item');
      const r=await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Inventory request timed out')),8000)})]);
      if(r.error)throw r.error;
      if(run!==serial||String(vendorSel.value)!==activeVendorId||!byId('manualOrderModal')?.classList.contains('show'))return;
      const products=matchProducts(r.data,name);
      draw(select,products,products.length?products.length+' inventory item'+(products.length===1?'':'s')+' available':'No existing products for this vendor. Enter a new item manually.',true);
    }catch(e){
      if(run!==serial||!byId('manualOrderModal')?.classList.contains('show'))return;
      console.warn('Manual order products:',e.message||e);
      draw(select,local,'Could not load products. You can still enter a new item manually.',true);
    }finally{clearTimeout(timer)}
  }
  window.maManualOrderProductsOpen=loadProducts;
  window.maManualOrderSelectedProduct=getSelected;
  function boot(){const modal=byId('manualOrderModal');if(!modal)return;if(modal.classList.contains('show'))loadProducts();
    // Invalidate an outstanding request on close only; changes within the form do not reload.
    new MutationObserver(()=>{if(!modal.classList.contains('show'))serial++}).observe(modal,{attributes:true,attributeFilter:['class']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();