(()=>{
  const templates={
    license30:{label:"Driver license • 30-day reminder",document:"license",subject:"Driver license renewal reminder",body:"Dear {driver_name},\n\nYour driver's license expires on {expiration_date} ({time_until_expiration}). Please arrange your renewal and provide the updated license to the Transportation Office.\n\nThank you,\nMasoras Avos Transportation"},
    license7:{label:"Driver license • 7-day reminder",document:"license",subject:"Urgent: driver license renewal",body:"Dear {driver_name},\n\nYour driver's license expires on {expiration_date} ({time_until_expiration}). Please renew it promptly and send the updated license to the Transportation Office.\n\nThank you,\nMasoras Avos Transportation"},
    medical30:{label:"Medical certificate • 30-day reminder",document:"medical",subject:"Medical certificate renewal reminder",body:"Dear {driver_name},\n\nYour medical certificate expires on {expiration_date} ({time_until_expiration}). Please arrange your renewal and provide the updated certificate to the Transportation Office.\n\nThank you,\nMasoras Avos Transportation"},
    medical7:{label:"Medical certificate • 7-day reminder",document:"medical",subject:"Urgent: medical certificate renewal",body:"Dear {driver_name},\n\nYour medical certificate expires on {expiration_date} ({time_until_expiration}). Please renew it promptly and send the updated certificate to the Transportation Office.\n\nThank you,\nMasoras Avos Transportation"},
    custom:{label:"Custom message",subject:"Masoras Avos Transportation",body:"Dear {driver_name},\n\n\n\nThank you,\nMasoras Avos Transportation"}
  };
  const storageKey="masoras-avos-driver-message-templates-v1";
  const selected=new Set();
  let current="license30",panel=null;
  const drafts={};
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey)||"{}");
    for(const key of Object.keys(templates)){
      if(typeof saved?.[key]?.subject==="string"&&typeof saved[key].body==="string")drafts[key]=saved[key];
    }
  } catch {}
  const drivers=()=>Array.isArray(window.transportationDriversData)?window.transportationDriversData:[];
  const name=d=>[d.first_name,d.middle_initial,d.last_name].filter(Boolean).join(" ");
  const phone=d=>String(d.cell_phone||d.home_phone||"").trim();
  const email=d=>String(d.email||"").trim();
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const get=id=>panel.querySelector("#"+id);
  const dateFormat=new Intl.DateTimeFormat("en-US",{dateStyle:"long",timeZone:"UTC"});
  const todayFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
  function personalize(value,d){
    const kind=templates[current].document;
    const date=kind==="license"?d.drivers_license_expiration:kind==="medical"?d.medical_certificate_expiration:null;
    const timestamp=Date.parse(date+"T00:00:00Z");
    const valid=Number.isFinite(timestamp);
    const days=valid?Math.round((timestamp-Date.parse(todayFormat.format(new Date())+"T00:00:00Z"))/86400000):null;
    const values={driver_name:name(d),first_name:d.first_name||"",last_name:d.last_name||"",
      expiration_date:valid?dateFormat.format(timestamp):"Expiration date unavailable",
      days_remaining:valid?String(days):"Unknown",
      time_until_expiration:!valid?"date unavailable":days===0?"today":days<0?"expired "+Math.abs(days)+" day(s) ago":days+" day(s) remaining"};
    return value.replace(/\{([a-z_]+)\}/g,(match,key)=>Object.hasOwn(values,key)?values[key]:match);
  }
  function rememberDraft(){
    drafts[current]={subject:get("msgSubject").value,body:get("msgBody").value};
  }
  function loadTemplate(){
    get("msgTemplate").value=current;
    get("msgSubject").value=(drafts[current]||templates[current]).subject;
    get("msgBody").value=(drafts[current]||templates[current]).body;
    preview();
  }
  function status(message){get("msgStatus").textContent=message;}
  function draw(){
    const ds=drivers();
    for(const id of selected)if(!ds.some(d=>String(d.id)===id))selected.delete(id);
    get("msgDriverList").innerHTML=ds.length?ds.map(d=>
      '<label style="display:flex;align-items:center;gap:9px;padding:8px;border-bottom:1px solid #eef2f7;cursor:pointer"><input type="checkbox" class="msgDriverCheck" data-id="'+esc(d.id)+'" '+(selected.has(String(d.id))?"checked":"")+' style="width:auto"><span><b>'+esc(name(d))+'</b>'+(d.active===false?' (Inactive)':'')+'<br><span class="muted">'+esc([email(d),phone(d)].filter(Boolean).join(" • ")||"No contact details")+'</span></span></label>'
    ).join(""):'<p class="muted">No drivers available.</p>';
    get("msgDriverList").querySelectorAll("input").forEach(input=>input.onchange=()=>{
      if(input.checked)selected.add(input.dataset.id);else selected.delete(input.dataset.id);
      preview();
    });
    preview();
  }
  function preview(){
    const ds=drivers().filter(d=>selected.has(String(d.id)));
    const subject=get("msgSubject").value.trim(),body=get("msgBody").value.trim();
    get("msgSelectedCount").textContent=ds.length+" driver"+(ds.length===1?"":"s")+" selected";
    get("msgPreview").replaceChildren();
    if(!ds.length){get("msgPreview").textContent="Select one or more drivers to preview personalized messages.";return;}
    for(const d of ds){
      const s=personalize(subject,d).replace(/[\r\n]+/g," "),b=personalize(body,d);
      const doc=templates[current].document;
      const date=doc==="license"?d.drivers_license_expiration:d.medical_certificate_expiration;
      const ready=!!b&&(!doc||Number.isFinite(Date.parse(date+"T00:00:00Z")));
      const e=email(d),p=phone(d).replace(/[^\d+]/g,"");
      const card=document.createElement("div");
      card.style.cssText="padding:12px;border:1px solid #dbe3ec;border-radius:10px;background:#fff;margin-top:8px";
      card.innerHTML='<b>'+esc(name(d))+'</b><div class="muted" style="margin:5px 0">Subject: '+esc(s)+'</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(b)+'</div><div class="row" style="margin-top:10px"></div>';
      const actions=card.querySelector(".row");
      function action(label,href,enabled){
        const button=document.createElement("button");
        button.type="button";button.textContent=label;button.disabled=!enabled;
        if(enabled)button.onclick=()=>{window.location.href=href;status("Complete and send the message in your email or text app.");};
        actions.appendChild(button);
      }
      action("Open email", "mailto:"+encodeURIComponent(e)+"?subject="+encodeURIComponent(s)+"&body="+encodeURIComponent(b),ready&&/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e)&&!!s);
      const separator=/iPad|iPhone|iPod/.test(navigator.userAgent)?"&":"?";
      action("Open text","sms:"+p+separator+"body="+encodeURIComponent(b),ready&&/^\+?\d{7,15}$/.test(p));
      const copy=document.createElement("button");copy.type="button";copy.textContent="Copy message";copy.disabled=!ready;
      copy.onclick=async()=>{try{await navigator.clipboard.writeText(b);status("Message copied.");}catch{status("Select and copy the message text from its preview.");}};
      actions.appendChild(copy);
      if(!ready&&doc){const note=document.createElement("div");note.className="muted";note.textContent=body?"Add the driver's expiration date to enable sending.":"Enter a message.";card.appendChild(note);}
      get("msgPreview").appendChild(card);
    }
  }
  function inject(){
    const host=document.querySelector("#transportationPlaceholder");
    if(!host?.querySelector("#driverList"))return;
    const existing=host.querySelector("#driverMessagingPanel");
    if(existing){panel=existing;draw();return;}
    selected.clear();
    panel=document.createElement("div");
    panel.id="driverMessagingPanel";panel.className="subcard";
    panel.style.cssText="margin:12px 0 18px;background:#f8fafc;border:1px solid #cbd5e1";
    panel.innerHTML='<h3 style="margin:0;color:#173b66">Driver Message Center</h3><p class="muted">Automatic license and medical certificate email reminders run daily at 9 AM Eastern, starting at 30 and 7 days before expiration.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px"><div><b>Select drivers</b><div class="row" style="margin:8px 0"><button type="button" id="msgSelectAll">Select All</button><button type="button" id="msgActive">Active Drivers</button><button type="button" id="msgClear">Clear</button></div><div id="msgDriverList" style="max-height:300px;overflow:auto;border:1px solid #dbe3ec;border-radius:10px;background:white"></div><p id="msgSelectedCount" class="muted"></p></div><div><label>Message template<select id="msgTemplate">'+Object.entries(templates).map(([key,t])=>'<option value="'+key+'">'+esc(t.label)+'</option>').join("")+'</select></label><label>Email subject<input id="msgSubject" maxlength="200"></label><label>Message<textarea id="msgBody" rows="8" maxlength="4000"></textarea></label><div class="muted" style="font-size:12px">Personalize with {driver_name}, {first_name}, {last_name}, {expiration_date}, {days_remaining}, or {time_until_expiration}. Expiration fields apply to renewal templates.</div><div class="row" style="margin-top:10px"><button type="button" class="primary" id="msgSave">Save template on this device</button><button type="button" id="msgReset">Restore default</button></div></div></div><h4 style="margin-bottom:4px">Personalized previews</h4><p class="muted">Open an individual email or text draft and send from your device.</p><div id="msgPreview" style="max-height:560px;overflow:auto" aria-live="polite"></div><p id="msgStatus" role="status" class="muted"></p>';
    host.querySelector("#driverList").before(panel);
    get("msgSelectAll").onclick=()=>{drivers().forEach(d=>selected.add(String(d.id)));draw();};
    get("msgActive").onclick=()=>{selected.clear();drivers().filter(d=>d.active!==false).forEach(d=>selected.add(String(d.id)));draw();};
    get("msgClear").onclick=()=>{selected.clear();draw();};
    get("msgTemplate").onchange=()=>{rememberDraft();current=get("msgTemplate").value;loadTemplate();status("");};
    for(const id of ["msgSubject","msgBody"])get(id).oninput=()=>{rememberDraft();preview();};
    get("msgSave").onclick=()=>{
      rememberDraft();
      try{
        let saved={};try{saved=JSON.parse(localStorage.getItem(storageKey)||"{}")||{};}catch{}
        saved[current]=drafts[current];localStorage.setItem(storageKey,JSON.stringify(saved));status("Template saved on this device.");
      }catch{status("Could not save the template on this device.");}
    };
    get("msgReset").onclick=()=>{delete drafts[current];loadTemplate();status("Default restored. Save to keep this version.");};
    loadTemplate();draw();
  }
  window.refreshDriverMessaging=inject;
})();
