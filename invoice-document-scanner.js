/* Invoice and packing slip text extraction on the device, followed by explicit review. */
(()=>{
  'use strict';
  if(window.maInvoiceScanner)return;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const canonical=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const unique=a=>[...new Set(a)];
  function parse(text,products=[]){
    const invoice=text.match(/\b(?:invoice|inv\.?|delivery slip|packing slip)\s*(?:number|no\.?|#|:)\s*:?\s*([A-Z0-9][A-Z0-9/-]{1,60})/i)?.[1]||'';
    const po=text.match(/\b(?:purchase order|p\.?o\.?)\s*(?:number|no\.?|#|:)\s*:?\s*([A-Z0-9][A-Z0-9/-]{1,60})/i)?.[1]||'';
    const rawDate=text.match(/\b(?:invoice date|inv date|date)\s*:?\s*(\d{1,4}[/-]\d{1,2}[/-]\d{2,4})/i)?.[1]||'';
    let date='';if(rawDate){let [a,b,c]=rawDate.split(/[/-]/);if(a.length!==4){[a,b,c]=[c,a,b];if(a.length===2)a='20'+a}const iso=a+'-'+b.padStart(2,'0')+'-'+c.padStart(2,'0');const dt=new Date(iso+'T00:00:00Z');if(!isNaN(dt)&&dt.toISOString().slice(0,10)===iso)date=iso}
    const total=text.match(/(?:^|\n)\s*(?:grand total|invoice total|total due|amount due|total)\s*[:$ ]+([\d,]+\.\d{2})\s*$/im)?.[1]?.replace(/,/g,'')||'';
    const rows=[];
    for(const line of text.split(/\r?\n/)){
      const norm=' '+canonical(line)+' ';if(!norm.trim()||line.length>350)continue;
      const matches=products.filter(p=>[p.item,p.sku,p.barcode,p.case_barcode,p.vendor_item_description].some(x=>{const k=canonical(x);return k.length>=4&&norm.includes(' '+k+' ')}));
      if(!matches.length)continue;
      const quantity=line.match(/\b(?:qty|quantity|received|shipped)\s*[:=]?\s*(\d+(?:\.\d+)?)\b/i)?.[1]||line.match(/^\s*(\d+(?:\.\d+)?)\s+(?:CS|CASE|CASES|EA|EACH|LB|LBS|BAG|BOX|PACK|JAR|TRAY)\b/i)?.[1]||'';
      // An ordinary invoice may not label its columns. Leave unclear quantities blank.
      let price=line.match(/\b(?:unit price|price)\s*[:$ ]+(\d+(?:\.\d{1,2})?)/i)?.[1]||'';
      if(!price&&quantity){const end=line.match(/\$?([0-9,]+\.\d{2})\s+\$?([0-9,]+\.\d{2})\s*$/);if(end&&Math.abs(Number(end[1].replace(/,/g,''))*Number(quantity)-Number(end[2].replace(/,/g,'')))<0.011)price=end[1].replace(/,/g,'')}
      rows.push({line,choices:unique(matches.map(p=>String(p.id))),quantity,price});
    }
    return {invoice,po,date,total,rows};
  }
  function assignFile(input,file){if(!input||!file)return false;try{const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;return input.files.length===1}catch{return false}}
  async function extract(file,status){
    let worker=null,doc=null,preview=null;
    async function readImage(img){if(!worker){status('Loading OCR engine…');const t=await window.maProductScanner.script('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js','Tesseract');worker=await t.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text')status('Reading text '+Math.round((m.progress||0)*100)+'%…')}})}return (await worker.recognize(img)).data.text||''}
    try{
      if(file.size>15*1024*1024)throw Error('Choose a file smaller than 15 MB.');
      if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
        status('Opening PDF…');const root='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';const pdf=await import(root+'pdf.min.mjs');pdf.GlobalWorkerOptions.workerSrc=root+'pdf.worker.min.mjs';
        doc=await pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
        if(doc.numPages>10)throw Error('OCR supports up to 10 pages per scan. Split this PDF or paste text manually.');
        let parts=[];for(let i=1;i<=doc.numPages;i++){status('Reading PDF page '+i+' of '+doc.numPages+'…');const p=await doc.getPage(i),tc=await p.getTextContent();let lines=new Map();for(const it of tc.items){if(!it.str)continue;const y=Math.round(it.transform[5]/3)*3;if(!lines.has(y))lines.set(y,[]);lines.get(y).push([it.transform[4],it.str])}let text=[...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([,v])=>v.sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(' ')).join('\n');
          if(i===1||text.trim().length<50){const scale=Math.min(2.5,1800/p.getViewport({scale:1}).width),v=p.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=v.width;canvas.height=v.height;await p.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;if(i===1){const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',0.85));if(blob)preview=new File([blob],file.name.replace(/\.pdf$/i,'')+'-page1.jpg',{type:'image/jpeg'})}if(text.trim().length<50)text=await readImage(canvas)}
          parts.push(text);p.cleanup();
        }return {text:parts.join('\n'),preview,pages:doc.numPages};
      }
      // Let iOS normalize HEIC/large images locally for OCR. The chosen original is retained.
      if(window.maMobileCompat)file=await window.maMobileCompat.preparePhoto(file);
      return {text:await readImage(file),preview:file,pages:1};
    }finally{if(worker)await worker.terminate();if(doc)await doc.destroy()}
  }
  function open({products=[],vendor='',file=null,mode='receipt'}={}){
    return new Promise(resolve=>{
      const d=window.maProductScanner.dialog('Scan invoice / delivery slip',`
      <div style="display:grid;gap:10px"><div class="muted">${esc(vendor||'Select the vendor in the delivery form first.')} · Review text before recording anything.</div>
      <label>Photo or PDF<input data-file type="file" accept="image/*,application/pdf" style="display:block;width:100%"></label>
      <label>Take a delivery photo<input data-camera-photo type="file" accept="image/*" capture="environment" style="display:block;width:100%"></label><div data-status class="muted" role="status">Choose a photo or PDF, or paste invoice text below.</div>
      <div class="row"><button type="button" data-scan-barcode>Scan invoice barcode</button><button type="button" data-read-barcode disabled>Read barcode from invoice photo</button></div>
      <div data-barcode-panel hidden><label>Scanned barcode (review before using)<input data-invoice-barcode readonly></label><div class="row"><button type="button" data-barcode-invoice>Use as invoice #</button><button type="button" data-barcode-po>Use as PO #</button></div><p class="muted">A barcode may contain an invoice number, PO number, URL, or other reference. Verify the value against the invoice.</p></div>
      <details open><summary>Recognized / pasted invoice text</summary><textarea data-text rows="6" style="width:100%;box-sizing:border-box" placeholder="Recognized text appears here."></textarea><button type="button" data-parse>Find invoice details and products</button></details>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px"><label>Invoice / slip #<input data-number maxlength="160" style="width:100%"></label><label>Invoice date<input data-date type="date" style="width:100%"></label><label>Invoice total ($)<input data-total type="number" min="0" step="0.01" style="width:100%"></label><label>PO #<input data-po style="width:100%"></label></div>
      ${mode==='receipt'?'<p class="muted">Select products and confirm the actual received quantity in the saved stock unit. Unrecognized items may be added manually.</p><div data-lines></div><button type="button" data-add>+ Add reviewed line</button>':''}
      <div class="row"><button type="button" class="primary" data-apply>Use reviewed details</button><button type="button" data-cancel>Cancel</button></div></div>`);
      const $=s=>d.querySelector(s);let chosen=file,preview=null,closed=false,running=false,pages=0;
      const status=s=>{if(!closed)$('[data-status]').textContent=s};
      const finish=x=>{if(closed)return;closed=true;d.close();d.remove();resolve(x)};
      function showBarcode(code){if(closed||!code)return;$('[data-invoice-barcode]').value=code;$('[data-barcode-panel]').hidden=false;status('Barcode read. Review its value before assigning it to the invoice or PO number.')}
      $('[data-scan-barcode]').onclick=async()=>{try{showBarcode(await window.maProductScanner.scan('Scan invoice barcode'))}catch(e){status('Could not scan barcode: '+e.message)}};
      $('[data-read-barcode]').onclick=async()=>{const source=preview||(chosen&&chosen.type!=='application/pdf'&&!/\.pdf$/i.test(chosen.name)?chosen:null);if(!source)return status('Choose a readable invoice photo first.');const button=$('[data-read-barcode]');button.disabled=true;status('Reading invoice barcode…');try{showBarcode(await window.maProductScanner.decodePhoto(source))}catch(e){status('No readable barcode on this image. Try a close-up of the barcode or enter the number manually.')}finally{if(!closed)button.disabled=false}};
      function assignBarcode(field){const value=$('[data-invoice-barcode]').value.trim(),input=$('[data-'+field+']');if(!value)return;if(value.length>160)return status('Barcode contains a long reference. Enter the printed invoice or PO number manually.');if(input.value&&input.value!==value&&!confirm('Replace the current '+(field==='number'?'invoice':'PO')+' number with this scanned value?'))return;input.value=value;status('Number entered. Review all invoice details before saving.')}
      $('[data-barcode-invoice]').onclick=()=>assignBarcode('number');$('[data-barcode-po]').onclick=()=>assignBarcode('po');
      function row(candidate={}){
        if(mode!=='receipt')return;const el=document.createElement('div');el.style.cssText='border:1px solid #d8dee6;border-radius:8px;padding:8px;margin:8px 0;display:grid;gap:5px';
        el.innerHTML='<label style="display:flex;align-items:center;gap:5px"><input data-check type="checkbox" style="width:auto"> Include this product line</label><span class="muted">'+esc(candidate.line||'Manual line')+'</span><label>Matched product<select data-product style="width:100%"><option value="">Select product…</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.item+' ('+(p.unit||'unit not set')+')')+'</option>').join('')+'</select></label><div class="row"><label>Actual quantity<input data-qty type="number" min="0.000001" step="any" value="'+esc(candidate.quantity||'')+'" placeholder="Enter qty"></label><label>Unit price (optional)<input data-price type="number" min="0" step="0.01" value="'+esc(candidate.price||'')+'"></label><button type="button" data-remove>Remove</button></div>';if(candidate.choices?.length===1)el.querySelector('[data-product]').value=candidate.choices[0];el.querySelector('[data-remove]').onclick=()=>el.remove();$('[data-lines]').append(el);
      }
      function populate(){const p=parse($('[data-text]').value,products);for(const [key,field] of [['invoice','number'],['date','date'],['total','total'],['po','po']])if(p[key]&&!$('[data-'+field+']').value)$('[data-'+field+']').value=p[key];if(mode==='receipt'){if($('[data-lines]').children.length&&!confirm('Replace the current reviewed lines with newly recognized matches?'))return;$('[data-lines]').replaceChildren();p.rows.slice(0,100).forEach(row);status(p.rows.length+' possible product line(s). Confirm quantities and select the lines to use.')}else status('Review the recognized invoice fields before saving.')}
      async function read(f){if(!f||running)return;chosen=f;preview=null;$('[data-read-barcode]').disabled=true;$('[data-barcode-panel]').hidden=true;$('[data-invoice-barcode]').value='';running=true;$('[data-apply]').disabled=true;$('[data-file]').disabled=true;$('[data-camera-photo]').disabled=true;try{const result=await extract(f,status);if(closed)return;preview=result.preview;pages=result.pages;$('[data-text]').value=result.text;populate();if(!result.text.trim())status('No readable text. Enter the invoice information manually.')}catch(e){status('Could not read document automatically: '+(e.message||e)+'. You can paste text or enter details manually.')}finally{running=false;if(!closed){$('[data-apply]').disabled=false;$('[data-file]').disabled=false;$('[data-camera-photo]').disabled=false;$('[data-read-barcode]').disabled=!preview&&(chosen?.type==='application/pdf'||/\.pdf$/i.test(chosen?.name||''))}}}
      $('[data-file]').onchange=e=>read(e.target.files[0]);$('[data-camera-photo]').onchange=e=>read(e.target.files[0]);$('[data-parse]').onclick=populate;if(mode==='receipt')$('[data-add]').onclick=()=>row();
      $('[data-cancel]').onclick=()=>finish(null);d.addEventListener('cancel',e=>{e.preventDefault();finish(null)});
      $('[data-apply]').onclick=()=>{const reviewed=[];const ids=new Set();for(const el of d.querySelectorAll('[data-lines] > div')){if(!el.querySelector('[data-check]').checked)continue;const id=el.querySelector('[data-product]').value,q=Number(el.querySelector('[data-qty]').value),price=el.querySelector('[data-price]').value;if(!id||!Number.isFinite(q)||q<=0||q>1000000){status('Every selected line needs a product and valid positive quantity.');return}if(ids.has(id)){status('Combine duplicate product lines before applying.');return}ids.add(id);reviewed.push({id,quantity:q,price:price===''?null:Number(price)})}finish({invoice:$('[data-number]').value.trim(),date:$('[data-date]').value,total:$('[data-total]').value,po:$('[data-po]').value.trim(),lines:reviewed,file:chosen,preview,pages})};
      if(file)read(file);
    });
  }
  window.maInvoiceScanner={open,parse,assignFile};
})();
