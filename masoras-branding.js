(()=>{
  const defaults={app_name:'MA Central',tagline:'One Platform. Complete Control.',icon_data:null};
  let brand={...defaults},applying=false,owner=false,loaded=false,loading=false,ownerCheck=0;
  const build='20270101-script-icon-v1';
  const base=new URL('./',location.href);
  const crest512=new URL('ma-central-icon-512.png',base).href;
  const icon512=new URL('ma-central-script-512.png',base).href;
  const icon192=new URL('ma-central-script-192.png',base).href;
  const icon180=new URL('ma-central-script-touch.png',base).href;
  const validIcon=x=>typeof x==='string'&&x.length<=800000&&/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(x);
  // The approved sign-in design keeps the original school crest above the wordmark.
  const loginIcon=()=>brand.icon_data||crest512;
  const visualName=()=>brand.app_name;
  // The default visual wordmark expands the initials; the installed app name stays MA Central.
  function renderWordmark(el){
    const name=visualName();
    if(el.dataset.maWordmark===name&&el.childNodes.length)return;
    el.dataset.maWordmark=name;
    el.classList.toggle('ma-expanded-wordmark',name===defaults.app_name);
    if(name!==defaults.app_name){el.textContent=name;el.removeAttribute('aria-label');return;}
    el.setAttribute('aria-label','MA Central — Masoras Avos Central');
    const part=(initial,tail)=>{
      const word=document.createElement('span');word.className='ma-word-part';
      const cap=document.createElement('span');cap.className='ma-word-initial';cap.textContent=initial;
      const rest=document.createElement('span');rest.className='ma-word-tail';rest.textContent=tail;
      word.append(cap,rest);return word;
    };
    const central=document.createElement('span');central.className='ma-word-central';central.textContent='Central';
    el.replaceChildren(part('M','asoras'),document.createTextNode(' '),part('A','vos'),document.createTextNode(' '),central);
  }
  const manifests=new WeakMap();
  function updateMeta(doc){
    doc.title=visualName();
    const apple=doc.querySelector('meta[name="apple-mobile-web-app-title"]');
    if(apple)apple.content=visualName();
    const description=doc.querySelector('meta[name="description"]');if(description)description.content=brand.tagline;
    const iconLink=doc.querySelector('link[rel="icon"]');
    const touch=doc.querySelector('link[rel="apple-touch-icon"]');
    if(iconLink)iconLink.href=brand.icon_data||icon192;
    if(touch)touch.href=brand.icon_data||icon180;
    const manifest=doc.querySelector('link[rel="manifest"]');
    if(!manifest)return;
    const old=manifests.get(doc), key=JSON.stringify(brand);
    if(old?.key===key)return;
    if(old?.url)URL.revokeObjectURL(old.url);
    if(key===JSON.stringify(defaults)){
      manifest.href=new URL('masoras.webmanifest?build='+build,base).href;
      manifests.set(doc,{key});
      return;
    }
    // Absolute URLs preserve the existing PWA identity even with a temporary manifest.
    const custom={id:base.href,name:brand.app_name,short_name:brand.app_name,description:brand.tagline,start_url:new URL('app.html?build='+build,base).href,scope:base.href,display:'standalone',orientation:'any',background_color:'#f6f7f9',theme_color:'#173b66',icons:brand.icon_data?[{src:brand.icon_data,sizes:'512x512',type:brand.icon_data.startsWith('data:image/jpeg')?'image/jpeg':'image/png'}]:[{src:icon192,sizes:'192x192',type:'image/png'},{src:icon512,sizes:'512x512',type:'image/png'}]};
    const url=URL.createObjectURL(new Blob([JSON.stringify(custom)],{type:'application/manifest+json'}));
    manifest.href=url;manifests.set(doc,{key,url});
  }
  function applyBranding(){
    if(applying)return;applying=true;
    try{
      updateMeta(document);
      try{if(parent!==window&&parent.location.origin===location.origin){updateMeta(parent.document);const frame=parent.document.querySelector('#appframe');if(frame)frame.title=visualName();}}catch{}
      const header=document.querySelector('header');
      if(header){
        header.querySelector('#masorasHeaderLogo')?.remove();
        header.querySelector('#masorasHebrewTitle')?.remove();
        header.querySelector('#userLanguageBox')?.remove();
        header.querySelectorAll('p,.muted,.subtitle,.masoras-subtitle,img,svg').forEach(el=>el.remove());
        const h2=header.querySelector('h2'),wrap=header.querySelector('#dashboardGreetingWrap');
        let bsd=header.querySelector('#dashboardBsd');
        if(!bsd){bsd=document.createElement('bdi');bsd.id='dashboardBsd';bsd.lang='he';bsd.dir='rtl';bsd.textContent='בס״ד';header.appendChild(bsd);}
        [...header.children].forEach(el=>{if(el!==h2&&el!==wrap&&el!==bsd)el.remove();});
        header.style.cssText='position:relative;min-height:122px;padding:22px 28px;box-sizing:border-box;background:linear-gradient(110deg,#173b66 0%,#24577b 55%,#247c78 100%);box-shadow:0 3px 12px rgba(0,0,0,.14);color:#fff;overflow:hidden;';
        if(h2){
          h2.removeAttribute('class');
          h2.style.cssText='position:absolute;left:28px;right:84px;top:12px;margin:0;padding:0;border:0;background:transparent!important;box-shadow:none!important;font-size:29px;line-height:1.1;font-weight:900;letter-spacing:1.4px;color:#fff;text-shadow:0 2px 4px rgba(0,0,0,.18);';
          let name=h2.querySelector('#maAppName'),tag=h2.querySelector('#maAppTagline');
          if(!name||!tag){h2.replaceChildren();name=document.createElement('span');name.id='maAppName';tag=document.createElement('span');tag.id='maAppTagline';h2.append(name,tag);}
          renderWordmark(name);tag.textContent=brand.tagline;tag.hidden=!brand.tagline;
        }
        if(!document.querySelector('#masorasHeaderCleanStyle')){
          const s=document.createElement('style');s.id='masorasHeaderCleanStyle';
          s.textContent='header h2,header h2::before,header h2::after{background:transparent!important;background-image:none!important;box-shadow:none!important;border:0!important;content:none!important}#masorasHebrewTitle{display:none!important}#maAppName{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#maAppTagline{display:block;font-size:13px;font-weight:600;letter-spacing:.3px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#maAppTagline[hidden]{display:none}html.ma-mobile #maAppName,html.ma-mobile #maAppTagline{white-space:normal;overflow-wrap:anywhere}';
          document.head.appendChild(s);
        }
        if(wrap){wrap.style.cssText='position:absolute;left:28px;top:66px;margin:0;color:#fff;line-height:1.2;background:transparent!important;';const g=wrap.querySelector('#dashboardGreeting'),c=wrap.querySelector('#dashboardClock');if(g)g.style.cssText='font-weight:800;font-size:16px;color:#fff;margin:0;background:transparent!important;';if(c)c.style.cssText='font-weight:700;font-size:13px;color:#fff;margin-top:4px;background:transparent!important;';}
      }
      const auth=document.querySelector('#auth .card.auth');
      if(auth){
        let box=auth.querySelector('.login-brand');
        if(!box){box=document.createElement('div');box.className='login-brand';box.style.cssText='text-align:center;margin-bottom:18px;overflow-wrap:anywhere';auth.insertBefore(box,auth.querySelector('h3')||auth.firstChild);}
        if(!box.querySelector('[data-ma-login-name]'))box.innerHTML='<img data-ma-login-icon alt="" width="88" height="88" style="border-radius:16px;object-fit:contain"><div data-ma-login-name></div><div data-ma-login-tagline></div>';
        box.querySelector('[data-ma-login-icon]').src=loginIcon();
        renderWordmark(box.querySelector('[data-ma-login-name]'));
        box.querySelector('[data-ma-login-tagline]').textContent=brand.tagline;
      }
      const shown=document.querySelector('#maBrandCurrent');
      if(shown)shown.textContent=visualName()+(brand.tagline?' — '+brand.tagline:'');
    }finally{applying=false}
  }
  function adopt(data){
    if(!data||typeof data.app_name!=='string'||!data.app_name.trim()||data.app_name.length>32||typeof data.tagline!=='string'||data.tagline.length>80)return false;
    brand={app_name:data.app_name,tagline:data.tagline,icon_data:validIcon(data.icon_data)?data.icon_data:null};
    applyBranding();return true;
  }
  async function refresh(){
    if(loading)return;loading=true;
    try{const r=await db.from('app_branding').select('app_name,tagline,icon_data').eq('singleton',true).maybeSingle();if(!r.error&&adopt(r.data))loaded=true;}catch{}finally{loading=false}
  }
  async function checkOwner(){
    const check=++ownerCheck;let verified=false;
    try{const {data:{session}}=await db.auth.getSession();if(session){const r=await db.rpc('current_app_role');verified=!r.error&&r.data==='owner';}}catch{}
    if(check===ownerCheck){owner=verified;ensureSettings();}
    return verified;
  }
  async function prepareIcon(file){
    if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12000000)throw Error('Choose a PNG, JPG or WebP logo under 12 MB.');
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Could not read this image.'));img.src=url;});
      const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512);const scale=456/Math.max(img.naturalWidth,img.naturalHeight),w=img.naturalWidth*scale,h=img.naturalHeight*scale;ctx.drawImage(img,(512-w)/2,(512-h)/2,w,h);
      let result=c.toDataURL('image/png');if(!validIcon(result))result=c.toDataURL('image/jpeg',.92);if(!validIcon(result))throw Error('Logo is too large after resizing.');return result;
    }finally{URL.revokeObjectURL(url);}
  }
  function ensureSettings(){
    const root=document.querySelector('#systemAdministration');
    if(!owner){document.querySelector('#maAppBrandSettings')?.remove();document.querySelector('#maBrandModal')?.remove();return;}
    if(!root||root.querySelector('#maAppBrandSettings'))return;
    const card=document.createElement('div');card.id='maAppBrandSettings';card.className='ma-brand-settings';card.style.cssText='max-width:980px;margin:16px auto 0';
    card.innerHTML='<div class="card"><div class="queue-title"><div><h3 style="margin:0">App Branding</h3><div id="maBrandCurrent" class="muted" style="overflow-wrap:anywhere"></div></div><button type="button" id="maBrandEdit">Edit Branding</button></div></div>';
    root.appendChild(card);card.querySelector('#maBrandEdit').onclick=openEditor;applyBranding();
  }
  async function openEditor(){
    if(!document.querySelector('#systemAdministration.active'))return;
    const verified=await checkOwner();await refresh();
    if(!verified||!document.querySelector('#systemAdministration.active')||!loaded){alert('Branding settings could not be loaded. Please try again.');return;}
    let dialog=document.querySelector('#maBrandModal');if(dialog)dialog.remove();
    dialog=document.createElement('div');dialog.className='modal show';dialog.id='maBrandModal';
    dialog.innerHTML='<div class="box" style="max-width:560px"><div class="queue-title"><h3>App Branding</h3><button type="button" data-close>Close</button></div><form id="maBrandForm" style="display:grid;gap:12px"><label>App name<input name="app_name" maxlength="32" required></label><label>Tagline<input name="tagline" maxlength="80"></label><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><img data-preview alt="App icon preview" width="100" height="100" style="object-fit:contain;border:1px solid #d9dee7;border-radius:16px"><label style="flex:1;min-width:0">App icon<input type="file" accept="image/png,image/jpeg,image/webp" data-logo></label></div><div class="row"><button type="button" data-navy>Use new Midnight Navy script icon</button><button type="button" data-crest>Use original school crest</button></div><button type="button" data-default>Restore current MA Central defaults</button><p class="muted" style="margin:0">Changes are shared across devices. Existing Home Screen shortcuts may need to be re-added to update the icon or name.</p><div class="row" style="justify-content:flex-end"><button type="button" data-cancel>Cancel</button><button class="primary" type="submit">Save Branding</button></div><p data-message role="status" class="muted" style="margin:0"></p></form></div>';
    document.body.appendChild(dialog);
    const form=dialog.querySelector('form'),msg=form.querySelector('[data-message]'),preview=form.querySelector('[data-preview]'),input=form.querySelector('[data-logo]');let pending=brand.icon_data,busy=false,preparing=false;
    const close=()=>{if(!busy&&!preparing)dialog.remove();};
    dialog.querySelector('[data-close]').onclick=form.querySelector('[data-cancel]').onclick=close;
    const fill=b=>{form.elements.app_name.value=b.app_name;form.elements.tagline.value=b.tagline;pending=b.icon_data;preview.src=pending||icon512;input.value='';};fill(brand);
    form.querySelector('[data-default]').onclick=()=>{if(!busy&&!preparing){fill(defaults);msg.textContent='Default MA Central branding selected. Save to apply.';}};
    form.querySelector('[data-navy]').onclick=()=>{if(!busy&&!preparing){pending=null;preview.src=icon512;input.value='';msg.textContent='Midnight Navy script icon selected. Save to apply.';}};
    form.querySelector('[data-crest]').onclick=async()=>{
      if(busy||preparing)return;preparing=true;input.disabled=true;form.querySelector('[type=submit]').disabled=true;
      try{const r=await fetch(crest512);if(!r.ok)throw Error('Could not load the original crest.');const blob=await r.blob();const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read the original crest.'));reader.readAsDataURL(blob);});if(!validIcon(data))throw Error('Original icon could not be verified.');pending=data;preview.src=data;input.value='';msg.textContent='Original school crest selected. Save to apply.';}catch(e){msg.textContent=e.message;}finally{preparing=false;input.disabled=false;form.querySelector('[type=submit]').disabled=false;}
    };
    input.onchange=async()=>{if(!input.files[0]||busy||preparing)return;preparing=true;input.disabled=true;form.querySelector('[type=submit]').disabled=true;try{pending=await prepareIcon(input.files[0]);preview.src=pending;msg.textContent='New icon selected. Save to apply.';}catch(e){msg.textContent=e.message;}finally{preparing=false;input.disabled=false;form.querySelector('[type=submit]').disabled=false;}};
    form.onsubmit=async e=>{e.preventDefault();if(busy||preparing)return;const p={app_name:form.elements.app_name.value.trim(),tagline:form.elements.tagline.value.trim(),icon_data:pending};if(!p.app_name){msg.textContent='Enter an app name.';return;}busy=true;form.querySelectorAll('input,button').forEach(x=>x.disabled=true);msg.textContent='Saving…';
      try{const r=await db.from('app_branding').update(p).eq('singleton',true).select('app_name,tagline,icon_data').single();if(r.error)throw r.error;if(!r.data||!adopt(r.data))throw Error('Branding could not be verified.');dialog.remove();}catch(err){msg.textContent=err.message||'Could not save branding.';}finally{busy=false;form.querySelectorAll('input,button').forEach(x=>x.disabled=false);}};
  }
  function start(){
    document.addEventListener('ma:system-admin-ready',ensureSettings);
    applyBranding();void refresh();void checkOwner();
    [300,1200,2500,5000].forEach(ms=>setTimeout(()=>{applyBranding();ensureSettings();},ms));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){void refresh();void checkOwner();}});
    window.addEventListener('focus',()=>{void refresh();void checkOwner();});
    setInterval(()=>{if(!document.hidden)void refresh();},60000);
    try{db.auth.onAuthStateChange(()=>{setTimeout(()=>{void checkOwner();void refresh();},0);});}catch{}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
