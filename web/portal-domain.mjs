export const hex32=/^[a-f0-9]{32}$/;
export const hex64=/^[a-f0-9]{64}$/;
export const keys=["kcal","proteina","carboidrato","lipideos"];
const validDay=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const number=(n,min,max)=>typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;
const string=(s,max)=>typeof s==="string"&&s.length<=max;
export function validateEntry(e) {
 if(!e||!hex32.test(e.id)||!validDay(e.day)||!["meal","symptom","measurement","water","review"].includes(e.kind))throw Error("Registro inválido.");
 const out={id:e.id,day:e.day,kind:e.kind};
 if(e.kind==="meal"){
  if(!string(e.meal,80)||!e.meal.trim()||!string(e.description,500)||!e.description.trim())throw Error("Informe refeição e descrição.");
  Object.assign(out,{meal:e.meal,description:e.description});
  if(e.item_id!=null){
   if(!hex32.test(e.item_id)||!hex32.test(e.plan_id)||!number(e.quantity,.01,10000)||!["g","porção"].includes(e.unit)||!hex32.test(e.publication_id))throw Error("Porção inválida.");
   Object.assign(out,{item_id:e.item_id,plan_id:e.plan_id,publication_id:e.publication_id,quantity:e.quantity,unit:e.unit});
  }
  if(e.photo!=null){
   if(!string(e.photo,180000)||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(e.photo))throw Error("Foto JPEG inválida ou muito grande.");
   out.photo=e.photo;
  }
 }
 if(e.kind==="symptom"){
  if(!string(e.description,1000)||!e.description.trim()||!number(e.severity,0,10))throw Error("Informe o sintoma e intensidade.");
  Object.assign(out,{description:e.description,severity:e.severity});
 }
 if(e.kind==="measurement"){
  if(e.weight==null&&e.waist==null||e.weight!=null&&!number(e.weight,.1,1000)||e.waist!=null&&!number(e.waist,1,400))throw Error("Medida inválida.");
  Object.assign(out,{weight:e.weight??null,waist:e.waist??null});
 }
 if(e.kind==="water"){
  if(!number(e.ml,1,10000))throw Error("Volume inválido.");out.ml=e.ml;
 }
 if(e.kind==="review"){
  if(!["complete","partial"].includes(e.coverage)||!string(e.difficulty,1000))throw Error("Informe a cobertura do dia.");
  Object.assign(out,{coverage:e.coverage,difficulty:e.difficulty});
 }
 return out;
}
export function validatePlan(p){
 if(!p||!hex32.test(p.id)||!string(p.name,160)||!string(p.notes,4000)||!Number.isInteger(p.version)||p.version<1||!Array.isArray(p.items)||!p.items.length||p.items.length>150)throw Error("Plano inválido.");
 const ids=new Set();
 const items=p.items.map(x=>{
  if(!hex32.test(x.id)||ids.has(x.id)||!string(x.name,250)||!x.name.trim()||!string(x.meal,80)||!number(x.quantity,.01,10000)||!["g","porção"].includes(x.unit))throw Error("Item inválido.");
  ids.add(x.id);
  const nutrients=Object.fromEntries(keys.map(k=>[k,number(x.nutrients?.[k],0,1000000)?x.nutrients[k]:null]));
  return {id:x.id,name:x.name,meal:x.meal,quantity:x.quantity,unit:x.unit,nutrients};
 });
 return {id:p.id,name:p.name,version:p.version,notes:p.notes,items};
}
export function totals(items){
 return Object.fromEntries(keys.map(k=>[k,items.length&&items.every(x=>number(x.nutrients?.[k],0,10000000))?items.reduce((a,x)=>a+x.nutrients[k],0):null]));
}
export function shoppingList(plan){
 const grouped=new Map();
 for(const item of plan?.items??[]){const key=JSON.stringify([item.name,item.unit]);const old=grouped.get(key);grouped.set(key,{name:item.name,unit:item.unit,quantity:(old?.quantity??0)+item.quantity});}
 return [...grouped.values()];
}
export function followup(entries,plan,publications=[]) {
 const versions=new Map(publications.map(p=>[p.publication_id,p]));
 if(plan)versions.set(plan.publication_id,{...plan,prescribed:totals(plan.items)});
 const groups=new Map();
 for(const e of entries){if(!groups.has(e.day))groups.set(e.day,[]);groups.get(e.day).push(e);}
 const days=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([day,rows])=>{
  const meals=rows.filter(e=>e.kind==="meal"),review=rows.filter(e=>e.kind==="review").at(-1);
  const selected=meals[0]?.publication_id,version=versions.get(selected);
  const matched=meals.filter(e=>e.publication_id===selected&&e.nutrients);
  const comparable=Boolean(version&&review?.coverage==="complete"&&meals.length&&matched.length===meals.length);
  const consumed=totals(matched);
  const prescribed=version?.prescribed??totals([]);
  return {day,version:version?.version??null,mealCount:meals.length,matched:matched.length,coverage:review?.coverage??"unreported",comparable,
   consumed, prescribed,percent:Object.fromEntries(keys.map(k=>[k,comparable&&consumed[k]!=null&&prescribed[k]>0?100*consumed[k]/prescribed[k]:null])),
   water:rows.filter(e=>e.kind==="water").reduce((a,e)=>a+e.ml,0),
   difficulties:rows.filter(e=>e.kind==="review"&&e.difficulty).map(e=>e.difficulty),
   symptoms:rows.filter(e=>e.kind==="symptom").map(e=>({description:e.description,severity:e.severity}))};
 });
 const comparableDays=days.filter(d=>d.comparable);
 const suggestions=[];
 if(days.some(d=>!d.comparable))suggestions.push("Revisar dias incompletos e refeições não vinculadas à versão publicada; ausência de registro não significa ausência de consumo.");
 if(days.some(d=>d.difficulties.length))suggestions.push("Revisar dificuldades relatadas e combinar estratégias viáveis na próxima consulta.");
 if(days.some(d=>d.symptoms.length))suggestions.push("Investigar sintomas relatados em consulta, sem inferir causalidade alimentar.");
 if(comparableDays.some(d=>d.percent.kcal!=null&&Math.abs(d.percent.kcal-100)>20))suggestions.push("Revisar diferença energética registrada em relação ao plano, considerando a confiabilidade do diário.");
 return {days,comparableDays:comparableDays.length,suggestions};
}
export function trend(rows,field){
 const known=rows.filter(x=>typeof x[field]==="number"&&Number.isFinite(x[field])&&validDay(x.day)).sort((a,b)=>a.day.localeCompare(b.day));
 return {count:known.length,first:known[0]??null,last:known.at(-1)??null,delta:known.length>1?known.at(-1)[field]-known[0][field]:null};
}
