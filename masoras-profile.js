(()=>{
  const esc=s=>String(s??'').replace(/[&<>\"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[m]));
  const digits=s=>String(s||'').replace(/\D/g,'');
  // Format domestic contact numbers for display only; leave stored values intact.
  function formatContactNumber(value){
    const raw=String(value||'').trim();
    if(!/^[\d\s().+\-]+$/.test(raw))return raw;
    let n=digits(raw);
    if(raw.startsWith('+')&&!(n.length===11&&n.startsWith('1')))return raw;
    if(n.length===11&&n.startsWith('1'))n=n.slice(1);
    return n.length===10?n.slice(0,3)+'-'+n.slice(3,6)+'-'+n.slice(6):raw;
  }
  let profile=null;

  function ensureUI(){
    const edit=document.querySelector('#editOrgProfile');if(edit)edit.onclick=openProfileEditor;
    if(document.querySelector('[data-tab="profile"]')) return;
    const nav=document.querySelector('nav');
    const main=document.querySelector('main.wrap');
    if(!nav||!main) return;
    const tab=document.createElement('button');
    tab.className='tab';tab.dataset.tab='profile';tab.textContent='Organization Profile';
    nav.appendChild(tab);
    const section=document.createElement('section');
    section.id='profile';section.className='section';
    section.innerHTML=`<div class="card" style="max-width:980px;margin:auto"><div id="orgProfileView" style="margin-top:14px"></div></div>`;
    main.appendChild(section);
    tab.onclick=()=>{ if(typeof switchTab==='function') switchTab('profile'); loadProfile(); };
  }

  async function loadProfile(){
    ensureUI();const view=document.querySelector('#orgProfileView');if(!view)return;
    view.innerHTML='<div class="muted">Loading profile…</div>';
    const r=await db.from('organization_profile').select('*').eq('profile_key','masoras_avos').maybeSingle();
    if(r.error){view.innerHTML='<div class="short">'+esc(r.error.message)+'</div>';return;}
    profile=r.data||{profile_key:'masoras_avos',organization_name:'MASORAS AVOS'};renderView();
  }

  function addressLine(p){return [p.address_line1,p.address_line2,[p.city,p.state,p.zip].filter(Boolean).join(', ')].filter(Boolean).map(esc).join('<br>');}

  function renderView(p=profile||{}){
    const view=document.querySelector('#orgProfileView');if(!view)return;
    const waRaw=String(p.whatsapp||p.cell||p.phone||'').trim(),waDigits=digits(waRaw),wa=waDigits.length===10&&!waRaw.startsWith('+')?'1'+waDigits:waDigits,addr=addressLine(p),parts=[];
    const contacts=[];
    if(p.phone)contacts.push(`<div class="contact-line"><a class="iconlink org-contact-link" href="tel:${esc(p.phone)}" aria-label="Phone ${esc(p.phone)}${p.phone_ext?` extension ${esc(p.phone_ext)}`:''}"><i class="bi bi-telephone-fill" aria-hidden="true"></i><span class="org-contact-value">${esc(formatContactNumber(p.phone))}${p.phone_ext?`<span class="phone-ext-display"> X ${esc(p.phone_ext)}</span>`:''}</span></a></div>`);
    if(p.cell)contacts.push(`<div class="contact-line"><a class="iconlink org-contact-link" href="tel:${esc(p.cell)}" aria-label="Cell ${esc(p.cell)}"><i class="bi bi-phone-fill" aria-hidden="true"></i><span class="org-contact-value">${esc(formatContactNumber(p.cell))}</span></a></div>`);
    if(p.whatsapp)contacts.push(`<div class="contact-line"><a class="iconlink org-contact-link" target="_blank" rel="noopener" href="https://wa.me/${wa}" aria-label="WhatsApp ${esc(p.whatsapp)}"><i class="bi bi-whatsapp" aria-hidden="true"></i><span class="org-contact-value">${esc(formatContactNumber(p.whatsapp))}</span></a></div>`);
    if(p.email)contacts.push(`<div class="contact-line"><a class="iconlink org-contact-link" href="mailto:${encodeURIComponent(p.email)}" aria-label="Email ${esc(p.email)}"><i class="bi bi-envelope-fill" aria-hidden="true"></i><span class="org-contact-value">${esc(p.email)}</span></a></div>`);
    if(p.website)contacts.push(`<div class="contact-line"><b>Website:</b> <a target="_blank" rel="noopener" href="${esc(/^https?:\/\//i.test(p.website)?p.website:'https://'+p.website)}">${esc(p.website)}</a></div>`);
    parts.push(`<div class="subcard org-contact-card"><div class="org-profile-details${contacts.length?' has-contacts':''}"><div class="org-profile-identity"><h2 style="margin:0 0 4px">${esc(p.organization_name||'MASORAS AVOS')}</h2>${p.department_name?`<div style="font-size:18px;font-weight:700;color:#1f4e78">${esc(p.department_name)}</div>`:''}${p.contact_name?`<div style="margin-top:14px;font-weight:800">${esc(p.contact_name)}</div>`:''}${p.title?`<div class="muted">${esc(p.title)}</div>`:''}${addr?`<div style="margin-top:10px">${addr}</div>`:''}</div>${contacts.length?`<div class="org-profile-contacts">${contacts.join('')}</div>`:''}</div></div>`);
    if(p.notes)parts.push(`<div class="subcard" style="white-space:pre-wrap">${esc(p.notes)}</div>`);
    view.innerHTML=`<div class="org-profile-stack">${parts.join('')}</div>`;
  }

  // Use the same renderer on initial load and after saving the profile.
  window.maRenderOrganizationProfile=renderView;

  async function openProfileEditor(){
    const button=document.querySelector('#editOrgProfile');
    if(!button||button.hidden||button.disabled||document.querySelector('#app')?.hidden)return;
    button.disabled=true;
    try{
      const r=await db.from('organization_profile').select('*').eq('profile_key','masoras_avos').maybeSingle();
      if(button.hidden||document.querySelector('#app')?.hidden||!button.isConnected)return;
      if(r.error)throw r.error;
      profile=r.data||{profile_key:'masoras_avos',organization_name:'MASORAS AVOS'};
      openEdit();
    }catch(err){if(!button.hidden&&!document.querySelector('#app')?.hidden)alert('Could not load the organization profile: '+(err?.message||err));}
    finally{button.disabled=false;}
  }

  function openEdit(){
    let m=document.querySelector('#orgProfileModal');
    if(!m){m=document.createElement('div');m.id='orgProfileModal';m.className='modal';m.innerHTML=`<div class="box"><div class="queue-title"><h3>Organization Profile</h3><button id="orgProfileCancel" type="button">Close</button></div><form id="orgProfileForm" class="form" style="margin-top:12px"><label>Organization Name<input id="orgName" required></label><label>Department Name<input id="orgDepartment"></label><label>Contact Name<input id="orgContact"></label><label>Title / Position<input id="orgTitle"></label><label>Phone<input id="orgPhone" type="tel"></label><label>Phone Ext.<input id="orgPhoneExt" placeholder="Ext."></label><label>Cell<input id="orgCell" type="tel"></label><label>WhatsApp<input id="orgWhatsapp" type="tel"></label><label>Email<input id="orgEmail" type="email"></label><label class="full">Website<input id="orgWebsite" placeholder="https://..."></label><label>Address Line 1<input id="orgAddress1"></label><label>Address Line 2<input id="orgAddress2"></label><label>City<input id="orgCity"></label><label>State<input id="orgState"></label><label>ZIP<input id="orgZip"></label><label class="full">Notes<textarea id="orgNotes" rows="5"></textarea></label><div class="full row"><button id="orgProfileCancel2" type="button">Cancel</button><button class="primary">Save Profile</button></div></form><p id="orgProfileMsg" class="muted"></p></div>`;document.body.appendChild(m);m.querySelector('#orgProfileCancel').onclick=m.querySelector('#orgProfileCancel2').onclick=()=>m.classList.remove('show');m.querySelector('#orgProfileForm').onsubmit=saveProfile;}
    const p=profile||{},map={orgName:'organization_name',orgDepartment:'department_name',orgContact:'contact_name',orgTitle:'title',orgPhone:'phone',orgPhoneExt:'phone_ext',orgCell:'cell',orgWhatsapp:'whatsapp',orgEmail:'email',orgWebsite:'website',orgAddress1:'address_line1',orgAddress2:'address_line2',orgCity:'city',orgState:'state',orgZip:'zip',orgNotes:'notes'};
    Object.entries(map).forEach(([id,key])=>m.querySelector('#'+id).value=p[key]||'');m.querySelector('#orgProfileMsg').textContent='';m.classList.add('show');
  }

  async function saveProfile(e){e.preventDefault();const m=document.querySelector('#orgProfileModal'),msg=m.querySelector('#orgProfileMsg');msg.textContent='Saving…';const p={profile_key:'masoras_avos',organization_name:m.querySelector('#orgName').value.trim()||'MASORAS AVOS',department_name:m.querySelector('#orgDepartment').value.trim()||null,contact_name:m.querySelector('#orgContact').value.trim()||null,title:m.querySelector('#orgTitle').value.trim()||null,phone:m.querySelector('#orgPhone').value.trim()||null,phone_ext:m.querySelector('#orgPhoneExt').value.trim()||null,cell:m.querySelector('#orgCell').value.trim()||null,whatsapp:m.querySelector('#orgWhatsapp').value.trim()||null,email:m.querySelector('#orgEmail').value.trim()||null,website:m.querySelector('#orgWebsite').value.trim()||null,address_line1:m.querySelector('#orgAddress1').value.trim()||null,address_line2:m.querySelector('#orgAddress2').value.trim()||null,city:m.querySelector('#orgCity').value.trim()||null,state:m.querySelector('#orgState').value.trim()||null,zip:m.querySelector('#orgZip').value.trim()||null,notes:m.querySelector('#orgNotes').value.trim()||null,updated_at:new Date().toISOString()};const r=await db.from('organization_profile').upsert(p,{onConflict:'profile_key'}).select().single();if(r.error){msg.textContent=r.error.message;return;}profile=r.data;m.classList.remove('show');renderView();}

  const bootProfile=()=>{ensureUI();setTimeout(ensureUI,1000)};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootProfile);else bootProfile();
})();