// Focused role and navigation regression tests against the real app using a mock database.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const fixture=fs.readFileSync(path.join(__dirname,'mobile-fixture.js'),'utf8');
const url=process.env.MA_TEST_URL||'http://127.0.0.1:8765/repo/index.html';
(async()=>{
  const browserType=process.env.MA_BROWSER==='webkit'?webkit:chromium;
  const browser=await browserType.launch({headless:true,...(process.env.MA_CHROMIUM_PATH&&browserType===chromium?{executablePath:process.env.MA_CHROMIUM_PATH}:{}),...(browserType===chromium?{args:['--no-sandbox']}: {})});
  async function checkContactCard(target,extension){
    const badge=target.locator('#profile > .masorasCopyrightBrand');
    await badge.waitFor({state:'visible',timeout:15000});
    assert.equal(await target.locator('#profile .masorasCopyrightBrand').count(),1);
    assert.equal(await badge.evaluate(el=>el.previousElementSibling?.classList.contains('masoras-powered-brand')),true,'copyright appears once below the powered-by banner');
    const card=target.locator('#orgProfileView .org-contact-card');
    await card.waitFor({state:'visible',timeout:15000});
    assert.equal(await card.count(),1);
    assert.doesNotMatch(await card.innerText(),/Contact Information|Phone:|Cell:|WhatsApp:|Email:/);
    assert.match(await card.innerText(),/MASORAS AVOS/);
    assert.match(await card.innerText(),/Test Owner/);
    assert.match(await card.innerText(),/Test Address/);
    const cell=card.locator('a[href="tel:2025550101"]');
    assert.equal(await cell.locator('.bi-phone-fill').count(),1);assert.equal((await cell.innerText()).trim(),'202-555-0101');
    const phone=card.locator('a[href="tel:2025550100"]');
    assert.equal(await phone.locator('.bi-telephone-fill').count(),1);
    assert.match(await phone.innerText(),new RegExp('202-555-0100\\s*X '+extension));
    const wa=card.locator('a[href="https://wa.me/12025550101"]');
    assert.equal(await wa.locator('.bi-whatsapp').count(),1);assert.equal((await wa.innerText()).trim(),'202-555-0101');
    const email=card.locator('a[href="mailto:test-owner%40masoras.example"]');
    assert.equal(await email.locator('.bi-envelope-fill').count(),1);assert.equal((await email.innerText()).trim(),'test-owner@masoras.example');
    for(const link of [phone,cell,wa,email]){
      assert.equal(await link.evaluate(el=>getComputedStyle(el).color),'rgb(66, 70, 75)');
      assert.equal(await link.evaluate(el=>getComputedStyle(el).fontWeight),'400');
      assert.equal(await link.locator('i').evaluate(el=>getComputedStyle(el).color),'rgb(97, 102, 107)');
    }
    assert.equal(await card.evaluate(el=>{const r=el.getBoundingClientRect();return r.right<=innerWidth+1&&r.left>=-1&&el.scrollWidth<=el.clientWidth+1}),true,'contact card fits the viewport');
  }
  async function check(name,role,active,device,profileAccess=true){
    const mobile=!!device;
    const ctx=await browser.newContext(mobile?{viewport:device.size,isMobile:true,hasTouch:true,userAgent:device.ua}: {viewport:{width:1440,height:900}});
    try{
      const stub=fixture.replace("role:'owner',active:true","role:"+JSON.stringify(role)+",active:"+active).replace("sections:[]}],vendor_order_queue","sections:"+JSON.stringify(profileAccess?['organization_profile','kitchen','systemAdministration']:['kitchen','systemAdministration'])+"}],vendor_order_queue").replace("name==='current_app_role'?'owner'","name==='current_app_role'?"+JSON.stringify(role));
      await ctx.route('**/*',async r=>{
        const u=r.request().url();
        if(u.startsWith(new URL(url).origin+'/'))return r.continue();
        if(u.includes('supabase-js'))return r.fulfill({body:stub,contentType:'text/javascript'});
        if(u.startsWith('https://api.open-meteo.com/v1/forecast'))return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(Array.from({length:2},()=>({current:{temperature_2m:33,apparent_temperature:26,weather_code:0,is_day:1,wind_speed_10m:5},daily:{temperature_2m_max:[42],temperature_2m_min:[27],precipitation_probability_max:[2]}}))) });
        return r.fulfill({body:r.request().resourceType()==='stylesheet'?'':'{}',contentType:r.request().resourceType()==='stylesheet'?'text/css':'application/json'});
      });
      const page=await ctx.newPage();
      const errors=[],alerts=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{alerts.push(d.message());await d.accept()});
      await page.goto(url,{waitUntil:'domcontentloaded'});
      const target=mobile?page:page.frameLocator('#appframe');
      await target.locator(active?'#permissionRoleBadge':'#permissionSignout').waitFor({state:'attached',timeout:20000});
      if(active){
        const bsd=target.locator('header #dashboardBsd');await bsd.waitFor({state:'visible',timeout:15000});
        assert.equal(await bsd.textContent(),'בס״ד');
        assert.equal(await bsd.count(),1);
        assert.equal(await bsd.evaluate(el=>{const a=el.getBoundingClientRect(),header=document.querySelector('header'),b=header.getBoundingClientRect(),heading=header.querySelector('h2'),h=heading.getBoundingClientRect();return a.right<=b.right&&a.top>=b.top&&a.left>=h.right-parseFloat(getComputedStyle(heading).paddingRight||'0')-1&&a.top<b.top+40}),true,'BSD fits in the top-right without overlapping the wordmark');
        const date=target.locator('#dashboardJewishDate');await date.waitFor({state:'visible',timeout:15000});
        const text=await date.textContent();assert.match(text,/[א-ת].*ה׳[א-ת״]+$/);
        assert.equal(await date.evaluate(el=>getComputedStyle(el).fontSize),'20px');
        assert.equal(await date.evaluate(el=>getComputedStyle(el).color),'rgb(249, 232, 203)');
        assert.ok((await target.locator('#dashboardGregorianClock').textContent()).match(/\d:\d{2}/));
        assert.equal(await date.evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('header').getBoundingClientRect();return a.bottom<=b.bottom+1&&a.right<=b.right+1&&a.left>=b.left-1}),true,'Hebrew date fits in the header');
      }
      if(active){
        const edit=target.locator('#editOrgProfile');
        const lang=target.locator('#accountActions #userLanguageSelect');
        await lang.waitFor({state:'visible'});
        assert.equal(await target.locator('#userLanguageSelect').count(),1);
        assert.equal(await target.locator('#userLanguageBox,#languageLabel,#profile #userLanguageSelect').count(),0);
        assert.equal(await lang.evaluate(s=>s.previousElementSibling?.id==='permissionRoleBadge'&&s.nextElementSibling?.id==='editOrgProfile'),true,'language selector between role badge and Edit Profile');
        assert.equal(await lang.evaluate(s=>{const r=s.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1}),true,'language selector fits account bar');
        assert.equal(await target.locator('#profile #editOrgProfile,#ma26EditProfile').count(),0,'old profile edit buttons removed');
        const allowed=role==='owner'||(role==='editor'&&profileAccess);
        if(allowed){
          await edit.waitFor({state:'visible',timeout:15000});
          assert.equal(await edit.evaluate(b=>b.previousElementSibling?.id==='userLanguageSelect'&&b.nextElementSibling?.id==='signout'),true,'Edit Profile between language and Sign Out');
          assert.equal(await edit.evaluate(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1}),true,'button fits in account bar');
        }else{await edit.waitFor({state:'hidden'});}
      }
      if(role==='owner'&&active){
        const admin=target.locator('nav .tab[data-tab="systemAdministration"]');
        await target.locator('#systemAdministration #maAppBrandSettings').waitFor({state:'attached'});
        await target.locator('#systemAdministration #usersPermissionsCard').waitFor({state:'attached'});
        await target.locator('#systemAdministration #maDeviceCheckCard').waitFor({state:'attached'});
        // Desktop and mobile menus both keep the admin tab last, even after delayed nav rearrangement.
        await page.waitForTimeout(1800);
        assert.equal(await admin.count(),1);assert.equal(await admin.evaluate(b=>b===b.parentElement.lastElementChild),true);
        assert.equal(await target.locator('#profile #maDeviceCheckCard,#profile #maAppBrandSettings,#profile #usersPermissionsCard').count(),0);
        if(mobile)await target.locator('#maMobileMenuToggle').click();
        await admin.click();
        assert.equal(await target.locator('#systemAdministration').evaluate(s=>s.classList.contains('active')),true);
        assert.equal(await target.locator('#systemAdministration #permissionUsersList').isVisible(),true);
        await target.locator('#maDeviceCheckOpen').click();
        await target.locator('#maDeviceCheckDialog[open]').waitFor({state:'visible'});
        await target.locator('#maDeviceCheckDialog [data-close]').click();
        await target.locator('#maDeviceCheckDialog').waitFor({state:'detached'});
        assert.equal(await target.locator('#systemAdministration').evaluate(s=>s.classList.contains('active')),true,'admin should remain active after diagnostics');
        await target.locator('#maBrandEdit').click();
        try{await target.locator('#maBrandModal.show').waitFor({state:'visible',timeout:5000});}catch(err){console.error(name,'branding debug',JSON.stringify({alerts,errors,state:await target.locator('#app').evaluate(()=>({active:document.querySelector('main .section.active')?.id,modal:!!document.querySelector('#maBrandModal'),card:!!document.querySelector('#maBrandEdit'),reads:window.__reads?.filter(x=>x==='app_branding').length}))}));throw err;}
        await target.locator('#maBrandModal [data-close]').click();
        await target.locator('#addPermissionUser').click();
        await target.locator('#inviteUserModal.show').waitFor({state:'visible'});
        await target.locator('#inviteClose').click();
        await target.locator('#editOrgProfile').click();
        await target.locator('#orgProfileModal.show').waitFor({state:'visible'});
        assert.equal(await target.locator('#orgName').inputValue(),'MASORAS AVOS');
        assert.equal(await target.locator('#orgPhoneExt').inputValue(),'123');
        await target.locator('#orgProfileCancel').click();
        assert.equal(await target.locator('#systemAdministration').evaluate(s=>s.classList.contains('active')),true,'editor opens from the current tab');
        assert.equal(await target.locator('#app').evaluate(()=>window.__writes.length),0);
        if(mobile)await target.locator('#maMobileMenuToggle').click();
        await target.locator('nav .tab[data-tab="profile"]').click();
        assert.equal(await target.locator('#profile').evaluate(s=>s.classList.contains('active')),true);
        assert.equal(await target.locator('#systemAdministration').isVisible(),false);
        await checkContactCard(target,'123');
        const weather=target.locator('#maWeatherWidget');
        await weather.waitFor({state:'visible',timeout:15000});
        if(await weather.locator('.ma-weather-card').count()===0){await weather.locator('#maWeatherRefresh').click({timeout:15000});}
        try{await weather.locator('.ma-weather-card').first().waitFor({state:'visible',timeout:15000});}catch(e){console.error(name,'weather debug',JSON.stringify({text:await weather.innerText(),errors,alerts}));throw e;}
        assert.equal(await weather.locator('.ma-weather-card').count(),2);
        const yaker=weather.locator('#maYakerWeatherLink');
        assert.equal(await yaker.getAttribute('href'),'https://yakersweather.sites.tab.bot/');
        assert.match(await yaker.textContent(),/By Yaker Biegeleisen, Weather Expert/);
        assert.equal(await yaker.evaluate(el=>getComputedStyle(el).fontSize),'11px');
        assert.equal(await yaker.evaluate(el=>{const r=el.getBoundingClientRect();return r.right<=innerWidth+1&&r.left>=-1}),true,'weather link fits viewport');
        const credits=weather.locator('.ma-weather-data-credits');
        assert.equal(await credits.evaluate(el=>el.open),false);
        await credits.locator('summary').click();
        await credits.locator('a[href="https://open-meteo.com/"]').waitFor({state:'visible',timeout:5000});
        assert.equal(await credits.evaluate(el=>el.open),true);
        assert.equal(await credits.locator('a[href="https://open-meteo.com/en/license"]').isVisible(),true);
        await credits.locator('summary').click();
        await credits.locator('a[href="https://open-meteo.com/"]').waitFor({state:'hidden',timeout:5000});
        assert.equal(await target.locator('#accountActions #userLanguageSelect').count(),1);
        if(!mobile){
          const language=target.locator('#userLanguageSelect');
          await language.selectOption('es');await target.locator('html[lang="es"]').waitFor({state:'attached'});
          await language.selectOption('en');await target.locator('html[lang="en"]').waitFor({state:'attached'});
          assert.deepEqual(await language.evaluate(()=>window.__languageChanges),['es','en']);
        }
        if(!mobile){
          // Saving through the relocated editor writes only to the mocked organization profile.
          await target.locator('#editOrgProfile').click();await target.locator('#orgProfileModal.show').waitFor({state:'visible'});
          await target.locator('#orgPhoneExt').fill('456');await target.locator('#orgProfileForm button.primary').click();
          await target.locator('#orgProfileModal').waitFor({state:'hidden'});
          const writes=await target.locator('#app').evaluate(()=>window.__writes.filter(x=>x.table==='organization_profile'));
          assert.equal(writes.length,1);assert.equal(writes[0].patch.phone_ext,'456');
          await target.locator('#orgProfileView .phone-ext-display').filter({hasText:'456'}).waitFor({state:'visible'});
          await checkContactCard(target,'456');
          await target.locator('#editOrgProfile').click();await target.locator('#orgProfileModal.show').waitFor({state:'visible'});
          assert.equal(await target.locator('#orgPhoneExt').inputValue(),'456');await target.locator('#orgProfileCancel').click();
        }
      } else {
        await page.waitForTimeout(2000);
        assert.equal(await target.locator('nav .tab[data-tab="systemAdministration"],#systemAdministration,#maDeviceCheckCard,#maAppBrandSettings,#usersPermissionsCard').count(),0);
      }
      console.log('PASS',name);
    }finally{await ctx.close()}
  }
  const phone={size:{width:440,height:956},ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'};
  const ipad={size:{width:820,height:1180},ua:'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'};
  try{
    await check('desktop owner','owner',true);
    await check('iPhone owner','owner',true,phone);
    await check('iPad owner','owner',true,ipad);
    await check('viewer with Organization Profile access','viewer',true,phone);
    await check('editor with Organization Profile access','editor',true);
    await check('editor without Organization Profile access','editor',true,undefined,false);
    await check('inactive owner','owner',false);
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
