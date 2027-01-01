/* Main product photo studio; original labels and invoice photos are never changed. */
(()=>{
  'use strict';
  const originals=new WeakMap(),uploaded=new WeakMap(),approved=new WeakSet();
  const script=document.currentScript,workerUrl=new URL('photo-studio-worker.js?build=20261231-photo-studio-v1',script?.src||location.href);
  const limit=5*1024*1024,N=320;
  let worker=null,seq=0,reviewOpen=false,editorPending=false,activeJob=null;
  const c=(w,h)=>{const el=document.createElement('canvas');el.width=w;el.height=h;return el};
  async function decoded(file){const url=URL.createObjectURL(file),img=new Image();try{await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Could not open this photo. Choose a JPG or PNG.'));img.src=url;});return img;}finally{URL.revokeObjectURL(url)}}
  async function normalize(file){
    if(window.maMobileCompat)return window.maMobileCompat.preparePhoto(file);
    if(!file||(!file.type.startsWith('image/')&&!/\.(heic|heif|png|jpe?g|webp)$/i.test(file.name)))throw Error('Choose a product picture.');
    if(['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size<=limit)return file;
    const img=await decoded(file);let scale=Math.min(1,2800/Math.max(img.naturalWidth,img.naturalHeight));
    for(let i=0;i<4;i++){const el=c(Math.max(1,Math.round(img.naturalWidth*scale)),Math.max(1,Math.round(img.naturalHeight*scale)));let ctx=el.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,el.width,el.height);ctx.drawImage(img,0,0,el.width,el.height);const b=await blob(el);if(b?.size<=limit)return new File([b],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'});scale*=.7;}
    throw Error('Choose a photo smaller than 5 MB.');
  }
  function endWorker(){if(worker){worker.terminate();worker=null}}
  function cancelJob(){if(activeJob){activeJob.reject(Error('Background cleanup canceled.'));activeJob=null;endWorker();}}
  function infer(rgba){
    return new Promise((resolve,reject)=>{
      if(activeJob){reject(Error('Please finish the first photo.'));return}
      const id=++seq;let timer;const finish=(err,mask)=>{clearTimeout(timer);if(activeJob?.id===id)activeJob=null;err?reject(err):resolve(mask);};
      try{
        if(!worker)worker=new Worker(workerUrl);
        activeJob={id,reject:e=>finish(e)};
        worker.onmessage=e=>{if(e.data.id!==id)return;const {mask,error}=e.data;finish(error?Error(error):null,mask)};
        worker.onerror=()=>{finish(Error('The background cleanup engine could not start. You can still use the original.'));endWorker()};
        timer=setTimeout(()=>{finish(Error('Background cleanup took too long. Use the original or try again.'));endWorker()},90000);
        worker.postMessage({id,rgba},[rgba.buffer]);
      }catch(e){finish(e);endWorker()}
    })
  }
  const blob=el=>new Promise(ok=>el.toBlob(ok,'image/jpeg',.94));
  async function isolate(img){
    const input=c(N,N),x=input.getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,N,N);x.drawImage(img,0,0,N,N);
    const alpha=await infer(x.getImageData(0,0,N,N).data);
    if(!alpha||alpha.length!==N*N)throw Error('No product mask was returned.');
    let left=N,top=N,right=-1,bottom=-1,count=0;
    // A conservative foreground mask. Keep source pixels; never synthesize label artwork.
    const mask=c(N,N),m=mask.getContext('2d'),data=m.createImageData(N,N);
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){const i=y*N+x,a=alpha[i];data.data[i*4+3]=Math.round(255*Math.max(0,Math.min(1,(a-34)/185)));if(a>110){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++}}
    if(count<N*N*.015||count>N*N*.95||right-left<8||bottom-top<8)throw Error('The product could not be clearly isolated. Use the original or try another photo.');
    m.putImageData(data,0,0);
    const scale=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale));
    const cut=c(w,h),ctx=cut.getContext('2d');ctx.drawImage(img,0,0,w,h);ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0,w,h);ctx.globalCompositeOperation='source-over';
    const pad=7,box={x:Math.max(0,(left-pad)/N*w),y:Math.max(0,(top-pad)/N*h)};box.w=Math.min(w-box.x,(right-left+1+2*pad)/N*w);box.h=Math.min(h-box.y,(bottom-top+1+2*pad)/N*h);
    return {cut,box};
  }
  async function compose(result,color){
    const {cut,box}=result,size=1200,canvas=c(size,size),ctx=canvas.getContext('2d');
    ctx.fillStyle=color;ctx.fillRect(0,0,size,size);
    const s=1008/Math.max(box.w,box.h),w=box.w*s,h=box.h*s;
    ctx.drawImage(cut,box.x,box.y,box.w,box.h,(size-w)/2,(size-h)/2,w,h);
    const b=await blob(canvas);if(!b||b.size>limit)throw Error('Could not save the studio preview.');return b
  }
  async function review(file){
    if(approved.has(file))return file;
    if(reviewOpen)throw Error('Please finish reviewing the first photo.');
    reviewOpen=true;let url,afterUrl,closed=false,original,studio,cut,selectedColor='#ffffff',renderToken=0;
    try{
      original=await normalize(file);
      const img=await decoded(original);
      const d=document.createElement('dialog');d.id='maPhotoStudioDialog';d.style.cssText='width:min(750px,94vw);max-height:92vh;max-height:92dvh;overflow:auto;border:1px solid #bbc7d2;border-radius:14px;padding:16px;color:#203247;background:white;box-sizing:border-box;';
      d.innerHTML='<h3 style="margin:0 0 6px">Product Photo Studio</h3><p class="muted" style="margin:0 0 12px">Compare the real product photo with the cleaned background. Check that all packaging and label details are intact.</p><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px"><div><b>Original</b><img data-original alt="Original product" style="display:block;width:100%;height:clamp(140px,34vh,300px);object-fit:contain;border:1px solid #dce3eb;border-radius:8px;background:#f2f4f6;margin-top:5px"></div><div><b>Studio preview</b><img data-studio alt="Cleaned product" hidden style="display:block;width:100%;height:clamp(140px,34vh,300px);object-fit:contain;border:1px solid #dce3eb;border-radius:8px;background:#fff;margin-top:5px"><div data-placeholder style="height:clamp(140px,34vh,300px);display:grid;place-items:center;background:#f2f4f6;border-radius:8px;margin-top:5px;text-align:center;padding:8px">Preparing…</div></div></div><p data-status role="status" class="muted">Downloading/starting the on-device cleanup engine. First use may take longer.</p><label>Background <select data-color disabled><option value="#ffffff">Studio White</option><option value="#f0f2f4">Soft Gray</option><option value="#faf6ef">Warm Cream</option></select></label><div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" data-cancel>Cancel</button><button type="button" data-keep>Use Original</button><button type="button" class="primary" data-approve disabled>Use Studio Photo</button></div>';
      const q=s=>d.querySelector(s),status=q('[data-status]'),approve=q('[data-approve]'),color=q('[data-color]'),preview=q('[data-studio]');
      url=URL.createObjectURL(original);q('[data-original]').src=url;preview.style.display='none';document.body.append(d);d.showModal();
      return await new Promise(resolve=>{
        const finish=chosen=>{if(closed)return;closed=true;cancelJob();d.close();d.remove();if(chosen)approved.add(chosen);resolve(chosen)};
        q('[data-cancel]').onclick=()=>finish(null);q('[data-keep]').onclick=()=>finish(original);d.addEventListener('cancel',e=>{e.preventDefault();finish(null)});
        approve.onclick=()=>{if(!studio||approve.disabled)return;originals.set(studio,original);finish(studio)};
        async function render(){
          const token=++renderToken;approve.disabled=true;
          try{const b=await compose(cut,selectedColor);if(closed||token!==renderToken)return;studio=new File([b],original.name.replace(/\.[^.]+$/,'')+'-studio.jpg',{type:'image/jpeg'});if(afterUrl)URL.revokeObjectURL(afterUrl);afterUrl=URL.createObjectURL(studio);preview.src=afterUrl;preview.hidden=false;preview.style.display='block';q('[data-placeholder]').hidden=true;q('[data-placeholder]').style.display='none';approve.disabled=false;color.disabled=false;status.textContent='Review the cutout. The original will be retained privately if you save the studio photo.';}catch(e){if(!closed)status.textContent=e.message;}
        }
        color.onchange=()=>{selectedColor=color.value;if(cut)void render()};
        isolate(img).then(r=>{if(closed)return;cut=r;void render()}).catch(e=>{if(closed)return;q('[data-placeholder]').textContent='No studio preview';status.textContent=(e.message||'Cleanup unavailable')+' You may use the original.'});
      });
    }finally{reviewOpen=false;if(url)URL.revokeObjectURL(url);if(afterUrl)URL.revokeObjectURL(afterUrl)}
  }
  async function selectForEditor(file,apply){
    if(!file||editorPending||productPhotoSavePending)return;
    const context=extraPhotoState.get('case_photo_url');editorPending=true;
    try{const result=await review(file);if(result&&context===extraPhotoState.get('case_photo_url')&&document.querySelector('#modal').classList.contains('show')){apply(result);productFormDirty=true;return true}return false}
    catch(e){alert(e.message||'Could not prepare product photo.')}
    finally{editorPending=false;}
  }
  async function saveOriginal(file,department){
    const source=originals.get(file);if(!source)return null;
    const section=String(department||'Kitchen').toLowerCase()==='maintenance'?'maintenance':'kitchen';
    let paths=uploaded.get(source);if(paths?.has(section))return paths.get(section);
    const token=crypto.randomUUID(),ext=source.type==='image/png'?'png':source.type==='image/webp'?'webp':source.type==='image/heic'?'heic':'jpg',path=section+'/'+token+'.'+ext;
    const result=await db.storage.from('product-photo-originals').upload(path,source,{upsert:false,contentType:source.type});if(result.error)throw Error('Original photo could not be stored privately: '+result.error.message);
    if(!paths){paths=new Map();uploaded.set(source,paths)}paths.set(section,path);return path;
  }
  async function viewOriginal(){
    const item=itemById(currentProductId);if(!item?.original_product_photo_path)return;
    try{
      const r=await db.storage.from('product-photo-originals').createSignedUrl(item.original_product_photo_path,120);
      if(r.error||!r.data?.signedUrl)throw Error(r.error?.message||'Original unavailable');
      const d=document.createElement('dialog');d.style.cssText='width:min(700px,94vw);max-height:90dvh;border:1px solid #bbc7d2;border-radius:12px;padding:14px;overflow:auto';d.innerHTML='<div class="queue-title"><h3>Original Product Photo</h3><button type="button">Close</button></div><img alt="Original product photo" style="display:block;width:100%;max-height:70vh;object-fit:contain"><p class="muted">Private original. Your cleaned product photo remains unchanged.</p>';
      d.querySelector('img').src=r.data.signedUrl;d.querySelector('button').onclick=()=>d.close();d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal();
    }catch(e){alert('Could not view original: '+e.message)}
  }
  document.addEventListener('click',e=>{if(e.target.closest('[data-view-original-product]')){e.preventDefault();void viewOriginal()}});
  document.querySelector('#form')?.addEventListener('submit',e=>{if(editorPending||reviewOpen){e.preventDefault();e.stopImmediatePropagation();alert('Finish reviewing the product photo before saving.')}},true);
  window.maPhotoStudio={review,selectForEditor,saveOriginal,isApproved:file=>approved.has(file),isolate,compose,normalize};
})();
