(()=>{
  const clean=x=>String(x??'').replace(/[^a-zA-Z0-9_-]/g,'_');
  const enc=new TextEncoder();
  const u8=s=>enc.encode(s);
  // Letter-sized, self-contained PDF; use browser fonts for exact product names.
  function makePdf(images){
    const chunks=[],offsets=[0];let bytes=0;
    const add=x=>{const v=typeof x==='string'?u8(x):x;chunks.push(v);bytes+=v.length};
    const obj=(id,parts)=>{offsets[id]=bytes;add(id+' 0 obj\n');parts.forEach(add);add('\nendobj\n')};
    add('%PDF-1.4\n');
    obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2,['<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>']);
    images.forEach((img,i)=>{
      const p=3+i*3,im=p+1,c=p+2,s='q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n';
      obj(p,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 '+im+' 0 R >> >> /Contents '+c+' 0 R >>']);
      obj(im,['<< /Type /XObject /Subtype /Image /Width 1224 /Height 1584 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+img.length+' >>\nstream\n',img,'\nendstream']);
      obj(c,['<< /Length '+u8(s).length+' >>\nstream\n',s,'endstream']);
    });
    const xref=bytes;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let j=1;j<offsets.length;j++)add(String(offsets[j]).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return chunks;
  }
  window.createPurchaseOrderPdf=function(d){
    let canvas,ctx,y;const pages=[],W=612,H=792,M=38,B=742;
    const ink='#17324e',muted='#475569';
    function font(size,bold){ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif'}
    function text(s,x,yy,size=11,bold=false,color=ink){font(size,bold);ctx.fillStyle=color;ctx.fillText(String(s??''),x,yy)}
    function wrap(s,width,size=11,bold=false){
      font(size,bold);const lines=[];for(const para of String(s??'').split('\n')){let line='';for(const word of para.split(/\s+/)){let next=line?line+' '+word:word;if(ctx.measureText(next).width<=width){line=next;continue}if(line)lines.push(line);line='';for(const ch of word){if(line&&ctx.measureText(line+ch).width>width){lines.push(line);line=''}line+=ch}}lines.push(line)}return lines;
    }
    function finish(){text('Masoras Avos  |  '+d.label,M,767,9,false,muted);text('Page '+(pages.length+1),532,767,9,false,muted);pages.push(Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.94).split(',')[1]),c=>c.charCodeAt(0)))}
    function start(){canvas=document.createElement('canvas');canvas.width=W*2;canvas.height=H*2;ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.fillStyle='white';ctx.fillRect(0,0,W,H);ctx.fillStyle=ink;ctx.fillRect(0,0,W,8);text(d.organization,M,42,15,true);text(d.label,M,70,24,true);y=92}
    function line(s,size=11,bold=false){for(const l of wrap(s,W-2*M,size,bold)){if(y>B){finish();start()}text(l,M,y,size,bold);y+=size+5}}
    const columns=[M,M+216,M+270,M+313,M+373,M+423,M+480], widths=[207,48,38,55,43,52,55];
    function tableHeader(){ctx.fillStyle='#e8eef5';ctx.fillRect(M,y-14,W-2*M,25);['Item','SKU','Qty','Unit','Lbs.','Price','Total'].forEach((s,i)=>text(s,columns[i]+2,y,10,true));y+=23}
    start();d.meta.forEach(x=>line(x));y+=8;d.contact.forEach(x=>line(x,10));y+=8;if(y>B-45){finish();start()}tableHeader();
    for(const row of d.rows){const ls=row.map((v,i)=>wrap(v,widths[i]-4,9,i===0));let offset=0,max=Math.max(...ls.map(a=>a.length));while(offset<max){let room=Math.floor((B-y-5)/12);if(room<1){finish();start();tableHeader();room=Math.floor((B-y-5)/12)}const take=Math.min(room,max-offset);ls.forEach((lines,i)=>lines.slice(offset,offset+take).forEach((s,j)=>text(s,columns[i]+2,y+j*12,9,i===0)));y+=take*12+6;ctx.strokeStyle='#dbe3ec';ctx.beginPath();ctx.moveTo(M,y-3);ctx.lineTo(W-M,y-3);ctx.stroke();offset+=take}}
    y+=10;line(d.total,13,true);if(d.notes){y+=12;line('Notes:',11,true);line(d.notes)}finish();
    return new File(makePdf(pages),'Purchase_Order_'+clean(d.filename||'Regular_Order')+'.pdf',{type:'application/pdf'});
  };
  window.downloadPurchaseOrderPdf=function(file){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)};
})();
