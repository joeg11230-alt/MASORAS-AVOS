/* Product / case barcode scanner. No inventory writes; all edits require the normal save. */
(()=>{
  'use strict';
  if(window.maProductScanner)return;
  const clean=v=>String(v??'').trim().replace(/^\][A-Za-z][0-9]/,'');
  function canonical(v){
    v=clean(v);
    const gs=v.match(/^\(01\)(\d{14})/) || (v.length>16?v.match(/^01(\d{14})/):null);
    if(gs)v=gs[1];
    if(/^\d{12,14}$/.test(v))return v.padStart(14,'0');
    return v.toUpperCase();
  }
  const match=(rows,code,vendor)=>{const key=canonical(code);return key?rows.filter(x=>x.is_active!==false&&(!vendor||String(x.vendor).toLowerCase()===String(vendor).toLowerCase())&&[x.barcode,x.case_barcode].some(b=>b&&canonical(b)===key)):[]};
  const loaded=new Map();
  function script(url,global){
    if(window[global])return Promise.resolve(window[global]);
    if(!loaded.has(url))loaded.set(url,new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.async=true;s.onload=()=>window[global]?resolve(window[global]):reject(Error('Scanner library unavailable'));s.onerror=()=>reject(Error('Could not load scanner library'));document.head.append(s)}).catch(e=>{loaded.delete(url);throw e}));
    return loaded.get(url);
  }
  const zxing=()=>script('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/umd/zxing-browser.min.js','ZXingBrowser');
  function dialog(title,body){
    const d=document.createElement('dialog');d.style.cssText='width:min(650px,94vw);max-height:90vh;overflow:auto;border:1px solid #bbc7d2;border-radius:13px;padding:18px;color:#203247;background:white;box-sizing:border-box;z-index:99999';
    const h=document.createElement('h3');h.textContent=title;h.style.marginTop='0';d.append(h);const content=document.createElement('div');content.innerHTML=body;d.append(content);document.body.append(d);d.showModal();return d;
  }
  const btn=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b};
  function scan(title='Scan barcode',options={}){
    return new Promise(resolve=>{
      const d=dialog(title,'<div style="display:grid;gap:10px"><video playsinline muted autoplay hidden style="width:100%;max-height:300px;background:#17212b;border-radius:8px"></video><div class="row"><button type="button" data-camera>Start camera</button><label>Scan barcode photo<input type="file" data-photo accept="image/*" capture="environment"></label></div><label>Barcode / USB scanner<input data-code autocomplete="off" spellcheck="false" maxlength="256" placeholder="Scan or type code" style="width:100%;box-sizing:border-box"></label><div data-status role="status" class="muted">Use camera, a photo, a USB scanner, or type the code.</div><div class="row"><button type="button" data-use class="primary">Use barcode</button><button type="button" data-cancel>Cancel</button></div></div>');
      const $=s=>d.querySelector(s),video=$('video'),input=$('[data-code]'),status=$('[data-status]');let closed=false,stream=null,controls=null,raf=0,starting=false,detector=null,cameraGeneration=0,source=null;
      function stop(){cameraGeneration++;cancelAnimationFrame(raf);controls?.stop();controls=null;stream?.getTracks().forEach(t=>t.stop());video.srcObject?.getTracks().forEach(t=>t.stop());video.srcObject=null;stream=null;video.hidden=true;}
      function finish(v){if(closed)return;closed=true;stop();d.close();d.remove();resolve(options.diagnostic&&v?{code:v,source}:v)}
      function detected(v,method){source=method;if(closed)return;input.value=clean(v);status.textContent='Barcode detected. Check the number, then select Use barcode.';stop();if(!window.maMobileCompat)input.focus()}
      function use(){if(options.diagnostic&&!source){status.textContent='Use the camera or take a barcode photo to test scanning.';return;}const v=clean(input.value);if(!v){status.textContent='Scan or enter a barcode.';return}if(v.length>256){status.textContent='Barcode is too long.';return}finish(v)}
      $('[data-use]').onclick=use;$('[data-cancel]').onclick=()=>finish(null);d.addEventListener('cancel',e=>{e.preventDefault();finish(null)});input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();use()}};
      async function setupNative(){if(!window.BarcodeDetector)return null;try{return new BarcodeDetector()}catch{return null}}
      $('[data-camera]').onclick=async()=>{if(starting||stream||controls)return;starting=true;const generation=++cameraGeneration;status.textContent='Opening camera…';try{
        // Safari/iPadOS uses the existing ZXing fallback with an explicitly acquired stream.
        if(window.maMobileCompat&&!window.BarcodeDetector){
          const camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
          if(closed||generation!==cameraGeneration){camera.getTracks().forEach(t=>t.stop());return}
          stream=camera;video.hidden=false;video.srcObject=camera;await video.play();
          const z=await zxing();if(closed||generation!==cameraGeneration)return;
          const reader=new z.BrowserMultiFormatReader();
          const c=await reader.decodeFromStream(camera,video,(r,err,ctl)=>{if(closed||generation!==cameraGeneration){ctl?.stop();return}if(r){ctl?.stop();detected(r.getText(),'live-camera')}});
          if(closed||generation!==cameraGeneration||video.hidden)c.stop();else controls=c;
          if(!closed&&!video.hidden)status.textContent='Point the camera at one barcode.';
          return;
        }
        detector=await setupNative();
        if(detector){const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(closed){s.getTracks().forEach(t=>t.stop());return}stream=s;video.hidden=false;video.srcObject=s;await video.play();const tick=async()=>{if(closed||!stream)return;try{const a=await detector.detect(video);if(a.length===1){detected(a[0].rawValue,'live-camera');return}if(a.length>1)status.textContent='More than one barcode — point at just one.'}catch{}if(stream&&!closed)raf=requestAnimationFrame(tick)};tick()}
        else{const z=await zxing();if(closed)return;video.hidden=false;const reader=new z.BrowserMultiFormatReader();let c=await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'}},audio:false},video,(r,err,ctl)=>{if(closed){ctl?.stop();return}if(r){ctl?.stop();detected(r.getText(),'live-camera')}});if(closed||video.hidden)c.stop();else controls=c}
        if(!closed&&!video.hidden)status.textContent='Point the camera at one barcode.';
      }catch(err){if(generation!==cameraGeneration)return;stop();if(!closed)status.textContent='Camera unavailable. Use a barcode photo or type the code. '+(err.message||'')}finally{starting=false}};
      async function readPhoto(e){const f=e.target.files[0];if(!f||closed)return;stop();const generation=cameraGeneration;status.textContent='Reading barcode photo…';
        try{const value=await decodePhoto(f);if(closed||generation!==cameraGeneration)return;detected(value,'photo')}
        catch(err){if(!closed&&generation===cameraGeneration)status.textContent='No readable barcode found. Try a closer photo or type the number.'}
        finally{e.target.value=''}}
      $('[data-photo]').onchange=readPhoto;
      if(options.diagnostic){input.readOnly=true;status.textContent='For a real test, start the live camera or take a barcode photo. Nothing will be saved.';}
      if(window.maMobileCompat){const label=document.createElement('label');label.textContent='Choose barcode photo';const library=document.createElement('input');library.type='file';library.accept='image/*';library.onchange=readPhoto;label.append(library);$('[data-photo]').closest('label').after(label);}
      if(!window.maMobileCompat)input.focus();
    });
  }
  async function decodePhoto(file){
    if(window.maMobileCompat)file=await window.maMobileCompat.preparePhoto(file);
    const url=URL.createObjectURL(file);
    try{
      if(window.BarcodeDetector){
        try{const im=new Image();im.src=url;await im.decode();const codes=await new BarcodeDetector().detect(im);if(codes.length===1&&codes[0].rawValue)return clean(codes[0].rawValue)}catch{}
      }
      const z=await zxing(),value=clean((await new z.BrowserMultiFormatReader().decodeFromImageUrl(url)).getText());
      if(!value)throw Error('No readable barcode found');
      return value;
    }finally{URL.revokeObjectURL(url)}
  }
  function choose(rows,title='Choose matching product'){
    if(!rows.length)return Promise.resolve(null);if(rows.length===1)return Promise.resolve(rows[0]);
    return new Promise(resolve=>{const d=dialog(title,'<p>Several products match. Select the correct one.</p><div data-options style="display:grid;gap:7px"></div>');const finish=v=>{d.close();d.remove();resolve(v)};rows.forEach(x=>d.querySelector('[data-options]').append(btn(x.item+' — '+(x.vendor||'')+(x.unit?' ('+x.unit+')':''),()=>finish(x))));d.append(btn('Cancel',()=>finish(null)));d.addEventListener('cancel',e=>{e.preventDefault();finish(null)})});
  }
  function codeType(){return new Promise(resolve=>{const d=dialog('Which barcode did you scan?','<div class="row" data-options></div>');const finish=v=>{d.close();d.remove();resolve(v)};d.querySelector('[data-options]').append(btn('Individual product UPC',()=>finish('barcode')),btn('Case barcode',()=>finish('case_barcode')),btn('Cancel',()=>finish(null)));d.addEventListener('cancel',e=>{e.preventDefault();finish(null)})})}
  window.maProductScanner={scan,match,choose,canonical,codeType,dialog,script,decodePhoto};
  async function inventoryScan(){
    const code=await scan();if(!code)return;
    const hits=match(items,code);
    if(hits.length){const item=await choose(hits);if(item)openProductProfile(item.id);return}
    if(!confirm('Barcode '+code+' was not found. Create a new inventory item?'))return;
    const field=await codeType();if(!field)return;
    const active=document.querySelector('nav .tab.active[data-tab=maintenanceInventory]')?'maintenance':'kitchen';
    const perm=await db.rpc('can_edit_app_section',{section_name:active});if(perm.error||!perm.data)return alert('You do not have permission to add products.');
    openItem(null);document.querySelector(field==='barcode'?'#barcode':'#caseBarcode').value=code;
  }
  const add=document.querySelector('#add');if(add){const b=btn('Scan Barcode',inventoryScan);b.id='maInventoryScan';add.after(b)}
  for(const [button,input] of [['#scan','#barcode'],['#scanCase','#caseBarcode']]){
    const b=document.querySelector(button);if(!b)continue;b.onclick=async()=>{const code=await scan(input==='#barcode'?'Scan product UPC':'Scan case barcode');if(!code)return;const current=document.querySelector('#id')?.value;const hits=match(items,code).filter(x=>String(x.id)!==String(current));if(hits.length&&!confirm('This barcode is already saved on '+hits.map(x=>x.item+' ('+x.vendor+')').join(', ')+'. Use it on this item anyway?'))return;document.querySelector(input).value=code};
  }
})();
