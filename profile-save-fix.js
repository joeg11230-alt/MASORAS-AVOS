(()=>{
  const $q=s=>document.querySelector(s);
  const val=id=>$q(id)?.value?.trim()||'';
  async function reloadProfileView(){
    const r=await db.from('organization_profile').select('*').eq('profile_key','masoras_avos').maybeSingle();
    if(r.error) throw r.error;
    window.maRenderOrganizationProfile(r.data||{});
  }

  function patchForm(){
    const form=$q('#orgProfileForm');
    if(!form||form.dataset.saveFixed==='1')return;
    form.dataset.saveFixed='1';
    form.onsubmit=async e=>{
      e.preventDefault();
      const msg=$q('#orgProfileMsg');
      if(msg)msg.textContent='Saving…';
      const p={profile_key:'masoras_avos',organization_name:val('#orgName')||'MASORAS AVOS',department_name:val('#orgDepartment')||null,contact_name:val('#orgContact')||null,title:val('#orgTitle')||null,phone:val('#orgPhone')||null,phone_ext:val('#orgPhoneExt')||null,cell:val('#orgCell')||null,whatsapp:val('#orgWhatsapp')||null,email:val('#orgEmail')||null,website:val('#orgWebsite')||null,address_line1:val('#orgAddress1')||null,address_line2:val('#orgAddress2')||null,city:val('#orgCity')||null,state:val('#orgState')||null,zip:val('#orgZip')||null,notes:val('#orgNotes')||null,updated_at:new Date().toISOString()};
      const r=await db.from('organization_profile').upsert(p,{onConflict:'profile_key'}).select().single();
      if(r.error){if(msg)msg.textContent=r.error.message;return;}
      if(msg)msg.textContent='Saved';
      $q('#orgProfileModal')?.classList.remove('show');
      try{await reloadProfileView()}catch(err){alert(err.message)}
    };
  }

  patchForm();
  new MutationObserver(patchForm).observe(document.body,{childList:true,subtree:true});
})();