const {chromium,webkit}=require('playwright'),assert=require('assert');
(async()=>{
 const browserType=process.env.MA_BROWSER==='webkit'?webkit:chromium;
 const browser=await browserType.launch({headless:true,...(browserType===chromium?{args:['--no-sandbox']}: {})});
 try {
  const page=await browser.newPage({viewport:{width:440,height:950},isMobile:true,hasTouch:true});
  await page.goto('http://127.0.0.1:8765/studio/index.html');
  // Real ONNX inference in a dedicated browser worker, using the checked model bytes.
  const v=await page.evaluate(async()=>{
   let canvas=document.createElement('canvas');canvas.width=320;canvas.height=320;let x=canvas.getContext('2d');
   const bg=x.createLinearGradient(0,0,320,320);bg.addColorStop(0,'#aea99e');bg.addColorStop(1,'#776f66');x.fillStyle=bg;x.fillRect(0,0,320,320);
   x.fillStyle='#818c7e';x.fillRect(0,230,320,90);x.fillStyle='#c54b37';x.fillRect(90,50,140,220);x.fillStyle='#fdf8df';x.fillRect(95,110,130,93);x.fillStyle='#42291a';x.font='bold 20px sans-serif';x.textAlign='center';x.fillText('PRODUCT',160,143);x.font='16px sans-serif';x.fillText('OAT CEREAL',160,176);
   const rgba=x.getImageData(0,0,320,320).data;
   return await new Promise((resolve,reject)=>{
     const w=new Worker('./photo-studio-worker.js');let timer=setTimeout(()=>{w.terminate();reject(Error('Real background model timed out'));},90000);
     w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message))};
     w.onmessage=e=>{clearTimeout(timer);w.terminate();if(e.data.error)return reject(Error(e.data.error));const mask=e.data.mask;let min=255,max=0,foreground=0;for(const a of mask){min=Math.min(min,a);max=Math.max(max,a);if(a>110)foreground++}resolve({length:mask.length,min,max,foreground});};
     w.postMessage({id:1,rgba},[rgba.buffer]);
   });
  });
  console.log('REAL ONNX mask',browserType.name(),v);assert.equal(v.length,102400);assert.equal(v.max,255);assert.equal(v.min,0);assert.ok(v.foreground>1000&&v.foreground<100000);
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
