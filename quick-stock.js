/* Quick Stock Update: dated, atomic updates in the product's existing stock unit. */
(()=>{
  'use strict';
  if(window.maQuickStockInstalled)return;
  window.maQuickStockInstalled=true;
  const draft=new Map(),busy=new Set(),opened=new Set();
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const fmt=n=>Number.isFinite(Number(n))?String(Number(Number(n).toFixed(8))):'—';
  const unit=x=>String(x.unit||'').trim()||'stock unit';
  const hist=x=>Array.isArray(x.quick_stock_history)?x.quick_stock_history:[];
  const mayEdit=()=>!document.body.classList.contains('view-only-mode')&&['OWNER','EDITOR'].includes(document.getElementById('permissionRoleBadge')?.textContent?.trim());
  const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const config=x=>[['stock',unit(x)],...(x.pack_tracking&&x.pieces_per_unit?[['pieces','Pieces']]:[]),...(x.pack_tracking&&x.bags_per_unit?[['bags','Bags']]:[])];
  function preview(x,mode,kind,raw){
    if(String(raw).trim()==='')throw Error('Enter a quantity');
    const n=Number(raw),before=Number(x.qty_on_hand??0);
    if(!Number.isFinite(n)||n<0||n>1000000||(mode==='used'&&n===0))throw Error('Enter a valid quantity');
    if(!Number.isFinite(before)||before<0)throw Error('Correct the existing stock count first');
    let amount=n;
    if(kind!=='stock'){
      const div=kind==='pieces'?Number(x.pieces_per_unit):kind==='bags'?Number(x.bags_per_unit):0;
      if(!x.pack_tracking||!div||!Number.isInteger(n))throw Error('Enter a whole number in a configured pack unit');
      amount=n/div;
    }
    const base=x.pack_tracking?Number(x.pieces_per_unit||x.bags_per_unit||0):0;
    if(base){
      if(Math.abs(before*base-Math.round(before*base))>1e-6)throw Error('Correct the existing pack count in the item editor first');
      if(Math.abs(amount*base-Math.round(amount*base))>1e-6)throw Error('Use a whole piece or bag count');
      amount=Math.round(amount*base)/base;
    }
    let after=mode==='used'?before-amount:amount;
    if(base)after=Math.round(after*base)/base;
    if(after<0)throw Error('Not enough stock remaining');
    return {after,used:Math.max(before-after,0)};
  }
  const daily=(x,date)=>hist(x).filter(e=>e.date===date&&e.stock_unit===unit(x)).reduce((a,e)=>a+Number(e.used_delta||0),0);
  const style=document.createElement('style');
  style.textContent='.ma-quick-stock{border-top:1px solid #d9dee7;margin-top:10px;padding-top:9px;text-align:left;cursor:default;font-size:13px}.ma-quick-stock>summary{cursor:pointer;color:var(--b,#1f4e78);font-weight:700;display:list-item}.ma-quick-stock .qs-fields{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px}.ma-quick-stock label{display:block;font-size:12px;font-weight:600}.ma-quick-stock input,.ma-quick-stock select{width:100%;padding:6px;font-size:13px}.ma-quick-stock .qs-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0}.ma-quick-stock .qs-buttons button{padding:5px 8px;min-width:30px;font-size:12px}.ma-quick-stock .qs-preview{padding:7px;border-radius:6px;background:#edf5fb;margin:6px 0;line-height:1.4}.ma-quick-stock .qs-msg{font-size:12px;margin:5px 0;overflow-wrap:anywhere}.ma-quick-stock .qs-entry{border-top:1px solid #e2e8ee;padding:6px 0;overflow-wrap:anywhere}.ma-quick-stock .qs-entry button{padding:3px 7px;font-size:12px;margin-top:4px}.ma-quick-stock .qs-save{width:100%;padding:7px}.ma-quick-stock .qs-history{margin-top:8px}.ma-quick-stock .qs-history summary{cursor:pointer;font-weight:600}.ma-quick-stock .qs-readonly{margin:7px 0;color:#687386}.ma-quick-stock [hidden]{display:none!important}';
  document.head.append(style);
  function panel(x,profile=false){
    const id=String(x.id),key=id+(profile?'-profile':'-card');
    const d=draft.get(id)||{date:today(),mode:'used',unit:'stock',amount:'',msg:''};draft.set(id,d);
    if(!config(x).some(([v])=>v===d.unit))d.unit='stock';
    const root=document.createElement('details');root.className='ma-quick-stock';root.dataset.stockItem=id;root.open=profile||opened.has(key);
    root.innerHTML='<summary>Quick Stock Update</summary><div class="qs-fields"><label>Date<input class="qs-date" type="date" max="'+today()+'" value="'+html(d.date)+'"></label><label>Update type<select class="qs-mode"><option value="used">Amount used</option><option value="remaining">Remaining stock</option></select></label><label>Quantity<input class="qs-amount" inputmode="decimal" type="number" min="0" max="1000000" step="any" placeholder="0" value="'+html(d.amount)+'"></label><label>Unit<select class="qs-unit">'+config(x).map(([v,l])=>'<option value="'+v+'">'+html(l)+'</option>').join('')+'</select></label></div><div class="qs-buttons">'+[[.25,'¼'],[.5,'½'],[.75,'¾'],[1,'1'],[2,'2'],[3,'3'],[10,'10'],[20,'20']].map(([val,label])=>'<button type="button" data-qs-value="'+val+'">'+label+'</button>').join('')+'</div><div class="qs-preview" aria-live="polite"></div><button type="button" class="success qs-save">Save &amp; Update Stock</button><div class="qs-msg" role="status"></div><details class="qs-history"><summary>Daily history <span class="qs-total"></span></summary><div class="qs-list"></div></details>';
    const q=s=>root.querySelector(s),date=q('.qs-date'),mode=q('.qs-mode'),amount=q('.qs-amount'),kind=q('.qs-unit'),save=q('.qs-save'),msg=q('.qs-msg');
    mode.value=d.mode;kind.value=d.unit;msg.textContent=d.msg||'';
    root.addEventListener('click',e=>e.stopPropagation());
    root.addEventListener('keydown',e=>e.stopPropagation());
    root.addEventListener('toggle',()=>{if(root.open)opened.add(key);else opened.delete(key)});
    const current=()=>itemById(Number(id))||x;
    function saveDraft(){const v={date:date.value,mode:mode.value,unit:kind.value,amount:amount.value};if(JSON.stringify(v)!==JSON.stringify({date:d.date,mode:d.mode,unit:d.unit,amount:d.amount})){Object.assign(d,v);d.request=null;d.msg='';msg.textContent='';}}
    function renderHistory(){
      const item=current(),entries=hist(item),selected=entries.filter(e=>e.date===date.value),reversed=new Set(entries.filter(e=>e.mode==='undo').map(e=>String(e.reverse_id)));
      q('.qs-total').textContent='· '+fmt(daily(item,date.value))+' '+unit(item)+' used';
      const list=q('.qs-list');list.replaceChildren();
      if(!selected.length){list.textContent='No quick-stock entries for this date.';return}
      for(const e of selected.slice().reverse()){
        const row=document.createElement('div');row.className='qs-entry';
        const name=e.mode==='undo'?'Undo / correction':e.mode==='remaining'?(Number(e.stock_delta)>0?'Count correction (+ stock)':'Remaining count'):'Used';
        row.textContent=name+' · '+fmt(e.before)+' → '+fmt(e.after)+' '+(e.stock_unit||unit(item))+' · '+fmt(e.used_delta)+' used'+(e.mode!=='undo'&&reversed.has(String(e.id))?' (undone)':'');
        if(mayEdit()&&e.mode!=='undo'&&!reversed.has(String(e.id))){const b=document.createElement('button');b.type='button';b.textContent='Undo';b.disabled=busy.has(id);b.onclick=()=>{if(confirm('Undo this stock movement? Its original dated usage will be reversed exactly once.'))submit('undo',e.id)};row.append(document.createElement('br'),b)}
        list.append(row);
      }
    }
    function refresh(){
      const item=current(),editable=mayEdit()&&item.is_active!==false&&!busy.has(id),out=q('.qs-preview');
      root.querySelectorAll('.qs-fields input,.qs-fields select,.qs-buttons button').forEach(el=>el.disabled=!editable);
      for(const b of root.querySelectorAll('[data-qs-value]'))if(Number(b.dataset.qsValue)<1)b.hidden=kind.value!=='stock';
      try{const p=preview(item,mode.value,kind.value,amount.value);if(!date.value||date.value>today())throw Error('Select today or an earlier date');out.textContent='On hand: '+fmt(item.qty_on_hand??0)+' '+unit(item)+' → Remaining: '+fmt(p.after)+' '+unit(item)+' · Used: '+fmt(p.used);save.disabled=!editable}
      catch(e){out.textContent='On hand: '+fmt(item.qty_on_hand??0)+' '+unit(item)+' · '+(amount.value?e.message:'Enter quantity to preview remaining stock.');save.disabled=true}
      if(!mayEdit())save.disabled=true;
      renderHistory();
    }
    async function submit(operation,reverseId=null){
      if(busy.has(id)||!mayEdit())return;
      const item=current();saveDraft();
      try{if(operation!=='undo'){preview(item,d.mode,d.unit,d.amount);if(!d.date||d.date>today())throw Error('Select today or an earlier date');if(d.date!==today()&&!confirm('This will change current stock and record usage on '+d.date+'. Continue?'))return}}catch(e){msg.textContent=e.message;return;}
      const fingerprint=JSON.stringify([operation,reverseId,d.date,d.mode,d.unit,d.amount]);
      if(!d.request||d.request.fingerprint!==fingerprint)d.request={fingerprint,id:crypto.randomUUID(),expected:Number(item.qty_on_hand??0),stockUnit:unit(item)};
      const request=d.request;busy.add(id);d.msg='Saving stock…';msg.textContent=d.msg;refresh();
      try{
        const r=await db.rpc('quick_inventory_stock_update',{p_item_id:Number(id),p_request_id:request.id,p_date:d.date||today(),p_mode:operation==='undo'?'undo':d.mode,p_unit:d.unit,p_amount:operation==='undo'?0:Number(d.amount),p_expected_qty:request.expected,p_expected_stock_unit:request.stockUnit,p_reverse_id:reverseId});
        if(r.error)throw Error(r.error.message);
        d.request=null;d.amount='';d.msg='Saved. Current stock: '+fmt(r.data?.qty_on_hand)+' '+unit(item)+'.';amount.value='';msg.textContent=d.msg;
        await loadAll();
        if(profile&&Number(currentProductId)===Number(id)&&document.getElementById('productModal')?.classList.contains('show'))openProductProfile(Number(id));
      }catch(e){d.msg=e.message||'Unable to save. Retry the same entry to avoid duplicate deductions.';msg.textContent=d.msg;if(/stock changed since/i.test(d.msg)){d.request=null;await loadAll()}}
      finally{busy.delete(id);document.querySelectorAll('.ma-quick-stock[data-stock-item="'+id+'"]').forEach(el=>el._qsRefresh?.());}
    }
    root._qsRefresh=refresh;
    for(const el of [date,mode,amount,kind])el.addEventListener('input',()=>{saveDraft();refresh()});
    root.querySelectorAll('[data-qs-value]').forEach(b=>b.onclick=()=>{amount.value=b.dataset.qsValue;saveDraft();refresh()});
    save.onclick=()=>submit('save');refresh();return root;
  }
  function mount(){
    document.querySelectorAll('#grid .product-card').forEach(card=>{const x=itemById(Number(card.dataset.id));if(x&&!card.querySelector('.ma-quick-stock'))card.append(panel(x));});
    const modal=document.getElementById('productModal'),body=document.getElementById('profileBody');
    if(modal?.classList.contains('show')&&body&&!body.querySelector('.ma-quick-stock')){const x=itemById(Number(currentProductId));if(x)body.append(panel(x,true));}
  }
  const grid=document.getElementById('grid'),profile=document.getElementById('profileBody');
  if(grid)new MutationObserver(mount).observe(grid,{childList:true});
  if(profile)new MutationObserver(mount).observe(profile,{childList:true});
  const modal=document.getElementById('productModal');if(modal)new MutationObserver(mount).observe(modal,{attributes:true,attributeFilter:['class']});
  let role='';const refreshRole=()=>{const next=document.getElementById('permissionRoleBadge')?.textContent?.trim()||'';if(next!==role){role=next;document.querySelectorAll('.ma-quick-stock').forEach(x=>x._qsRefresh?.())}};
  const who=document.getElementById('who')?.parentElement;if(who)new MutationObserver(refreshRole).observe(who,{childList:true,subtree:true,characterData:true});
  new MutationObserver(()=>document.querySelectorAll('.ma-quick-stock').forEach(x=>x._qsRefresh?.())).observe(document.body,{attributes:true,attributeFilter:['class']});
  mount();refreshRole();
})();
