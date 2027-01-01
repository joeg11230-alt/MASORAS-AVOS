const {chromium,webkit}=require('playwright'),fs=require('fs'),assert=require('assert'),path=require('path');
const fixture=fs.readFileSync(path.join(__dirname,'mobile-fixture.js'),'utf8');
const imagePath=path.join(process.env.RUNNER_TEMP||'/tmp','ma-test-photo.bmp');
(async()=>{
const browserType=process.env.MA_BROWSER==='webkit'?webkit:chromium;
const browser=await browserType.launch({headless:true,...(process.env.MA_CHROMIUM_PATH&&browserType===chromium?{executablePath:process.env.MA_CHROMIUM_PATH}:{}),...(browserType===chromium?{args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}: {})});
const results=[];
async function run(name,viewport,mobile,version='repo',deep=false){
 const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,userAgent:mobile&&name.startsWith('ipad')?'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1':mobile?'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/146.0.0.0 Safari/537.36',...(browserType===chromium?{permissions:['camera']}: {})});
 await ctx.addInitScript(()=>{const NativeWorker=window.Worker;window.Worker=class extends NativeWorker{constructor(url,options){if(String(url).includes('photo-studio-worker.js')){const source='self.onmessage=e=>{const mask=new Uint8ClampedArray(320*320);for(let y=48;y<272;y++)for(let x=90;x<230;x++)mask[y*320+x]=255;self.postMessage({id:e.data.id,mask},[mask.buffer])}';const u=URL.createObjectURL(new Blob([source],{type:'application/javascript'}));super(u,options);return;}super(url,options);}};});
 await ctx.route('**/*',async r=>{let u=r.request().url();if(u.includes('127.0.0.1'))return r.continue();if(u.includes('supabase-js'))return r.fulfill({body:fixture,contentType:'text/javascript'});if(u.includes('zxing-browser'))return r.fulfill({body:"window.ZXingBrowser={BrowserMultiFormatReader:class{async decodeFromStream(s,v,cb){const c={stop(){s.getTracks().forEach(t=>t.stop())}};setTimeout(()=>cb({getText:()=> 'INV-12345'},null,c),50);return c}async decodeFromImageUrl(){return {getText:()=> 'INV-12345'}}}}",contentType:'text/javascript'});if(u.includes('tesseract.min.js'))return r.fulfill({body:"window.Tesseract={createWorker:async()=>({recognize:async()=>({data:{text:'Invoice # INV-12345\\nInvoice total: 18.00'}}),terminate:async()=>{}})}",contentType:'text/javascript'});if(r.request().resourceType()==='stylesheet')return r.fulfill({body:'',contentType:'text/css'});return r.fulfill({body:'{}',contentType:'application/json'})});
 const page=await ctx.newPage(),errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('dialog',d=>d.accept());await page.goto('http://127.0.0.1:8765/'+version+'/index.html',{waitUntil:'domcontentloaded'});
 let frame=mobile?page:page.frameLocator('#appframe');await frame.locator('nav .tab[data-tab="profile"]').waitFor({state:'attached',timeout:20000});
 const target=mobile?page:page.frames().find(f=>f.url().includes('/app.html'));
 await target.waitForTimeout(1900);
 const authState=await target.evaluate(()=>({hidden:document.querySelector('#app')?.hidden,auth:document.querySelector('#auth')?.hidden,active:document.querySelector('main .section.active')?.id,reads:window.__reads?.length,role:document.querySelector('#permissionRoleBadge')?.textContent,nav:document.querySelector('nav')?.children.length}));
 console.log('PAGE',name,JSON.stringify(authState),'errors:',errs.slice(0,4));
 assert.equal(authState.hidden,false,'mock login should show app');assert.ok(authState.reads>0,'fixture should load data');
 await target.evaluate(()=>document.querySelector('nav .tab[data-tab="profile"]')?.click());await target.waitForTimeout(100);
 const state=await target.evaluate(()=>({mobile:document.documentElement.classList.contains('ma-mobile'),nav:document.querySelector('#app > nav').getBoundingClientRect().width,viewport:innerWidth,body:document.body.scrollWidth,header:document.querySelector('body>header').getBoundingClientRect().height,main:document.querySelector('main').getBoundingClientRect().width,navButtons:[...document.querySelectorAll('nav .tab')].filter(b=>!b.hidden&&b.style.display!=='none').map(b=>({name:b.textContent,section:b.dataset.tab}))}));
 assert.equal(state.mobile,mobile,'mobile bootstrap'); if(mobile)assert.equal(page.url().includes('app.html'),true);
 if(version==='repo'){
 await target.waitForFunction(()=>document.querySelector('#maAppName')?.textContent==='Masoras Avos Central'&&!!document.querySelector('#systemAdministration #maAppBrandSettings')&&!!document.querySelector('#systemAdministration #usersPermissionsCard')&&!!document.querySelector('#systemAdministration #maDeviceCheckCard'));
 assert.equal(await target.locator('#profile #maDeviceCheckCard,#profile #maAppBrandSettings,#profile #usersPermissionsCard').count(),0);
 assert.equal(await target.locator('nav .tab[data-tab="systemAdministration"]').count(),1);
 assert.equal(await target.evaluate(()=>document.querySelector('#app > nav').lastElementChild?.dataset.tab),'systemAdministration');
 assert.equal(await target.locator('#maAppTagline').textContent(),'One Platform. Complete Control.');
 assert.equal(await page.title(),'MA Central');
 assert.ok((await target.locator('link[rel="apple-touch-icon"]').getAttribute('href')).includes('ma-central-script-touch.png'));
 assert.ok((await target.locator('[data-ma-login-icon]').getAttribute('src')).includes('ma-central-icon-512.png'));
 const defaultManifest=await target.evaluate(async()=>fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json()));
 assert.equal(defaultManifest.name,'MA Central');assert.deepEqual(defaultManifest.icons.map(i=>i.src),['ma-central-script-192.png','ma-central-script-512.png']);
 assert.equal(await target.locator('#maAppName').getAttribute('aria-label'),'MA Central — Masoras Avos Central');
 assert.deepEqual(await target.locator('#maAppName .ma-word-initial').allTextContents(),['M','A']);
 assert.deepEqual(await target.locator('#maAppName .ma-word-tail').allTextContents(),['asoras','vos']);
 await target.evaluate(()=>document.fonts.ready);
 assert.equal(await target.evaluate(()=>document.fonts.check('800 20px Outfit')&&document.fonts.check('600 18px "Dancing Script"')),true);
 const year=await target.evaluate(()=>Math.max(2027,new Date().getFullYear()).toString());
 assert.ok((await target.locator('#profile .masorasCopyrightBrand').first().textContent()).includes(year));
 assert.ok((await target.locator('#profile .masoras-powered-brand').first().textContent()).includes(year));
 const header=await target.evaluate(()=>{const r=document.querySelector('#maAppTagline').getBoundingClientRect(),g=document.querySelector('#dashboardGreetingWrap').getBoundingClientRect();return [r.bottom,g.top]});
 assert.ok(header[0]<=header[1]+1,'tagline and greeting overlap '+header);
 }
 const pages=[];
 if(mobile){await target.locator('#maMobileMenuToggle').click();assert.equal(await target.locator('#maMobileMenuToggle').getAttribute('aria-expanded'),'true');await target.locator('#app > nav .tab:not([hidden])').filter({hasText:'Organization Profile'}).first().click();assert.equal(await target.locator('#maMobileMenuToggle').getAttribute('aria-expanded'),'false');}

 for(const nav of state.navButtons){await target.evaluate(section=>document.querySelector('nav .tab[data-tab="'+section+'"]')?.click(),nav.section);await target.waitForTimeout(125);
 const measure=await target.evaluate(()=>({active:document.querySelector('main .section.active')?.id,width:document.documentElement.scrollWidth,viewport:innerWidth,overflow:[...document.querySelectorAll('main .section.active *')].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().right>innerWidth+5&&!el.closest('table,.mf-month,.menu-month')&&getComputedStyle(el).position!=='fixed').slice(0,8).map(e=>e.id||e.className||e.tagName)}));
 pages.push({section:nav.section,...measure});
 if(mobile&&measure.width>measure.viewport+4)console.log('OVERFLOW',name,nav.section,measure);
 }
 if(mobile&&deep){
 await target.evaluate(()=>document.querySelector('nav .tab[data-tab="kitchenHub"]').click());await target.evaluate(()=>{const a=[...document.querySelectorAll('#kitchenSubTabs button')].find(b=>/inventory/i.test(b.textContent));a?.click()});await target.waitForTimeout(300);
 // Existing inventory module may be activated through the kitchen tab; use the same openItem editor.
 await target.evaluate(()=>openItem(1));await target.locator('#modal.show').waitFor();
 assert.equal(await target.locator('#modal .ma-mobile-photo-pickers').count(),5);
 await target.locator('#pic').setInputFiles(imagePath);
 await target.locator('#maPhotoStudioDialog [data-approve]').waitFor({state:'visible'});await target.waitForFunction(()=>!document.querySelector('#maPhotoStudioDialog [data-approve]')?.disabled);
 await target.locator('#maPhotoStudioDialog [data-color]').selectOption('#f0f2f4');await target.waitForFunction(()=>!document.querySelector('#maPhotoStudioDialog [data-approve]')?.disabled);
 await target.locator('#maPhotoStudioDialog [data-approve]').click();await target.waitForFunction(()=>document.querySelector('#photoPreviewWrap img')?.complete&&!!document.querySelector('#photoPreviewWrap img')?.naturalWidth);
 assert.equal(await target.evaluate(()=>imageFile.type),'image/jpeg');assert.match(await target.evaluate(()=>imageFile.name),/-studio.jpg$/);assert.equal(await target.evaluate(()=>__writes.length),0);assert.equal(await target.evaluate(()=>productFormDirty),true);
 await target.locator('#extraPhotoDisclosure summary').click();await target.locator('[data-extra-photo="case_photo_url"] input').setInputFiles(imagePath);await target.waitForFunction(()=>extraPhotoState.get('case_photo_url').file?.type==='image/jpeg');
 // Product barcode scanner manually entered and mock live decode. No data writes.
 await target.locator('#scan').click();await target.locator('dialog[open] [data-code]').fill('012345678905');await target.locator('dialog[open] [data-use]').click();assert.equal(await target.locator('#barcode').inputValue(),'012345678905');
 if(browserType===chromium){await target.locator('#scan').click();await target.locator('dialog[open] [data-camera]').click();await target.waitForFunction(()=>document.querySelector('dialog[open] [data-code]')?.value==='INV-12345');await target.locator('dialog[open] [data-cancel]').click();}
 // Invoice OCR and barcode assignment through the existing invoice scanner.
 await target.evaluate(()=>{window.__invoice=maInvoiceScanner.open({mode:'invoice'});});
 await target.locator('[data-scan-barcode]').click();await target.locator('dialog[open] [data-code]').fill('INV-12345');await target.locator('dialog[open] [data-use]').click();await target.locator('[data-barcode-invoice]').click();assert.equal(await target.locator('[data-number]').inputValue(),'INV-12345');await target.locator('dialog[open] [data-apply]').click();assert.equal(await target.evaluate(async()=> (await window.__invoice).invoice),'INV-12345');
 await target.locator('#cancel').click();
 // Finger or mouse signing, no network write. Reject unsigned and accept drawn signature.
 await target.evaluate(()=>{window.__pad=maReceiptSignature.pad({title:'Test signature',standalone:true});document.body.append(__pad.root)});
 await target.locator('[data-signature-editor] summary').last().scrollIntoViewIfNeeded();
 const pad=target.locator('[data-signature-editor]').last();await pad.locator('input').fill('Test Signer');
 const canvas=pad.locator('canvas');await canvas.scrollIntoViewIfNeeded();const rect=await canvas.boundingBox();
 await page.mouse.move(rect.x+rect.width*.15,rect.y+rect.height*.4);await page.mouse.down();await page.mouse.move(rect.x+rect.width*.6,rect.y+rect.height*.65,{steps:8});await page.mouse.up();
 assert.equal(await target.evaluate(()=>__pad.value(true).signed_by),'Test Signer');
 assert.equal(await target.evaluate(()=>__pad.value(true).signature_png.startsWith('data:image/png;base64,')),true);
 await target.evaluate(()=>__pad.root.remove());
 assert.equal(await target.evaluate(()=>__writes.length),0);
 assert.match(await target.evaluate(()=>maPhotoStudio.saveOriginal(imageFile,'Kitchen')),/^kitchen\//);
 assert.equal(await target.evaluate(()=>__writes.at(-1).bucket),'product-photo-originals');
 await target.locator('#maMobileMenuToggle').click();await target.locator('nav .tab[data-tab="systemAdministration"]').click();
 assert.equal(await target.locator('#maMobileCurrent').textContent(),'Menu · ⚙ System Administration');
 const beforeCheck=await target.evaluate(()=>__writes.length);
 await target.locator('#maDeviceCheckOpen').click();await target.locator('#maDeviceCheckDialog [data-file]').setInputFiles(imagePath);
 await target.waitForFunction(()=>document.querySelector('#maDeviceCheckDialog [data-photo-status]')?.textContent.startsWith('PASS'));
 await target.locator('#maDeviceCheckDialog [data-product]').click();
 await target.locator('dialog[open] [data-photo]').setInputFiles(imagePath);
 await target.waitForFunction(()=>document.querySelector('dialog[open] [data-code]')?.value==='INV-12345');
 await target.locator('dialog[open] [data-use]').click();await target.waitForFunction(()=>document.querySelector('#maDeviceCheckDialog [data-product-status]')?.textContent.includes('Barcode photo read'));
 await target.locator('#maDeviceCheckDialog [data-close]').click();
 assert.equal(await target.evaluate(()=>__writes.length),beforeCheck,'diagnostics must not save records');
 }
 if(!mobile){await target.evaluate(()=>document.querySelector('nav .tab[data-tab="profile"]')?.click());await target.waitForTimeout(100);state.desktopBoxes=await target.evaluate(()=>['body > header','nav','main.wrap','.ma26-hero','.ma26-depts','.ma26-ops'].map(sel=>{const r=document.querySelector(sel)?.getBoundingClientRect();return r?[sel,r.x,r.y,r.width,r.height]:[sel,null]}));}
 if(version==='repo'&&!mobile){
 await target.locator('nav .tab[data-tab="systemAdministration"]').click();
 await target.locator('#maBrandEdit').click();
 await target.locator('#maBrandForm [name=app_name]').fill('MA Central Test');
 await target.locator('#maBrandForm [name=tagline]').fill('Test tagline');
 await target.locator('#maBrandForm [data-logo]').setInputFiles(path.join(__dirname,'../ma-central-touch-icon.png'));
 await target.waitForFunction(()=>document.querySelector('#maBrandForm [data-preview]')?.src.startsWith('data:image/'));
 await target.locator('#maBrandForm [type=submit]').click();
 await target.waitForFunction(()=>document.querySelector('#maAppName')?.textContent==='MA Central Test');
 assert.equal(await page.title(),'MA Central Test');assert.equal(await target.locator('#maAppTagline').textContent(),'Test tagline');
 const manifest=await target.evaluate(async()=>fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json()));
 assert.equal(manifest.name,'MA Central Test');assert.equal(manifest.description,'Test tagline');assert.ok(manifest.icons[0].src.startsWith('data:image/'));
 await target.locator('#maBrandEdit').click();await target.locator('#maBrandForm [data-default]').click();await target.locator('#maBrandForm [type=submit]').click();
 await target.waitForFunction(()=>document.querySelector('#maAppName')?.textContent==='Masoras Avos Central');
 // Switch just the Home Screen icon back to the original and back to Navy, with no data migration.
 await target.locator('#maBrandEdit').click();await target.locator('#maBrandForm [data-crest]').click();
 await target.waitForFunction(()=>document.querySelector('#maBrandForm [data-message]')?.textContent.includes('Original school crest selected'));
 await target.locator('#maBrandForm [type=submit]').click();await target.waitForFunction(()=>document.querySelector('link[rel="apple-touch-icon"]')?.href.startsWith('data:image/png;base64,'));
 assert.equal(await page.title(),'MA Central');assert.equal(await target.locator('#maAppTagline').textContent(),'One Platform. Complete Control.');
 await target.locator('#maBrandEdit').click();await target.locator('#maBrandForm [data-navy]').click();await target.locator('#maBrandForm [type=submit]').click();
 await target.waitForFunction(()=>document.querySelector('link[rel="apple-touch-icon"]')?.href.includes('ma-central-script-touch.png'));
 assert.equal(await target.evaluate(()=>__writes.filter(x=>x.table==='app_branding').length),4);
 }
 results.push({name,state,pages,errs:errs.slice(0,8)});console.log('PASS',name,'tabs',pages.length,'errors',errs.slice(0,3),'desktop boxes',state.desktopBoxes);await ctx.close();
}
for (const [name,size,mobile,version,deep] of [
 ['desktop-baseline',{width:1440,height:900},false,'baseline',false],
 ['desktop-updated',{width:1440,height:900},false,'repo',false],
 ['phone-portrait',{width:440,height:956},true,'repo',true],
 ['phone-landscape',{width:956,height:440},true,'repo',false],
 ['ipad-portrait',{width:820,height:1180},true,'repo',false],
 ['ipad-landscape',{width:1180,height:820},true,'repo',false]
]){try{await run(name,size,mobile,version,deep)}catch(e){console.error('FAIL',name,e);results.push({name,error:String(e)})}}
const before=results.find(x=>x.name==='desktop-baseline'),after=results.find(x=>x.name==='desktop-updated');
if(before?.state&&after?.state)assert.deepEqual(after.state.desktopBoxes.map(x=>x[0]==='main.wrap'?x.slice(0,4):x),before.state.desktopBoxes.map(x=>x[0]==='main.wrap'?x.slice(0,4):x),'desktop geometry changed beyond the added branding settings card');
const failures=results.filter(x=>x.error||x.pages?.some(p=>x.state.mobile&&p.width>p.viewport+4));
fs.writeFileSync(path.join(process.env.RUNNER_TEMP||'/tmp','ma-test-results-'+browserType.name()+'.json'),JSON.stringify(results,null,2));
await browser.close();if(failures.length){console.error('Browser test failures or page overflow:',failures.map(x=>x.name));process.exitCode=1;}

})().catch(e=>{console.error(e);process.exit(1)});
