(()=>{
  const val=id=>document.querySelector(id)?.value?.trim()||'';

  function ensureVendorExt(){
    const phone=document.querySelector('#vphone');
    const form=document.querySelector('#vendorForm');
    if(!phone||!form||document.querySelector('#vphoneExt'))return;
    const label=document.createElement('label');
    label.innerHTML='Phone Ext.<input id="vphoneExt" placeholder="Ext.">';
    phone.closest('label')?.insertAdjacentElement('afterend',label);
  }

  async function fillVendorExt(){
    ensureVendorExt();
    const input=document.querySelector('#vphoneExt');
    const id=Number(document.querySelector('#vid')?.value||0);
    if(!input)return;
    if(!id){input.value='';return;}
    const r=await db.from('vendors').select('phone_ext').eq('id',id).maybeSingle();
    if(!r.error)input.value=r.data?.phone_ext||'';
  }

  async function saveVendorExt(){
    const ext=val('#vphoneExt')||null;
    let id=Number(document.querySelector('#vid')?.value||0);
    if(!id){
      const name=val('#vname');
      if(name){
        const r=await db.from('vendors').select('id').eq('vendor',name).order('id',{ascending:false}).limit(1).maybeSingle();
        id=Number(r.data?.id||0);
      }
    }
    if(id)await db.from('vendors').update({phone_ext:ext,updated_at:new Date().toISOString()}).eq('id',id);
  }

  // Organization phone extensions are now loaded and saved with the profile itself.

  document.addEventListener('click',e=>{
    if(e.target.closest('#addVendor')||e.target.closest('.vendor-link'))setTimeout(fillVendorExt,100);
  });

  const boot=()=>{
    ensureVendorExt();
    const vm=document.querySelector('#vendorModal');
    if(vm&&!vm.dataset.extObserver){vm.dataset.extObserver='1';new MutationObserver(()=>{if(vm.classList.contains('show'))fillVendorExt()}).observe(vm,{attributes:true,attributeFilter:['class']});}
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,700));else setTimeout(boot,700);
})();