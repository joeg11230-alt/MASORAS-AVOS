/* Responsive Apple/touch layout. No database, permission or desktop changes. */
(()=>{
  'use strict';
  const apple=/iPad|iPhone|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const touch=/Android|Mobile|Tablet/i.test(navigator.userAgent)&&navigator.maxTouchPoints>0&&matchMedia('(pointer: coarse)').matches;
  if(!apple&&!touch)return;
  const root=document.documentElement;
  root.classList.add('ma-mobile');
  document.querySelector('meta[name=viewport]')?.setAttribute('content','width=device-width,initial-scale=1,viewport-fit=cover');
  const css=document.createElement('link');css.rel='stylesheet';css.href='mobile-compat.css?build=20261231-mobile-v2';document.head.append(css);
  const nav=document.querySelector('#app > nav');
  if(nav){
    nav.id=nav.id||'maMobileNav';const menu=document.createElement('div');menu.id='maMobileMenu';
    const toggle=document.createElement('button');toggle.id='maMobileMenuToggle';toggle.type='button';toggle.setAttribute('aria-controls',nav.id);toggle.innerHTML='<span aria-hidden="true">☰</span><span id="maMobileCurrent">Menu</span><span aria-hidden="true">▾</span>';menu.append(toggle);nav.before(menu);
    const current=()=>{const active=nav.querySelector('.tab.active');const title=active?.textContent.trim();const t='Menu'+(title?' · '+title:'');const label=toggle.querySelector('#maMobileCurrent');if(label.textContent!==t)label.textContent=t;};
    const setOpen=open=>{nav.classList.toggle('ma-mobile-menu-open',open);toggle.setAttribute('aria-expanded',String(open));};
    setOpen(false);current();toggle.onclick=()=>setOpen(toggle.getAttribute('aria-expanded')!=='true');
    nav.addEventListener('click',e=>{if(e.target.closest('.tab')){setOpen(false);requestAnimationFrame(current)}});
    new MutationObserver(current).observe(nav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class']});
  }

  // Preserve normal images exactly; only normalize incompatible/oversized new uploads.
  const accepted=new Set(['image/jpeg','image/png','image/webp']);
  const limit=5*1024*1024;
  const needsConversion=file=>!accepted.has(file.type)||file.size>limit;
  async function preparePhoto(file){
    if(!file)throw Error('No image selected.');
    if(!needsConversion(file))return file;
    if(!file.type.startsWith('image/')&&!/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name))throw Error('Choose a product image.');
    const url=URL.createObjectURL(file);let image;
    try{
      image=new Image();image.src=url;
      try{await image.decode()}catch{throw Error('This image format cannot be opened on this device. Take a new photo or choose a JPEG/PNG (iPhone/iPad Camera Formats: Most Compatible).')}
      if(!image.naturalWidth||!image.naturalHeight)throw Error('The photo could not be opened.');
      const canvas=document.createElement('canvas');let scale=Math.min(1,3000/Math.max(image.naturalWidth,image.naturalHeight));
      for(let i=0;i<4;i++){
        canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('Photo conversion is not available.');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',i<2?.9:.8));
        if(blob&&blob.size<=limit)return new File([blob],(file.name||'photo').replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg',lastModified:file.lastModified});
        scale*=.75;
      }
      throw Error('Photo is too large. Choose a smaller photo.');
    }finally{URL.revokeObjectURL(url);if(image)image.removeAttribute('src')}
  }
  window.maMobileCompat={preparePhoto};

  const productFields='#pic,.extra-photo-slot input[type=file],#productPhotoReplace';
  const pending=new Map();
  function pickers(input){
    if(!input||input.classList.contains('ma-mobile-photo-native'))return;
    input.classList.add('ma-mobile-photo-native');input.removeAttribute('capture');input.tabIndex=-1;
    const group=document.createElement('div');group.className='ma-mobile-photo-pickers';
    const status=document.createElement('div');status.className='ma-mobile-photo-status';status.setAttribute('role','status');
    const hint=input.parentElement;
    if(input.id==='pic'){for(const node of hint.childNodes)if(node.nodeType===3&&node.textContent.trim())node.textContent='Take a new product photo or choose one from your device.';}
    else if(input.closest('.extra-photo-drop'))input.closest('.extra-photo-drop').querySelector('.muted').textContent='Take or choose a photo';
    for(const [label,camera] of [['Take photo',true],['Choose photo',false]]){
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.onclick=e=>{e.stopPropagation();if(input.disabled||pending.has(input))return;if(camera)input.setAttribute('capture','environment');else input.removeAttribute('capture');input.click()};group.append(button);
    }
    input.after(group,status);input._maPhotoStatus=status;
  }
  // Existing form and all four additional photo slots use their original input handlers.
  document.querySelectorAll('#pic,.extra-photo-slot input[type=file]').forEach(pickers);
  const photoModal=document.querySelector('#modal');if(photoModal){new MutationObserver(()=>{if(photoModal.classList.contains('show'))photoModal.querySelectorAll('.ma-mobile-photo-status').forEach(s=>s.textContent='');}).observe(photoModal,{attributes:true,attributeFilter:['class']});}

  const viewerInput=document.querySelector('#productPhotoReplace');
  if(viewerInput){
    viewerInput.removeAttribute('capture'); // Existing Edit Photo opens the photo library/camera chooser.
    const edit=document.querySelector('#productPhotoEdit');
    if(edit){
      const camera=document.createElement('button');camera.type='button';camera.id='maMobileReplaceCamera';camera.textContent='Take replacement photo';camera.className='ma-mobile-camera-replace';
      camera.onclick=()=>{if(typeof photoViewerCanEdit==='function'&&photoViewerCanEdit()&&!productPhotoActionBusy&&!viewerInput.disabled&&!pending.has(viewerInput)){viewerInput.setAttribute('capture','environment');viewerInput.click()}};
      edit.before(camera);edit.addEventListener('click',()=>viewerInput.removeAttribute('capture'),true);
      const sync=()=>{camera.hidden=edit.hidden||edit.style.display==='none';camera.disabled=edit.disabled};
      new MutationObserver(sync).observe(edit,{attributes:true,attributeFilter:['hidden','style','disabled']});sync();
    }
  }
  document.addEventListener('change',async e=>{
    const input=e.target;if(!input.matches?.(productFields)||!input.files?.length)return;
    const file=input.files[0];const status=input._maPhotoStatus;
    if(!needsConversion(file)){if(status)status.textContent=file.name;return;}
    // Normalization is local; call the very same existing selection/permission workflows.
    e.stopImmediatePropagation();e.stopPropagation();
    const viewer=input===viewerInput;
    const photoContext=viewer?productPhotoContext:null;
    const editorSession=!viewer?extraPhotoState.get('case_photo_url'):null;
    const token=Symbol();pending.set(input,token);
    if(status)status.textContent='Preparing photo…';
    try{
      const result=await preparePhoto(file);
      if(pending.get(input)!==token)return;
      if(viewer){if(photoContext&&photoContext===productPhotoContext&&!document.querySelector('#productPhotoViewer').hidden&&photoViewerCanEdit())await changeViewedProductPhoto(result);}
      else if(document.querySelector('#modal').classList.contains('show')&&editorSession===extraPhotoState.get('case_photo_url')){
        if(input.id==='pic'){const used=await selectProductPhoto(result);if(window.maPhotoStudio&&used===false){if(status)status.textContent='Photo not changed';return;}}else selectExtraProductPhoto(input.closest('[data-extra-photo]').dataset.extraPhoto,result);
        productFormDirty=true;if(status)status.textContent='Ready to save · '+result.name;
      }
    }catch(err){if(status)status.textContent=err.message;else alert(err.message)}
    finally{if(pending.get(input)===token){pending.delete(input);input.value=''}}
  },true);
  document.querySelector('#form')?.addEventListener('submit',e=>{if([...pending.keys()].some(input=>input!==viewerInput)){e.preventDefault();e.stopImmediatePropagation();alert('Please wait for the photo to finish preparing.');}},true);
  // Re-fetch on returning from background; keep drafts open and do not write data.
  let refreshTimer;
  function refreshOnReturn(){
    clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{
      if(document.hidden||!navigator.onLine||document.querySelector('#app')?.hidden)return;
      if(document.querySelector('.modal.show,dialog[open],#productPhotoViewer:not([hidden]),.section.active .ma-quick-stock[open]')||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return;
      const section=document.querySelector('main .section.active')?.id;
      if(!['profile','inventory','maintenanceInventory'].includes(section))return; // leave inline order/receiving/other forms alone
      if(typeof loadAll==='function')Promise.resolve(loadAll()).catch(console.warn);
    },600);
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshOnReturn()});
  window.addEventListener('online',refreshOnReturn);
  window.addEventListener('pageshow',e=>{if(e.persisted)refreshOnReturn()});
})();
