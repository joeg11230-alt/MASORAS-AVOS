/* Tests the actual camera/scanner path without saving to inventory or invoices. */
(()=>{
  const results={};
  const rootId='maDeviceCheckCard';
  const add=()=>{
    const root=document.querySelector('#systemAdministration');if(!root||root.querySelector('#'+rootId))return;
    const wrap=document.createElement('div');wrap.id=rootId;wrap.style.cssText='max-width:980px;margin:16px auto 0';
    wrap.innerHTML='<div class="card"><div class="queue-title"><div><h3 style="margin:0">Camera &amp; Scanner Check</h3><div class="muted">Test this device without changing any records.</div></div><button type="button" id="maDeviceCheckOpen">Run Device Check</button></div></div>';
    root.append(wrap);wrap.querySelector('button').onclick=open;
  };
  function open(){
    if(!document.querySelector('#systemAdministration.active')||document.querySelector('#app')?.hidden||document.querySelector('#maDeviceCheckDialog'))return;
    const d=document.createElement('dialog');d.id='maDeviceCheckDialog';d.style.cssText='width:min(600px,94vw);max-height:90vh;max-height:90dvh;overflow:auto;border:1px solid #bbc7d2;border-radius:14px;padding:16px;color:#203247;background:white';
    d.innerHTML='<div class="queue-title"><h3 style="margin:0">Device Camera &amp; Barcode Check</h3><button type="button" data-close>Close</button></div><p class="muted">Run on each iPhone, iPad or desktop to confirm the real hardware works. No inventory or invoice data will be written.</p><div class="subcard" style="display:grid;gap:8px;margin:10px 0"><b>1. Product photo</b><button type="button" data-take>Take test photo</button><input data-file type="file" accept="image/*" capture="environment" hidden><img data-preview alt="Test camera photo" hidden style="max-width:100%;max-height:160px;object-fit:contain"><div data-photo-status role="status" class="muted">Not tested</div></div><div class="subcard" style="display:grid;gap:8px;margin:10px 0"><b>2. Product barcode</b><button type="button" data-product>Test product barcode</button><div data-product-status role="status" class="muted">Not tested</div></div><div class="subcard" style="display:grid;gap:8px;margin:10px 0"><b>3. Invoice barcode</b><button type="button" data-invoice>Test invoice barcode</button><div data-invoice-status role="status" class="muted">Not tested</div></div><button type="button" data-copy>Copy test results</button><p data-copy-status role="status" class="muted"></p>';
    const q=s=>d.querySelector(s);let imageUrl,closed=false;
    function finish(){closed=true;if(imageUrl)URL.revokeObjectURL(imageUrl);d.remove()}
    q('[data-close]').onclick=()=>d.close();d.addEventListener('close',finish,{once:true});document.body.append(d);d.showModal();
    const show=(key,msg)=>{results[key]=msg;const status=q('[data-'+key+'-status]');if(status)status.textContent=msg;};
    Object.entries(results).forEach(([k,v])=>show(k,v));
    q('[data-take]').onclick=()=>q('[data-file]').click();
    q('[data-file]').onchange=async e=>{
      const file=e.target.files?.[0];if(!file)return;show('photo','Checking photo…');
      try{const prepared=await maPhotoStudio.normalize(file),url=URL.createObjectURL(prepared),preview=q('[data-preview]');if(closed){URL.revokeObjectURL(url);return}if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=url;preview.src=url;await preview.decode();if(closed)return;preview.hidden=false;show('photo','PASS — Photo opened ('+preview.naturalWidth+' × '+preview.naturalHeight+' px).');}catch(err){if(!closed)show('photo','Photo could not be opened: '+err.message)}finally{e.target.value=''}
    };
    async function test(key,label){
      if(!window.maProductScanner){show(key,'Scanner is unavailable; refresh the app.');return}
      try{const value=await maProductScanner.scan(label,{diagnostic:true});if(closed)return;if(value?.source==='live-camera')show(key,'PASS — Live camera read: '+value.code);else if(value?.source==='photo')show(key,'PASS — Barcode photo read: '+value.code+' (live camera not yet verified).');else show(key,'Not completed — try again.');}catch(err){if(!closed)show(key,'Scanner could not complete: '+err.message)}
    }
    q('[data-product]').onclick=()=>test('product','Test product UPC');q('[data-invoice]').onclick=()=>test('invoice','Test invoice barcode');
    q('[data-copy]').onclick=async()=>{const report=['MA Central device check',new Date().toLocaleString(),...['photo','product','invoice'].map(k=>k+': '+(results[k]||'Not tested'))].join('\n');try{await navigator.clipboard.writeText(report);q('[data-copy-status]').textContent='Copied. Paste the results into our chat.'}catch{q('[data-copy-status]').textContent=report;}};
  }
  document.addEventListener('ma:system-admin-ready',add);
  document.addEventListener('ma:system-admin-removed',()=>{for(const key of Object.keys(results))delete results[key];});
  add();
})();
