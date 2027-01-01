/* On-device saliency segmentation. No user image is sent to a server.
   Model: U²-Net-p (Apache-2.0), Qin et al., Pattern Recognition 2020.
   Runtime: onnxruntime-web 1.20.1 (MIT). See PHOTO-STUDIO-LICENSE.md. */
'use strict';
const RUNTIME='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODEL='https://huggingface.co/edgetools/u2netp/resolve/25dee37/u2netp.onnx';
const SHA='309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
let sessionPromise;
async function load(){
  if(!sessionPromise)sessionPromise=(async()=>{
    importScripts(RUNTIME+'ort.min.js');
    ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=RUNTIME;
    const r=await fetch(MODEL,{credentials:'omit',cache:'force-cache'});if(!r.ok)throw Error('Background-removal model could not be downloaded.');
    const model=await r.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',model)),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==SHA)throw Error('Background-removal model integrity check failed.');
    return ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  })().catch(e=>{sessionPromise=null;throw e});
  return sessionPromise;
}
self.onmessage=async e=>{
  const {id,rgba}=e.data;
  try{
    if(!rgba||rgba.length!==320*320*4)throw Error('Invalid photo pixels.');
    const s=await load(),size=320*320,data=new Float32Array(size*3),mean=[.485,.456,.406],std=[.229,.224,.225];
    let max=1;for(let i=0;i<size;i++)max=Math.max(max,rgba[i*4],rgba[i*4+1],rgba[i*4+2]);
    for(let c=0;c<3;c++)for(let i=0;i<size;i++)data[c*size+i]=(rgba[i*4+c]/max-mean[c])/std[c];
    const outs=await s.run({[s.inputNames[0]]:new ort.Tensor('float32',data,[1,3,320,320])},[s.outputNames[0]]),scores=outs[s.outputNames[0]].data;
    let min=Infinity,high=-Infinity;for(const v of scores){if(!Number.isFinite(v))throw Error('Invalid model output.');min=Math.min(min,v);high=Math.max(high,v)}
    if(scores.length!==size||high-min<.015)throw Error('Could not confidently isolate the product. Try a photo with a simpler background.');
    const mask=new Uint8ClampedArray(size);for(let i=0;i<size;i++)mask[i]=255*(scores[i]-min)/(high-min);
    self.postMessage({id,mask},[mask.buffer]);
  }catch(err){self.postMessage({id,error:err?.message||'Could not clean the background.'});}
};
