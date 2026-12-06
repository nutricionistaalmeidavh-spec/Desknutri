import {hex32,hex64,validateEntry,validatePlan,totals} from "../portal-domain.mjs";
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const random=(n=32)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,"0")).join("");
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
const now=()=>Math.floor(Date.now()/1000);
async function body(req){
 const reader=req.body?.getReader();if(!reader)throw Error("body");
 const decoder=new TextDecoder();let text="",size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>220000){await reader.cancel();throw Error("body");}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}finally{reader.releaseLock();}
}
export function withPatientPortal(upstream){
 return {async fetch(req,env,ctx){
  const url=new URL(req.url),path=url.pathname;
  if(!path.startsWith("/api/v1/portal/"))return upstream.fetch(req,env,ctx);
  const DB=env.DB,token=req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!token)return json({error:"unauthorized"},401);
  try{
   const first=(sql,...args)=>DB.prepare(sql).bind(...args).first();
   const all=async(sql,...args)=>(await DB.prepare(sql).bind(...args).all()).results;
   const run=(sql,...args)=>DB.prepare(sql).bind(...args).run();
   const activePatient=(w,p)=>first("SELECT 1 AS ok FROM sync_heads h JOIN sync_operations o ON o.workspace=h.workspace AND o.sequence=h.sequence WHERE h.workspace=? AND h.record_id=? AND h.entity='pacientes' AND h.deleted=0 AND COALESCE(json_extract(o.payload,'$.values.arquivado_em'),'')=''",w,p);
   const clinic=path.match(/^\/api\/v1\/portal\/clinic\/([a-f0-9]{32})\/(grant|plan|entries|revoke|photo)$/);
   if(clinic){
    const auth=await upstream.fetch(new Request(new URL("/api/v1/sync/session",url),{headers:{authorization:"Bearer "+token}}),env,ctx);
    if(!auth.ok)return json({error:"unauthorized"},401);
    const {workspace:w}=await auth.json(),p=clinic[1],action=clinic[2];
    if(!hex32.test(w)||!await activePatient(w,p))return json({error:"not_found"},404);
    if(action==="grant"&&req.method==="POST"){
     const code=random(),hash=await digest(code),expiry=now()+90*86400;
     await run("INSERT INTO portal_grants(workspace,patient_id,token_hash,expires_at,revoked) VALUES(?,?,?,?,0) ON CONFLICT(workspace,patient_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,revoked=0",w,p,hash,expiry);
     return json({code,expires_at:expiry});
    }
    if(action==="revoke"&&req.method==="POST"){await run("UPDATE portal_grants SET revoked=1 WHERE workspace=? AND patient_id=?",w,p);return json({ok:true});}
    if(action==="plan"&&req.method==="POST"){
     const plan=validatePlan(await body(req));
     const row=await first("SELECT o.payload FROM sync_heads h JOIN sync_operations o ON o.workspace=h.workspace AND o.sequence=h.sequence WHERE h.workspace=? AND h.record_id=? AND h.entity='planos' AND h.deleted=0",w,plan.id);
     if(!row)return json({error:"plan_not_found"},404);
     const stored=JSON.parse(row.payload);
     if(stored.refs?.paciente_id!==p||stored.values?.status!=="Ativo"||Number(stored.values.version_no??1)!==plan.version)return json({error:"plan_not_found"},404);
     const published={...plan,publication_id:random(16),published_at:new Date().toISOString()};
     const stamp=now(),encoded=JSON.stringify(published);
     const [,result]=await DB.batch([
      DB.prepare("INSERT INTO portal_publications(workspace,patient_id,publication_id,plan_json) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_grants WHERE workspace=? AND patient_id=? AND revoked=0 AND expires_at>?)").bind(w,p,published.publication_id,encoded,w,p,stamp),
      DB.prepare("UPDATE portal_grants SET plan_json=? WHERE workspace=? AND patient_id=? AND revoked=0 AND expires_at>?").bind(encoded,w,p,stamp)
     ]);
     if(!result.meta.changes)return json({error:"grant_required"},409);
     return json({plan:published});
    }
    if(action==="photo"&&req.method==="POST"){
     const input=await body(req);
     if(!hex32.test(input?.id))return json({error:"invalid_id"},400);
     const row=await first("SELECT payload FROM portal_entries WHERE workspace=? AND patient_id=? AND id=?",w,p,input.id);
     const photo=row?JSON.parse(row.payload).photo:null;
     if(!photo)return json({error:"not_found"},404);
     return json({photo});
    }
    if(action==="entries"&&req.method==="GET"){
     const grant=await first("SELECT plan_json,expires_at,revoked FROM portal_grants WHERE workspace=? AND patient_id=?",w,p);
     const rows=await all("SELECT payload FROM portal_entries WHERE workspace=? AND patient_id=? ORDER BY day DESC,created_at DESC LIMIT 500",w,p);
     const entries=rows.reverse().map(x=>{const {photo,...rest}=JSON.parse(x.payload);return {...rest,has_photo:Boolean(photo)};});
     const ids=[...new Set(entries.map(e=>e.publication_id).filter(x=>hex32.test(x)))];
     const histories=ids.length?await all("SELECT plan_json FROM portal_publications WHERE workspace=? AND patient_id=? AND publication_id IN (SELECT value FROM json_each(?))",w,p,JSON.stringify(ids)):[];
     const publications=histories.map(x=>{const p=JSON.parse(x.plan_json);return {id:p.id,publication_id:p.publication_id,version:p.version,name:p.name,prescribed:totals(p.items)};});
     return json({plan:grant?.plan_json?JSON.parse(grant.plan_json):null,publications,active:Boolean(grant&&!grant.revoked&&grant.expires_at>now()),entries,truncated:rows.length===500});
    }
    return json({error:"method"},405);
   }
   const hash=await digest(token);
   const grant=await first("SELECT workspace,patient_id,plan_json,expires_at FROM portal_grants WHERE token_hash=? AND revoked=0 AND expires_at>?",hash,now());
   if(!grant||!await activePatient(grant.workspace,grant.patient_id))return json({error:"unauthorized"},401);
   const w=grant.workspace,p=grant.patient_id,plan=grant.plan_json?JSON.parse(grant.plan_json):null;
   if(path==="/api/v1/portal/patient/plan"&&req.method==="GET")return json({plan,expires_at:grant.expires_at});
   if(path==="/api/v1/portal/patient/entries"&&req.method==="GET"){
    const rows=await all("SELECT payload FROM portal_entries WHERE workspace=? AND patient_id=? ORDER BY day DESC,created_at DESC,id DESC LIMIT 500",w,p);
    return json({entries:rows.reverse().map(x=>{const {photo,nutrients,...entry}=JSON.parse(x.payload);return entry;}),truncated:rows.length===500});
   }
   if(path==="/api/v1/portal/patient/entry"&&req.method==="POST"){
    const entry=validateEntry(await body(req));const original=JSON.stringify(entry);
    const existing=await first("SELECT payload FROM portal_entries WHERE workspace=? AND patient_id=? AND id=?",w,p,entry.id);
    if(existing){const old=JSON.parse(existing.payload);delete old.nutrients;if(JSON.stringify(old)!==original)return json({error:"conflict"},409);return json({accepted:entry.id});}
    if(entry.item_id){
     const saved=await first("SELECT plan_json FROM portal_publications WHERE workspace=? AND patient_id=? AND publication_id=?",w,p,entry.publication_id);
     const historical=saved?JSON.parse(saved.plan_json):null;
     const item=historical?.items.find(i=>i.id===entry.item_id);
     if(!item||historical.id!==entry.plan_id||item.unit!==entry.unit||item.meal!==entry.meal)return json({error:"plan_changed"},409);
     entry.nutrients=Object.fromEntries(Object.entries(item.nutrients).map(([k,v])=>[k,v===null?null:v*entry.quantity/item.quantity]));
    }
    // Bound storage per patient and ensure a revoked grant cannot write after authorization.
    const result=await run("INSERT OR IGNORE INTO portal_entries(workspace,patient_id,id,day,payload,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_grants WHERE workspace=? AND patient_id=? AND token_hash=? AND revoked=0 AND expires_at>?) AND (SELECT COUNT(*) FROM portal_entries WHERE workspace=? AND patient_id=?)<10000",w,p,entry.id,entry.day,JSON.stringify(entry),now(),w,p,hash,now(),w,p);
    if(!result.meta.changes){
     const saved=await first("SELECT payload FROM portal_entries WHERE workspace=? AND patient_id=? AND id=?",w,p,entry.id);
     if(saved){const old=JSON.parse(saved.payload);delete old.nutrients;if(JSON.stringify(old)===original)return json({accepted:entry.id});}
     return json({error:"quota_or_conflict"},409);
    }
    return json({accepted:entry.id});
   }
   return json({error:"not_found"},404);
  }catch(error){return json({error:"portal_unavailable_or_invalid_input"},400);}
 }};
}
