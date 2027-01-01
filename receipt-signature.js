/* Optional handwritten acknowledgements. No local storage, public storage, or automatic signing. */
(()=>{
  'use strict';
  if(window.maReceiptSignature)return;
  const limit=250000;
  const style=document.createElement('style');
  // Only new signature controls; no changes to the existing layout or PDF templates.
  style.textContent='.ma-signature{border:1px solid #d9dee7;border-radius:10px;padding:10px;margin:12px 0;background:#fafbfd}.view-only-mode [data-signature-editor]{display:none!important}.ma-signature summary{color:#1f4e78;font-weight:700;cursor:pointer}.ma-signature canvas{display:block;width:min(100%,600px);height:auto;aspect-ratio:3/1;touch-action:none;background:white;border:1px solid #8b9bad;border-radius:8px;margin:8px 0}.ma-signature label{display:block;margin:7px 0}.ma-signature-output{max-width:min(100%,450px);display:block;margin-top:8px;border:1px solid #d9dee7;border-radius:8px;background:white}.ma-signature-status{margin-top:8px;font-size:13px;color:#475569}';
  document.head.append(style);
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
  const button=(label,action)=>{const b=el('button',label);b.type='button';b.onclick=action;return b};
  function pad({title='Optional signature',acknowledgement='I acknowledge the recorded delivery.',name='',standalone=false}={}){
    const root=el('details');root.className='ma-signature';root.dataset.signatureEditor='1';root.append(el('summary',title));
    const desc=el('p',acknowledgement);desc.className='muted';root.append(desc);
    const label=el('label','Signer’s full name');const input=el('input');input.type='text';input.maxLength=100;input.autocomplete='off';input.value=name;label.append(input);root.append(label);
    const c=el('canvas');c.width=900;c.height=300;c.setAttribute('aria-label','Handwritten signature area. Sign with finger, stylus or mouse.');root.append(c);
    const ctx=c.getContext('2d');let pointer=null,drawn=false,last=null;
    function reset(){ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.strokeStyle='#17324e';ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';pointer=null;last=null;drawn=false;}
    reset();
    const point=e=>{const r=c.getBoundingClientRect();return {x:(e.clientX-r.left)*c.width/r.width,y:(e.clientY-r.top)*c.height/r.height}};
    c.addEventListener('pointerdown',e=>{if(!ctx||input.disabled||pointer!==null||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();pointer=e.pointerId;c.setPointerCapture?.(pointer);last=point(e);ctx.beginPath();ctx.moveTo(last.x,last.y);});
    c.addEventListener('pointermove',e=>{if(pointer!==e.pointerId||input.disabled)return;e.preventDefault();const p=point(e);if(Math.hypot(p.x-last.x,p.y-last.y)>1){ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(p.x,p.y);ctx.stroke();last=p;drawn=true;}});
    function end(e){if(pointer===e.pointerId){pointer=null;last=null}}
    c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);c.addEventListener('lostpointercapture',end);
    const actions=el('div');actions.className='row';actions.append(button('Clear signature',()=>{reset();msg.textContent='Signature cleared.'}));root.append(actions);const msg=el('div');msg.className='ma-signature-status';msg.setAttribute('role','status');root.append(msg);
    function value(required=false){
      const signer=input.value.trim();
      if(!drawn){if(required||signer)throw Error('Please sign in the signature box or clear the signer name.');return null;}
      if(!signer)throw Error('Enter the signer’s full name.');
      if(pointer!==null)throw Error('Finish drawing the signature before saving.');
      const image=c.toDataURL('image/png');if(!/^data:image\/png;base64,/.test(image)||image.length>limit)throw Error('Signature could not be saved. Clear and sign again.');
      return {signed_by:signer,signature_png:image};
    }
    function clear(){input.value='';reset();msg.textContent='';root.open=false;}
    function setBusy(b){input.disabled=b;actions.querySelectorAll('button').forEach(x=>x.disabled=b);}
    if(standalone)root.open=true;
    return {root,value,clear,setBusy,message:txt=>msg.textContent=txt};
  }
  const validId=id=>typeof id==='string'&&/^[a-z0-9-]+$/i.test(id);
  function show(host,record,{label='Signature',showImage=false}={}){
    host.replaceChildren();
    const info=el('div',label+': '+record.signed_by+' · '+new Date(record.created_at).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET');host.append(info);
    if(showImage&&/^data:image\/png;base64,/.test(record.signature_png||'')){const img=el('img');img.className='ma-signature-output';img.alt=label;img.src=record.signature_png;host.append(img);}
  }
  async function hydrate(scope,type){
    if(!scope?.isConnected)return;
    const slots=[...scope.querySelectorAll('[data-receipt-signature]')].filter(x=>validId(x.dataset.receiptSignature)&&!x.dataset.signatureLoaded);
    const ids=[...new Set(slots.map(x=>x.dataset.receiptSignature))];if(!ids.length)return;
    try{
      const r=await db.from('receipt_signatures').select('receipt_id,signed_by,created_at').eq('receipt_type',type).in('receipt_id',ids);if(r.error)return;
      if(!scope.isConnected)return;
      for(const slot of slots){if(!slot.isConnected)continue;slot.dataset.signatureLoaded='1';const rec=(r.data||[]).find(x=>String(x.receipt_id)===slot.dataset.receiptSignature);if(!rec)continue;
        const b=button('View signed receipt',async()=>{if(slot.querySelector('img')){slot.replaceChildren(b);b.textContent='View signed receipt';return;}b.disabled=true;try{
          const out=await db.from('receipt_signatures').select('signed_by,created_at,signature_png').eq('receipt_type',type).eq('receipt_id',rec.receipt_id).eq('receipt_revision',0).single();if(out.error)throw out.error;show(slot,out.data,{label:'Received / signed by',showImage:true});b.textContent='Hide signature';slot.append(b)
        }catch(e){alert('Could not load signature: '+e.message)}finally{b.disabled=false}});slot.append(b);
      }
    }catch(e){console.warn('Signature history unavailable',e)}
  }
  async function sale(host,record,can,onSignedPdf){
    if(!host?.isConnected)return;
    let r;
    try{r=await db.from('receipt_signatures').select('receipt_revision,signed_by,created_at,signature_png').eq('receipt_type','sale').eq('receipt_id',String(record.id)).order('receipt_revision',{ascending:false});if(r.error)throw r.error;}
    catch(e){if(host.isConnected&&can){host.textContent='Signature capture is not available until the signature database update is installed.';host.className='muted';}return;}
    if(!host.isConnected)return;host.replaceChildren();
    const revision=Number(record.revision||0),current=(r.data||[]).find(s=>Number(s.receipt_revision)===revision);
    if(current){show(host,current,{label:'Customer signed',showImage:true});const b=button('Download signed invoice PDF',async()=>{b.disabled=true;try{const image=new Image();image.src=current.signature_png;await image.decode();onSignedPdf({...current,image});}catch(e){alert('Could not create signed PDF: '+e.message)}finally{b.disabled=false}});host.append(b);}
    else if(can){
      const p=pad({title:'Capture customer signature',acknowledgement:'I acknowledge receipt of the items recorded on invoice '+record.invoice_number+' (revision '+revision+'). This is not acknowledgment of payment.'});host.append(p.root);
      const b=button('Save customer signature',async()=>{let sig;try{sig=p.value(true)}catch(e){p.message(e.message);return;}if(!confirm('Save this customer signature to the current invoice revision? It does not change inventory or payment.'))return;
        b.disabled=true;p.setBusy(true);try{const out=await db.rpc('ma_sign_sales_invoice',{p_invoice_id:record.id,p_expected_revision:revision,p_signature:sig});if(out.error)throw out.error;await sale(host,record,can,onSignedPdf)}catch(e){p.message('Could not save signature: '+e.message)}finally{b.disabled=false;p.setBusy(false)}});
      p.root.append(b);
    }
    const previous=(r.data||[]).filter(s=>Number(s.receipt_revision)!==revision);
    if(previous.length){const details=el('details');details.className='ma-signature';details.append(el('summary','Signatures on previous invoice revisions'));for(const a of previous){const box=el('div');show(box,a,{label:'Revision '+a.receipt_revision+' · signed',showImage:true});details.append(box)}host.append(details);}
  }
  window.maReceiptSignature={pad,hydrate,sale};
})();
