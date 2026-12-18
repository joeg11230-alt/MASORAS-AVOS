(()=>{
  const DAY_MS=86400000;
  const dateParts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
  const dateLabel=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'});
  const app=()=>document.querySelector('#app');
  let sequence=0, timer, shell, lastAlerts=[];
  function dayNow(){
    const p=Object.fromEntries(dateParts.formatToParts(new Date()).map(({type,value})=>[type,value]));
    return Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day));
  }
  function collect(rows,day=dayNow()){
    const alerts=[];
    for(const driver of rows){
      if(driver.active!==true)continue;
      const name=[driver.first_name,driver.middle_initial,driver.last_name].filter(Boolean).join(' ')||'Unnamed driver';
      for(const [label,date] of [['Driver license',driver.drivers_license_expiration],['Medical certificate',driver.medical_certificate_expiration]]){
        if(!date)continue;
        const when=Date.parse(date+'T00:00:00Z');
        const days=(when-day)/DAY_MS;
        if(!Number.isFinite(days)||days>30)continue;
        alerts.push({name,label,date:dateLabel.format(when),days});
      }
    }
    return alerts.sort((a,b)=>a.days-b.days||a.name.localeCompare(b.name)||a.label.localeCompare(b.label));
  }
  function description(days){
    if(days<0)return 'Expired '+Math.abs(days)+(days===-1?' day':' days')+' ago';
    if(days===0)return 'Expires today';
    return 'Expires in '+days+(days===1?' day':' days');
  }
  function create(){
    const status=app()?.querySelector('.status');
    if(!status)return null;
    if(shell?.isConnected)return shell;
    if(!document.querySelector('#maNotificationStyles')){
      const style=document.createElement('style');
      style.id='maNotificationStyles';
      style.textContent=
        '.status:has(#maNotificationShell){display:flex;align-items:center;flex-wrap:wrap;gap:8px}'+
        '#maNotificationShell{position:relative;margin-left:auto;display:inline-flex;align-items:center}'+
        '#maNotificationBell{display:inline-flex;align-items:center;gap:7px;border:1px solid #b8cadd;background:#fff;color:#193d63;border-radius:12px;padding:8px 12px;font-weight:800;cursor:pointer}'+
        '#maNotificationBell i{font-size:19px;line-height:1}'+
        '#maNotificationCount{min-width:22px;text-align:center;padding:3px 6px;border-radius:99px;font-size:12px;color:#334155;background:#e2e8f0}'+
        '#maNotificationCount[data-tone="urgent"]{background:#b91c1c;color:#fff}'+
        '#maNotificationCount[data-tone="soon"]{background:#fef3c7;color:#92400e}'+
        '#maNotificationPanel{position:absolute;right:0;top:calc(100% + 9px);z-index:5000;width:min(420px,calc(100vw - 24px));max-height:min(70vh,520px);overflow:auto;background:#fff;color:#172033;border:1px solid #cbd5e1;border-radius:15px;box-shadow:0 14px 40px rgba(15,23,42,.20);padding:14px;text-align:left}'+
        '#maNotificationPanel[hidden],#maNotificationShell[hidden]{display:none!important}'+
        '.ma-notice-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px}'+
        '.ma-notice-head h3{color:#173b66;font-size:18px;margin:0}.ma-notice-tools{display:flex;gap:6px}'+
        '.ma-notice-row{padding:10px;border:1px solid #e2e8f0;border-radius:9px;margin:7px 0;border-left:4px solid #d97706}'+
        '.ma-notice-row[data-urgent="true"]{border-left-color:#b91c1c;background:#fff7f7}'+
        '.ma-notice-row b{color:#172033}.ma-notice-meta{font-size:12px;color:#64748b;margin-top:3px}.ma-notice-due{font-weight:800;color:#92400e;margin-top:4px}'+
        '.ma-notice-row[data-urgent="true"] .ma-notice-due{color:#b91c1c}'+
        '#maNotificationSummary{margin:0 0 8px;color:#64748b;font-size:13px}'+
        '@media(max-width:480px){#maNotificationBell .ma-notice-label{display:none}#maNotificationPanel{position:fixed;right:12px;top:170px;max-height:70vh}}';
      document.head.appendChild(style);
    }
    shell=document.createElement('div');
    shell.id='maNotificationShell';
    shell.hidden=true;
    shell.innerHTML='<button type="button" id="maNotificationBell" aria-label="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="maNotificationPanel"><i class="bi bi-bell-fill" aria-hidden="true"></i><span class="ma-notice-label">Notifications</span><span id="maNotificationCount" aria-hidden="true">0</span></button><section id="maNotificationPanel" aria-label="Driver expiration notifications" hidden><div class="ma-notice-head"><h3>Notifications</h3><div class="ma-notice-tools"><button type="button" id="maNotificationRefresh" aria-label="Refresh notifications">Refresh</button><button type="button" id="maNotificationClose" aria-label="Close notifications">×</button></div></div><p id="maNotificationSummary" aria-live="polite"></p><div id="maNotificationList"></div><button type="button" id="maNotificationDrivers" style="margin-top:10px" class="primary">Open Drivers</button></section>';
    status.appendChild(shell);
    const bell=shell.querySelector('#maNotificationBell'),panel=shell.querySelector('#maNotificationPanel');
    bell.onclick=()=>{const open=panel.hidden;panel.hidden=!open;bell.setAttribute('aria-expanded',String(open));if(open)refresh();};
    shell.querySelector('#maNotificationRefresh').onclick=refresh;
    shell.querySelector('#maNotificationClose').onclick=()=>{close();bell.focus();};
    shell.querySelector('#maNotificationDrivers').onclick=()=>{
      close();
      document.querySelector('#transportationMainTab')?.click();
      document.querySelector('#transportationSubTabs [data-transport-page="drivers"]')?.click();
    };
    return shell;
  }
  function close(){
    if(!shell)return;
    shell.querySelector('#maNotificationPanel').hidden=true;
    shell.querySelector('#maNotificationBell').setAttribute('aria-expanded','false');
  }
  function clear(){
    sequence++;
    lastAlerts=[];
    if(shell){
      render([],'');
      close();
      shell.hidden=true;
    }
  }
  function render(alerts,error){
    if(!shell)return;
    const count=shell.querySelector('#maNotificationCount'),summary=shell.querySelector('#maNotificationSummary'),list=shell.querySelector('#maNotificationList');
    count.textContent=error?'!':String(alerts.length);
    count.dataset.tone=error||alerts.some(a=>a.days<=7)?'urgent':alerts.length?'soon':'';
    shell.querySelector('#maNotificationBell').setAttribute('aria-label',error?'Notifications unavailable':'Notifications, '+alerts.length+' driver document'+(alerts.length===1?'':'s')+' requiring attention');
    const urgent=alerts.filter(a=>a.days<=7).length;
    summary.textContent=error||(!alerts.length?'All active driver licenses and medical certificates are clear for the next 30 days.':urgent+' urgent or expired · '+(alerts.length-urgent)+' due within 30 days');
    list.replaceChildren();
    for(const a of alerts){
      const row=document.createElement('div');
      row.className='ma-notice-row';
      row.dataset.urgent=String(a.days<=7);
      const name=document.createElement('b');name.textContent=a.name;
      const meta=document.createElement('div');meta.className='ma-notice-meta';meta.textContent=a.label+' · '+a.date;
      const due=document.createElement('div');due.className='ma-notice-due';due.textContent=description(a.days);
      row.append(name,meta,due);list.append(row);
    }
  }
  async function refresh(){
    const stamp=++sequence;
    if(app()?.hidden!==false||!window.db){clear();return;}
    const element=create();
    if(!element)return;
    try{
      const {data:{session}}=await db.auth.getSession();
      if(stamp!==sequence)return;
      if(!session?.user?.email){clear();return;}
      const email=session.user.email.toLowerCase();
      const permissions=await db.from('app_users').select('email,role,sections,active').ilike('email',email).maybeSingle();
      if(stamp!==sequence||app()?.hidden!==false)return;
      const user=permissions.data;
      if(permissions.error||!user?.active||String(user.email).toLowerCase()!==email||!(user.role==='owner'||(user.sections||[]).includes('transportation'))){clear();return;}
      element.hidden=false;
      const result=await db.from('transportation_drivers').select('first_name,middle_initial,last_name,active,drivers_license_expiration,medical_certificate_expiration').eq('active',true);
      if(stamp!==sequence||app()?.hidden!==false)return;
      if(result.error)throw result.error;
      lastAlerts=collect(result.data||[]);
      render(lastAlerts,'');
    }catch(error){
      if(stamp!==sequence||app()?.hidden!==false||element.hidden)return;
      render(lastAlerts,'Unable to refresh driver notifications. Please try again.');
    }
  }
  function queue(){clearTimeout(timer);timer=setTimeout(refresh,250);}
  const root=app();
  if(root)new MutationObserver(()=>{if(root.hidden)clear();else queue();}).observe(root,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('click',e=>{if(shell&&!shell.contains(e.target))close();if(e.target.closest('#saveDriver,#deleteDriver'))setTimeout(refresh,2500);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&shell&&!shell.querySelector('#maNotificationPanel').hidden){close();shell.querySelector('#maNotificationBell').focus();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)queue();});
  if(window.db)db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')clear();else if(event==='SIGNED_IN'||event==='INITIAL_SESSION'){clear();queue();}});
  setInterval(()=>{if(!document.hidden)refresh();},60000);
  queue();
})();