import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {chromium} from "playwright";
import {withPatientPortal} from "../server/portal.mjs";
import {staticFiles} from "../static-files.mjs";

const id=n=>n.toString(16).padStart(32,"0");
const token="a".repeat(64),workspace=id(1),patient=id(2),planId=id(3),foodId=id(4);
const mime={html:"text/html",css:"text/css",mjs:"application/javascript",js:"application/javascript",webmanifest:"application/manifest+json",json:"application/json",png:"image/png"};
test("portal PWA survives offline reload and syncs the journal exactly once",async()=>{
 const db=new DatabaseSync(":memory:");
 let server,browser,context;
 try{
 db.exec("CREATE TABLE sync_heads(workspace TEXT,record_id TEXT,entity TEXT,version INTEGER,sequence INTEGER,deleted INTEGER); CREATE TABLE sync_operations(workspace TEXT,sequence INTEGER,payload TEXT);");
 db.exec(await readFile(new URL("../server/portal-schema.sql",import.meta.url),"utf8"));
 for(const [rid,entity,seq,payload] of [[patient,"pacientes",1,{values:{},refs:{}}],[planId,"planos",2,{values:{status:"Ativo",version_no:1},refs:{paciente_id:patient}}]]){
  db.prepare("INSERT INTO sync_heads VALUES(?,?,?,1,?,0)").run(workspace,rid,entity,seq);
  db.prepare("INSERT INTO sync_operations VALUES(?,?,?)").run(workspace,seq,JSON.stringify(payload));
 }
 const DB={prepare(sql){const s=db.prepare(sql);return {bind(...a){return {first:()=>s.get(...a),all:()=>({results:s.all(...a)}),run:()=>({meta:{changes:Number(s.run(...a).changes)}})};}};},batch(s){db.exec("BEGIN");try{const result=s.map(x=>x.run());db.exec("COMMIT");return result;}catch(e){db.exec("ROLLBACK");throw e;}}};
 const app=withPatientPortal({fetch(req){return req.headers.get("authorization")==="Bearer "+token?Response.json({workspace}):new Response(null,{status:401});}});
 server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,"http://127.0.0.1");
   if(url.pathname.startsWith("/api/v1/portal/")){
    let body; if(req.method==="POST"){const chunks=[];for await(const c of req)chunks.push(c);body=Buffer.concat(chunks);}
    const result=await app.fetch(new Request(url,{method:req.method,headers:req.headers,...(body?{body}:{} )}),{DB});
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));return;
   }
   const name=url.pathname==="/"? "index.html":url.pathname.slice(1);
   if(!staticFiles.includes(name)){res.writeHead(404);res.end();return;}
   res.writeHead(200,{"content-type":mime[name.split(".").at(-1)]||"application/octet-stream","cache-control":"no-store"});
   res.end(await readFile(new URL("../dist/"+name,import.meta.url)));
  }catch(e){res.writeHead(500);res.end();}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const clinic=async(action,payload)=>{const response=await fetch(base+"/api/v1/portal/clinic/"+patient+"/"+action,{method:payload?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(payload?{body:JSON.stringify(payload)}:{})});assert.equal(response.status,200);return response.json();};
 const grant=await clinic("grant",{});
 await clinic("plan",{id:planId,name:"Plano de teste",version:1,notes:"",items:[{id:foodId,name:"Arroz",meal:"Almoço",quantity:100,unit:"g",nutrients:{kcal:130,proteina:2,carboidrato:28,lipideos:0}}]});
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/portal.html");
 await page.getByRole("button",{name:"Configurar acesso"}).click();
 await page.getByLabel("Código de acesso").fill(grant.code);
 await page.getByLabel("Senha local").fill("senha local de teste");
 await page.getByRole("button",{name:"Continuar"}).click();
 await page.getByText("Plano de teste",{exact:false}).first().waitFor();
 await page.getByText("Sincronizado.",{exact:false}).waitFor();
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await context.setOffline(true);
 await page.getByRole("button",{name:"Água",exact:true}).click();
 await page.getByLabel("Volume (mL)").fill("250");
 await page.getByRole("button",{name:"Salvar",exact:true}).click();
 await page.getByText("Pendente",{exact:true}).waitFor();
 await page.reload();
 await page.getByRole("button",{name:"Desbloquear"}).click();
 await page.getByLabel("Senha local").fill("senha local de teste");
 await page.getByRole("button",{name:"Continuar"}).click();
 await page.getByText("250 mL",{exact:true}).waitFor();
 await page.getByText("Pendente",{exact:true}).waitFor();
 await context.setOffline(false);
 await page.getByRole("button",{name:"Sincronizar",exact:true}).click();
 await page.getByText("Enviado",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Sincronizar",exact:true}).click();
 const result=await clinic("entries");
 assert.equal(result.entries.length,1);assert.equal(result.entries[0].ml,250);
 assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));db.close();}
});
