import {el,button,card,heading,toolbar,field,edit,table,day,num,muted} from "./ui.mjs";
import {hex64,validateEntry,shoppingList} from "./portal-domain.mjs";
import {createVault,seal,openVault,readBox,writeBox,eraseBox} from "./portal-vault.mjs";
const root=document.getElementById("app");
let vault=null,state=null,busy=false,epoch=0,notice="",queue=Promise.resolve();
const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
async function api(path,token,entry){
 const response=await fetch("/api/v1/portal/patient/"+path,{method:entry?"POST":"GET",headers:{authorization:"Bearer "+token,...(entry?{"content-type":"application/json"}:{})},...(entry?{body:JSON.stringify(entry)}:{}),cache:"no-store",credentials:"omit",redirect:"error"});
 if(!response.ok){const e=Error("Servidor: "+response.status);e.status=response.status;throw e;}return response.json();
}
function persist(){
 if(!state||!vault)throw Error("Cofre bloqueado.");
 const data=structuredClone(state),key=vault;
 const job=queue.catch(()=>{}).then(async()=>writeBox(await seal(key,data)));
 queue=job;return job;
}
function lock(){epoch++;vault=null;state=null;notice="";document.querySelectorAll("dialog").forEach(x=>x.remove());root.replaceChildren();login();}
async function login(){
 const existing=await readBox().catch(()=>null);
 const renderEpoch=epoch;if(state)return;
 const shell=card("Meu NutriDesk",muted("Acesso exclusivo ao acompanhamento compartilhado pelo nutricionista. Dados offline protegidos por senha local."));
 root.replaceChildren(shell);
 const fields=[...(existing?[]:[field("code","Código de acesso","password",{required:true,autocomplete:"off",minLength:64,maxLength:64})]),field("password","Senha local","password",{required:true,minLength:12,maxLength:256,autocomplete:existing?"current-password":"new-password"})];
 shell.append(button(existing?"Desbloquear":"Configurar acesso",()=>edit(existing?"Desbloquear diário":"Configurar diário",fields,async({code,password})=>{
  if(renderEpoch!==epoch)throw Error("Tela alterada.");
  if(existing){const opened=await openVault(password,existing);vault=opened.vault;state=opened.data;}
  else{
   code=code.trim().toLowerCase();if(!hex64.test(code))throw Error("Código inválido.");
   const result=await api("plan",code);
   vault=await createVault(password);state={token:code,plan:result.plan,expires_at:result.expires_at,entries:[],pending:[]};
   try{await persist();}catch(e){vault=null;state=null;throw e;}
  }
  render();sync();
 },"Continuar"),"primary"));
 if(existing)shell.append(button("Apagar dados deste aparelho",()=>edit("Apagar diário local",[],async()=>{
  await queue.catch(()=>{});await eraseBox();lock();
 },"Apagar permanentemente")));
 const link=el("a","Acesso do nutricionista");link.href="./";shell.append(link);
}
async function sync(){
 if(!state||busy)return;
 const started=epoch,local=state;busy=true;notice="Sincronizando…";render();
 try{
  // Replay before refreshing the plan, so pending entries keep their original version.
  for(const entry of [...local.pending]){
   if(epoch!==started)return;
   const reply=await api("entry",local.token,entry);
   if(epoch!==started)return;
   if(reply.accepted!==entry.id)throw Error("Confirmação inválida.");
   local.pending=local.pending.filter(x=>x.id!==entry.id);await persist();
  }
  const result=await api("plan",local.token);
  if(epoch!==started)return;
  const remote=await api('entries',local.token);
  if(epoch!==started)return;
  const merged=new Map(remote.entries.map(e=>[e.id,e]));
  for(const e of local.entries)merged.set(e.id,e);
  local.entries=[...merged.values()].sort((a,b)=>a.day.localeCompare(b.day));
  local.plan=result.plan;local.expires_at=result.expires_at;await persist();notice='Sincronizado.';
 }catch(e){
  if(epoch!==started)return;
  notice=e.status===401?"Acesso expirado ou revogado. Registros locais preservados.":e.status===409?"Registro pendente exige revisão. Dados preservados; solicite orientação ao nutricionista.":"Sem conexão ou falha de gravação. Registros locais preservados.";
 }finally{busy=false;if(epoch===started)render();}
}
async function add(raw){
 const entry=validateEntry({id:id(),...raw});
 const old=state;old.entries.push(entry);old.pending.push(entry);
 try{await persist();}catch(e){old.entries=old.entries.filter(x=>x.id!==entry.id);old.pending=old.pending.filter(x=>x.id!==entry.id);throw Error("Não foi possível salvar no aparelho.");}
 render();sync();
}
async function compress(file){
 if(!file)return undefined;
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>15*1024*1024)throw Error("Use uma foto JPEG, PNG ou WebP de até 15 MB.");
 const bitmap=await createImageBitmap(file);const canvas=document.createElement("canvas");
 try{
  let scale=Math.min(1,800/Math.max(bitmap.width,bitmap.height));
  for(let i=0;i<6;i++){
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const data=canvas.toDataURL("image/jpeg",.65);if(data.length<=180000)return data;scale*=.7;
  }
  throw Error("Não foi possível reduzir a foto.");
 }finally{bitmap.close();}
}
const dateField=()=>field("day","Data","date",{required:true,value:day(),max:day()});
const numeric=(name,label,min,max)=>field(name,label,"number",{min,max,step:"any"});
function meal(){
 const plan=state.plan,items=plan?.items??[];
 edit("Registrar refeição",[dateField(),field("meal","Refeição","select",{options:["Café da manhã","Lanche da manhã","Almoço","Lanche da tarde","Jantar","Ceia","Outra"]}),
 field("item_id","Item do plano (opcional)","select",{options:[["","Outra refeição / descrição livre"],...items.map(x=>[x.id,x.meal+" — "+x.name+" ("+x.unit+")"])]}),
 numeric("quantity","Quantidade na unidade do item",.01,10000),field("description","Descrição ou observação","textarea",{maxLength:500}),
 field("photo","Foto opcional","file",{accept:"image/jpeg,image/png,image/webp"})],async(data)=>{
  const selected=items.find(x=>x.id===data.item_id);
  if(selected&&data.meal!==selected.meal)throw Error("Selecione a refeição correspondente ao item do plano.");
  const entry={kind:"meal",day:data.day,meal:data.meal,description:data.description||selected?.name||""};
  if(selected)Object.assign(entry,{item_id:selected.id,plan_id:plan.id,publication_id:plan.publication_id,quantity:data.quantity,unit:selected.unit});
  if(data.photo)entry.photo=await compress(data.photo);
  await add(entry);
 });
}
function symptom(){edit("Registrar sintoma",[dateField(),field("description","Sintoma relatado","textarea",{required:true,maxLength:1000}),numeric("severity","Intensidade de 0 a 10",0,10)],d=>add({kind:"symptom",...d}));}
function measurement(){edit("Registrar peso e medidas",[dateField(),numeric("weight","Peso (kg)",.1,1000),numeric("waist","Cintura (cm)",1,400)],d=>add({kind:"measurement",...d}));}
function water(){edit("Registrar hidratação",[dateField(),numeric("ml","Volume (mL)",1,10000)],d=>add({kind:"water",...d}));}
function review(){edit("Concluir diário do dia",[dateField(),field("coverage","Cobertura do registro","select",{options:[["partial","Registrei parcialmente"],["complete","Registrei tudo o que consumi"]]}),field("difficulty","Dificuldades e observações","textarea",{maxLength:1000})],d=>add({kind:"review",...d}));}
function summary(e){
 if(e.kind==="meal")return e.meal+": "+e.description+(e.quantity?" — "+e.quantity+" "+e.unit:"");
 if(e.kind==="symptom")return e.description+" ("+e.severity+"/10)";
 if(e.kind==="water")return e.ml+" mL";
 if(e.kind==="measurement")return [e.weight!=null?e.weight+" kg":"",e.waist!=null?e.waist+" cm":""].filter(Boolean).join(" · ");
 return (e.coverage==="complete"?"Completo":"Parcial")+(e.difficulty?" — "+e.difficulty:"");
}
function render(){
 if(!state)return;
 const plan=state.plan,pending=new Set(state.pending.map(x=>x.id));
 root.replaceChildren(heading("Meu acompanhamento","NutriDesk • Portal do paciente"),toolbar(button("Sincronizar",sync),button("Bloquear",lock)),
 muted(notice+" "+pending.size+" registro(s) aguardando envio."),
 card("Plano alimentar",...(plan?[muted(plan.name+" · versão "+plan.version),table(["Refeição","Alimento","Quantidade"],plan.items.map(x=>[x.meal,x.name,num(x.quantity)+" "+x.unit])),el("p",plan.notes)]:[muted("Nenhum plano compartilhado.")])),
 card("Lista de compras",muted("Quantidade para um dia do plano; ajuste conforme sua necessidade."),table(["Item","Quantidade"],shoppingList(plan).map(x=>[x.name,num(x.quantity)+" "+x.unit]))),
 card("Diário",toolbar(button("Refeição",meal,"primary"),button("Sintomas",symptom),button("Peso e medidas",measurement),button("Água",water),button("Concluir dia",review)),
 table(["Data","Registro","Sincronização"],[...state.entries].reverse().map(e=>[e.day,summary(e),pending.has(e.id)?"Pendente":"Enviado"]))));
}
window.addEventListener("online",sync);window.addEventListener("pagehide",()=>{epoch++;state=null;vault=null;root.replaceChildren();});
window.addEventListener("pageshow",e=>{if(e.persisted)login();});
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
login();
