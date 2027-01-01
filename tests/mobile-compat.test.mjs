import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const bootstrap=read('mobile-compat.js');
const index=read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const app=read('app.html');
function simulated({ua='desktop',platform='Linux',points=0,coarse=false}={}){
  const mods=[],listeners=[];
  const document={
    documentElement:{classList:{add:x=>mods.push(x)}},
    querySelector:s=>null,querySelectorAll:()=>[],
    createElement:t=>({tag:t}),
    head:{append:node=>mods.push(node)},addEventListener:(...args)=>listeners.push(args)
  };
  const window={addEventListener:(...args)=>listeners.push(args)};
  const context={window,document,navigator:{userAgent:ua,platform,maxTouchPoints:points},
    matchMedia:()=>({matches:coarse}),URL,File,console,setTimeout,clearTimeout};
  return {context,mods,listeners,window};
}
test('desktop bootstrap has no visual or event side effects',()=>{
  const s=simulated();vm.runInNewContext(bootstrap,s.context);
  assert.equal(s.mods.length,0);assert.equal(s.listeners.length,0);assert.equal(s.window.maMobileCompat,undefined);
});
test('Windows touchscreen desktop retains original layout',()=>{
  const s=simulated({ua:'Mozilla/5.0 (Windows NT 10.0)',platform:'Win32',points:5,coarse:true});vm.runInNewContext(bootstrap,s.context);assert.equal(s.mods.length,0);
});
for(const [name,device] of [
  ['iPhone 17 Pro Max',{ua:'iPhone',platform:'iPhone',points:5,coarse:true}],
  ['iPad 10th gen with desktop UA',{ua:'Macintosh',platform:'MacIntel',points:5,coarse:false}],
  ['iPad classic UA',{ua:'iPad',platform:'iPad',points:5,coarse:true}],
  ['Android touch phone',{ua:'Android',points:5,coarse:true}]
]) test(name+' loads only mobile stylesheet and supports orientation-independent detection',()=>{
  const s=simulated(device);vm.runInNewContext(bootstrap,s.context);
  assert.equal(s.mods[0],'ma-mobile');assert.match(s.mods[1].href,/mobile-compat\.css/);
  assert.equal(typeof s.window.maMobileCompat.preparePhoto,'function');
});
test('mobile opens top-level app and preserves sign-in callback query/hash',()=>{
  const s=simulated({ua:'iPhone',points:5,coarse:true});let dest;
  s.context.location={href:'https://example.com/MASORAS-AVOS/?redirect=1#access_token=TEST',search:'?redirect=1',hash:'#access_token=TEST',replace:v=>dest=v};
  vm.runInNewContext(index,s.context);
  const u=new URL(dest);assert.equal(u.pathname,'/MASORAS-AVOS/app.html');assert.equal(u.searchParams.get('redirect'),'1');assert.equal(u.hash,'#access_token=TEST');
});
test('desktop remains on existing iframe route',()=>{
  const s=simulated();let redirect=false;s.context.location={replace:()=>redirect=true};
  vm.runInNewContext(index,s.context);assert.equal(redirect,false);assert.match(read('index.html'),/<iframe id="appframe" src="app\.html\?build=.*?" title="Masoras Avos" allow="camera"/);
});
test('standard photos are not recompressed; unsupported format conversion reports a readable error',async()=>{
  const s=simulated({ua:'iPhone',points:5,coarse:true});vm.runInNewContext(bootstrap,s.context);
  const file=new File(['abc'],'label.jpg',{type:'image/jpeg'});assert.equal(await s.window.maMobileCompat.preparePhoto(file),file);
  await assert.rejects(s.window.maMobileCompat.preparePhoto(new File(['abc'],'bad.txt',{type:'text/plain'})),/Choose a product image/);
});
test('all existing inventory photo slots and shared save path remain present',()=>{
  for(const key of ['image_url','case_photo_url','item_photo_url','label_photo_url','finished_photo_url'])assert.match(app,new RegExp(key));
  assert.match(app,/storage\.from\('product-images'\)\.upload/);assert.match(app,/from\('inventory_items'\)\.update\(p\)/);
  assert.match(app,/postgres_changes.*inventory_items/);assert.match(app,/guardQty/);assert.match(app,/quick-stock\.js/);
});
test('scan requires confirmation and invoice barcode exposes reviewed references without auto-saving',()=>{
  const scan=read('product-barcode-scanner.js'),inv=read('invoice-document-scanner.js');
  assert.match(scan,/decodeFromStream\(camera,video/);assert.match(scan,/Use barcode/);assert.match(scan,/decodePhoto/);
  for(const key of ['data-scan-barcode','data-read-barcode','data-invoice-barcode','data-barcode-invoice','data-barcode-po','data-apply'])assert.ok(inv.includes(key));
  assert.match(inv,/Verify the value against the invoice/);
  assert.doesNotMatch(bootstrap,/db\.from|db\.rpc|db\.storage|localStorage\.setItem/);
});
test('all mobile CSS selectors are scoped to mobile screen, not print or desktop',()=>{
  const css=read('mobile-compat.css').replace(/\/\*[\s\S]*?\*\//g,'');assert.ok(css.includes('@media screen'));assert.ok(!css.includes('@media print'));
  const selectors=[...css.matchAll(/(?:^|\}|\n)\s*([^{}]+?)\{/g)].map(m=>m[1].trim()).filter(x=>!x.startsWith('@media'));
  for(const selector of selectors)assert.ok(selector.startsWith('html.ma-mobile'),selector);
});
test('new signature functions are optional and preserve unsigned inventory operations',()=>{
  const direct=read('direct-receiving.js'),po=read('po-receiving.js'),sale=read('ma-sales-invoices.js');
  assert.match(direct,/signature\?'record_signed_direct_delivery':'record_direct_inventory_delivery'/);
  assert.match(po,/signature\?'record_signed_po_delivery':'record_purchase_order_delivery_weight'/);
  assert.match(sale,/maReceiptSignature\.sale/);
  assert.match(read('receipt-signatures-v31.sql'),/alter table public.receipt_signatures enable row level security/);
  assert.match(read('receipt-signatures-v31.sql'),/p_expected_revision/);
  assert.doesNotMatch(read('receipt-signatures-v31.sql'),/security definer|drop table|truncate table/i);
  assert.match(read('po-pdf.js'),/if\(d.invoice&&d.customerSignature\?\.image\)/);
});
