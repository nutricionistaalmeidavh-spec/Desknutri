import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {withPatientPortal} from "./server/portal.mjs";
import {followup,validateEntry,shoppingList,trend} from "./portal-domain.mjs";
import {createVault,seal,openVault} from "./portal-vault.mjs";
const id=n=>n.toString(16).padStart(32,"0"),token=n=>n.toString(16).padStart(64,"0");
const plan={id:id(5),name:"Plano",version:1,notes:"",items:[{id:id(6),name:"Arroz",meal:"Almoço",quantity:100,unit:"g",nutrients:{kcal:130,proteina:2,carboidrato:28,lipideos:null}}]};
test("patient access isolated from clinic and other patients; retries do not duplicate; revoked token denied",async()=>{
 const sqlite=new DatabaseSync(":memory:");
 try{
 sqlite.exec("CREATE TABLE sync_heads(workspace TEXT,record_id TEXT,entity TEXT,version INTEGER,sequence INTEGER,deleted INTEGER); CREATE TABLE sync_operations(workspace TEXT,sequence INTEGER,payload TEXT);");
 sqlite.exec(readFileSync(new URL("./server/portal-schema.sql",import.meta.url),"utf8"));
 const seed=(w,p,entity,sequence,payload)=>{sqlite.prepare("INSERT INTO sync_heads VALUES(?,?,?,1,?,0)").run(w,p,entity,sequence);sqlite.prepare("INSERT INTO sync_operations VALUES(?,?,?)").run(w,sequence,JSON.stringify(payload));};
 seed(id(1),id(3),"pacientes",1,{values:{},refs:{}});seed(id(2),id(4),"pacientes",2,{values:{},refs:{}});seed(id(1),id(5),"planos",3,{values:{status:"Ativo",version_no:1},refs:{paciente_id:id(3)}});
 const DB={prepare(sql){const stmt=sqlite.prepare(sql);return {bind(...args){return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:{changes:Number(stmt.run(...args).changes)}})};}};},batch(stmts){sqlite.exec("BEGIN");try{const result=stmts.map(s=>s.run());sqlite.exec("COMMIT");return result;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 const upstream={fetch(req){const t=req.headers.get("authorization");return t==="Bearer "+token(1)||t==="Bearer "+token(2)?Response.json({workspace:t.endsWith("1")?id(1):id(2)}):new Response(null,{status:401});}};
 const app=withPatientPortal(upstream);
 const req=(path,t,data)=>app.fetch(new Request("https://test/api/v1/portal/"+path,{method:data===undefined?"GET":"POST",headers:{authorization:"Bearer "+t},...(data!==undefined?{body:JSON.stringify(data)}:{})}),{DB});
 const grant=await (await req("clinic/"+id(3)+"/grant",token(1),{})).json();
 assert.equal((await req("clinic/"+id(3)+"/grant",token(2),{})).status,404);
 const published=(await (await req("clinic/"+id(3)+"/plan",token(1),plan)).json()).plan;
 assert.ok(published.publication_id);
 assert.equal((await req("clinic/"+id(3)+"/entries",grant.code)).status,401);
 const e={id:id(7),day:"2026-12-06",kind:"meal",description:"Arroz",meal:"Almoço",item_id:id(6),plan_id:id(5),publication_id:published.publication_id,quantity:50,unit:"g"};
 assert.equal((await req("patient/entry",grant.code,e)).status,200);
 assert.equal((await req("patient/entry",grant.code,e)).status,200);
 assert.equal((await req("patient/entry",grant.code,{...e,quantity:55})).status,409);
 const data=await (await req("clinic/"+id(3)+"/entries",token(1))).json();
 assert.equal(data.entries.length,1);assert.equal(data.entries[0].nutrients.kcal,65);
 assert.equal((await req("clinic/"+id(3)+"/entries",token(2))).status,404);
 await req("clinic/"+id(3)+"/revoke",token(1),{});
 assert.equal((await req("patient/plan",grant.code)).status,401);
 }finally{sqlite.close();}
});
test("no false adherence for missing diary or unquantified items",()=>{
 const p={...plan,publication_id:id(10)},day="2026-12-06";
 const meal={id:id(11),kind:"meal",day,publication_id:id(10),nutrients:{kcal:65,proteina:1,carboidrato:14,lipideos:null}};
 assert.equal(followup([meal],p).days[0].percent.kcal,null);
 const review={kind:"review",day,coverage:"complete",difficulty:""};
 const result=followup([meal,review],p).days[0];assert.equal(result.percent.kcal,50);assert.equal(result.percent.lipideos,null);
 assert.equal(followup([meal,{kind:"meal",day},review],p).days[0].percent.kcal,null);
 assert.equal(shoppingList(p)[0].quantity,100);
 assert.equal(trend([{day,weight:70},{day:"2026-12-07",weight:69}],"weight").delta,-1);
 assert.throws(()=>validateEntry({id:id(12),day:"2026-02-31",kind:"water",ml:100}));
});
test("encrypted offline vault round trip and wrong password rejection",async()=>{
 const vault=await createVault("senha longa de teste"),box=await seal(vault,{token:"private",entries:[{description:"private diary"}]});
 assert.ok(!Buffer.from(box.cipher).includes(Buffer.from("private")));
 assert.deepEqual((await openVault("senha longa de teste",box)).data.entries,[{description:"private diary"}]);
 await assert.rejects(()=>openVault("senha incorreta longa",box));
});
