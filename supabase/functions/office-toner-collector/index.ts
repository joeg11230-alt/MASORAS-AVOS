// Only a paired, revocable office collector can read registered printer addresses or report supply levels.
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
const privateIP=ip=>{
 if(typeof ip!=="string"||!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip))return false;
 const a=ip.split(".").map(Number);
 return a.every((n,i)=>n<=255&&String(n)===ip.split(".")[i])&&(a[0]===10||a[0]===192&&a[1]===168||a[0]===172&&a[1]>=16&&a[1]<=31);
};
const norm=s=>String(s??"").trim().toUpperCase().replace(/\s/g,"");
const normalizeLevels=levels=>{
 if(!Array.isArray(levels)||levels.length>40)return null;
 const out=[];
 for(const x of levels){
  if(!x||typeof x.name!=="string"||!x.name.trim()||x.name.length>160||!(x.percent===null||typeof x.percent==="number"&&Number.isFinite(x.percent)&&x.percent>=0&&x.percent<=100))return null;
  out.push({name:x.name.trim(),percent:x.percent});
 }
 return out;
};
Deno.serve(async req=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=req.headers.get("x-yma-collector")||"";
 if(!/^[a-f0-9]{64}$/.test(token))return json({error:"Unauthorized"},401);
 try{
  const url=Deno.env.get("SUPABASE_URL");
  const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)throw Error("Missing server configuration");
  const api=async(path,opts={})=>{
   const r=await fetch(url+"/rest/v1/"+path,{...opts,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(opts.headers||{})}});
   if(!r.ok)throw Error("Database request failed: "+r.status);
   const payload=await r.text();return payload?JSON.parse(payload):null;
  };
  const hash=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
  const collectors=await api("office_toner_collectors?select=id&token_hash=eq."+hash+"&revoked_at=is.null&limit=1");
  if(!collectors.length)return json({error:"Unauthorized"},401);
  const collector=collectors[0];
  if(Number(req.headers.get("content-length")||0)>65536)return json({error:"Request too large"},413);
  const raw=await req.text();
  if(raw.length>65536)return json({error:"Request too large"},413);
  let body;try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
  if(!body||!["devices","report"].includes(body.action))return json({error:"Invalid action"},400);
  const rows=await api("office_printers?select=id,ip,serial,status,make,model,location&status=not.in.(Retired,Out%20of%20Service)&limit=100");
  const devices=rows.filter(d=>privateIP(d.ip));
  if(body.action==="devices")return json({devices:devices.map(({id,ip,serial,make,model,location})=>({id,ip,serial,make,model,location}))});
  if(!Array.isArray(body.readings)||body.readings.length>100)return json({error:"Invalid readings"},400);
  const lookup=new Map(devices.map(d=>[d.id,d]));
  const seen=new Set(), output=[],checked_at=new Date().toISOString();
  for(const r of body.readings){
   if(!r||!lookup.has(r.printer_id)||seen.has(r.printer_id)||!["ok","no_response","unsupported","identity_mismatch"].includes(r.state))return json({error:"Invalid printer or state"},400);
   const p=lookup.get(r.printer_id);
   if(r.ip!==p.ip||!(r.serial===null||typeof r.serial==="string"&&r.serial.length<=160))return json({error:"Printer information changed; refresh collector"},409);
   seen.add(p.id);
   let levels=normalizeLevels(r.levels),state=r.state;
   if(levels===null)return json({error:"Invalid supply levels"},400);
   if(p.serial&&r.serial&&norm(p.serial)!==norm(r.serial))state="identity_mismatch";
   if(state==="ok"&&!levels.length)state="unsupported";
   if(state!=="ok")levels=[];
   output.push({printer_id:p.id,collector_id:collector.id,ip:p.ip,serial:r.serial,state,levels,checked_at});
  }
  if(output.length)await api("office_toner_readings?on_conflict=printer_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(output)});
  await api("office_toner_collectors?id=eq."+collector.id+"&revoked_at=is.null",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({last_seen:checked_at})});
  return json({accepted:output.length,checked_at});
 }catch(e){console.error("Collector request failed",e instanceof Error?e.message:"Unknown error");return json({error:"Collector service unavailable"},500);}
});