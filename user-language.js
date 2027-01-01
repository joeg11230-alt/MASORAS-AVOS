(()=>{
  const ES={'Organization Profile':'Perfil de la Organización','Needs Ordering':'Necesita Pedido','Order Queues':'Colas de Pedidos','Receiving':'Recepción','Vendors':'Proveedores','Inventory':'Inventario','Sign Out':'Cerrar sesión','Sign In':'Iniciar sesión','Language':'Idioma','English':'English','Spanish':'Español','Kitchen':'Cocina','Maintenance':'Mantenimiento','Menu':'Menú','Recipes':'Recetas','Prep Amount':'Cantidad de Preparación','Order Queue':'Cola de Pedidos'};
  const EN=Object.fromEntries(Object.entries(ES).map(([k,v])=>[v,k]));
  let lang='en',applying=false,rerunTimer=null;
  function translateText(root=document){if(applying)return;applying=true;try{const map=lang==='es'?ES:EN;const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];let n;while(n=walker.nextNode())nodes.push(n);nodes.forEach(node=>{const p=node.parentElement;if(!p||['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName)||p.closest('#userLanguageSelect'))return;const raw=node.nodeValue||'',trim=raw.trim();if(!trim)return;const replacement=map[trim];if(replacement)node.nodeValue=raw.replace(trim,replacement)});document.documentElement.lang=lang;}finally{applying=false}}
  function ensureSelector(){
    document.querySelector('#userLanguageBox')?.remove();
    const select=document.querySelector('#accountActions #userLanguageSelect');if(!select)return;
    if(!select.dataset.languageBound){
      select.dataset.languageBound='1';
      select.onchange=async e=>{
        const next=e.target.value==='es'?'es':'en';
        select.disabled=true;
        try{
          const r=await db.rpc('set_my_language',{p_language:next});
          if(r.error)throw r.error;
          lang=next;localStorage.setItem('masoras_language',lang);translateText(document);
        }catch(err){alert(err?.message||err);}
        finally{select.disabled=false;select.value=lang;ensureSelector();}
      };
    }
    if(!select.disabled)select.value=lang;
  }
  async function loadLanguage(){try{const {data:{session}}=await db.auth.getSession();if(!session)return;const email=(session.user.email||'').toLowerCase();const r=await db.from('app_users').select('language').ilike('email',email).maybeSingle();lang=['en','es'].includes(r.data?.language)?r.data.language:(localStorage.getItem('masoras_language')==='es'?'es':'en');localStorage.setItem('masoras_language',lang);translateText(document);ensureSelector();}catch(e){console.error('language load',e)}}
  function enhanceInvite(){const form=document.querySelector('#inviteUserForm');if(!form||form.querySelector('#inviteLanguage'))return;const role=document.querySelector('#inviteRole')?.closest('label');if(!role)return;const label=document.createElement('label');label.innerHTML='Language<select id="inviteLanguage"><option value="en">English</option><option value="es">Español</option></select>';role.after(label);}
  function rerun(){rerunTimer=null;document.querySelector('header #userLanguageBox')?.remove();ensureSelector();enhanceInvite();translateText(document)}
  function scheduleRerun(delay=140){if(rerunTimer)clearTimeout(rerunTimer);rerunTimer=setTimeout(rerun,delay)}
  function start(){ensureSelector();loadLanguage();const app=document.querySelector('#app');if(app)new MutationObserver(()=>{if(!app.hidden)loadLanguage()}).observe(app,{attributes:true,attributeFilter:['hidden']});scheduleRerun(700);setTimeout(()=>scheduleRerun(0),1600);document.addEventListener('click',()=>scheduleRerun(180),true);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();