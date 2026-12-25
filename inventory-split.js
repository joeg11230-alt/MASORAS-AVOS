(()=>{
  let currentType='Kitchen';
  const escS=s=>String(s??'').replace(/[&<>\"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[m]));

  const nav=document.querySelector('nav');
  const kitchenBtn=nav?.querySelector('.tab[data-tab="inventory"]');
  if(!nav||!kitchenBtn)return;
  kitchenBtn.textContent='Kitchen Inventory';

  const maintenanceBtn=document.createElement('button');
  maintenanceBtn.className='tab';
  maintenanceBtn.type='button';
  maintenanceBtn.dataset.tab='maintenanceInventory';
  maintenanceBtn.textContent='Maintenance Inventory';
  kitchenBtn.after(maintenanceBtn);

  function filterGrid(){
    const grid=document.querySelector('#grid');
    if(!grid)return;
    grid.querySelectorAll('.product-card').forEach(card=>{
      const id=Number(card.dataset.id);
      const item=items.find(x=>Number(x.id)===id);
      const type=item?.inventory_type||'Kitchen';
      card.style.display=type===currentType?'':'none';
    });
    const add=document.querySelector('#add');
    if(add)add.textContent=currentType==='Kitchen'?'+ Add Kitchen Product':'+ Add Maintenance Product';
  }

  function selectType(type){
    currentType=type;
    switchTab('inventory');
    document.querySelectorAll('nav .tab').forEach(b=>b.classList.remove('active'));
    (type==='Kitchen'?kitchenBtn:maintenanceBtn).classList.add('active');
    filterGrid();
  }

  kitchenBtn.addEventListener('click',()=>{currentType='Kitchen';setTimeout(filterGrid,0)});
  maintenanceBtn.onclick=()=>selectType('Maintenance');

  const grid=document.querySelector('#grid');
  if(grid)new MutationObserver(filterGrid).observe(grid,{childList:true,subtree:false});

  const form=document.querySelector('#form');
  if(form&&!document.querySelector('#inventoryType')){
    const label=document.createElement('label');
    label.innerHTML='Inventory Type<select id="inventoryType"><option value="Kitchen">Kitchen Inventory</option><option value="Maintenance">Maintenance Inventory</option></select>';
    const vendorLabel=document.querySelector('#vendor')?.closest('label');
    if(vendorLabel)vendorLabel.before(label); else form.prepend(label);
  }
  if(form&&!document.querySelector('#lowStockLevel')){
    const low=document.createElement('label');
    low.innerHTML='Low Stock Alert Qty<input id="lowStockLevel" type="number" min="0" step="1" placeholder="e.g. 10">';
    const reorder=document.createElement('label');
    reorder.innerHTML='Replenish At Qty<input id="reorderPoint" type="number" min="0" step="1" placeholder="e.g. 5">';
    const target=document.querySelector('#target')?.closest('label');
    const note=document.createElement('div');note.id='packThresholdActiveNote';note.className='muted';note.hidden=true;note.textContent='Using the piece/bag replenish threshold from Partial-case tracking. Case-level alert settings are not used.';
    if(target){target.after(reorder);target.after(low);target.after(note)}else{form.append(low,reorder,note)}
    if(typeof packFormConfig==='function'&&typeof packSyncLegacyThresholdFields==='function')packSyncLegacyThresholdFields(packFormConfig());
  }

  const modal=document.querySelector('#modal');
  if(modal)new MutationObserver(()=>{
    if(!modal.classList.contains('show'))return;
    const id=Number(document.querySelector('#id')?.value||0);
    const item=id?items.find(x=>Number(x.id)===id):null;
    const sel=document.querySelector('#inventoryType');
    if(sel)sel.value=item?.inventory_type||currentType;
    const low=document.querySelector('#lowStockLevel'),reorder=document.querySelector('#reorderPoint');
    if(low)low.value=item?.low_stock_level??'';
    if(reorder)reorder.value=item?.reorder_point??'';
    if(typeof packUpdateForm==='function')packUpdateForm();
  }).observe(modal,{attributes:true,attributeFilter:['class']});

  if(form){
    form.onsubmit=async e=>{
      e.preventDefault();
      const id=$('#id').value;
      const p={
        inventory_type:$('#inventoryType').value||'Kitchen',
        is_active:document.querySelector('#itemActive')?.checked!==false,
        vendor:$('#vendor').value.trim(),item:$('#item').value.trim(),brand:$('#brand').value.trim()||null,sku:$('#sku').value.trim()||null,
        category:$('#category').value.trim()||null,gluten_free:document.getElementById('confirmedGfEdit')?.checked===true?true:null,storage_location:$('#storage').value.trim()||null,unit:$('#unit').value.trim()||null,
        case_pack:$('#casepack').value.trim()||null,pounds_per_case:$('#pounds').value||null,price:$('#price').value||null,product_weight:$('#productWeight').value||null,weight_unit:$('#weightUnit').value||null,price_unit:$('#priceUnit').value||null,
        qty_on_hand:$('#qty').value||0,target_stock:$('#target').value||0,
        low_stock_level:document.querySelector('#lowStockLevel')?.value||null,
        reorder_point:document.querySelector('#reorderPoint')?.value||null,
        last_ordered_date:$('#date').value||null,
        product_description:$('#description').value.trim()||null,notes:$('#notes').value.trim()||null,barcode:$('#barcode').value.trim()||null,
        updated_at:new Date().toISOString()
      };
      if(!await saveProductRecord(id,p))return;
      closeItem();
      currentType=p.inventory_type;
      await loadAll();
      selectType(currentType);
    };
  }

  const oldOpenProductProfile=window.openProductProfile;
  if(typeof oldOpenProductProfile==='function'){
    window.openProductProfile=function(id){
      oldOpenProductProfile(id);
      const item=items.find(x=>Number(x.id)===Number(id));
      const body=document.querySelector('#profileBody > div:last-child');
      if(item&&body&&!body.querySelector('.inventory-type-line')){
        const line=document.createElement('div');
        line.className='profile-field inventory-type-line';
        line.innerHTML='<b>Inventory:</b> '+escS((item.inventory_type||'Kitchen')+' Inventory');
        body.querySelector('.profile-grid')?.prepend(line);
      }
    };
  }

  setTimeout(filterGrid,100);
})();