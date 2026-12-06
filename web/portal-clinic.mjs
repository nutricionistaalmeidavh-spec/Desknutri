import {el,card,heading,toolbar,button,field,edit,table,muted,num,vals,refs} from "./ui.mjs";
import {keys,validatePlan,followup,trend} from "./portal-domain.mjs";
const valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
const scaled=(row,q)=>Object.fromEntries(keys.map(k=>[k,valid(row?.[k])&&valid(q)?row[k]*q/100:null]));
export function projectPlan(store,patientId,planId){
 const plan=store.get(planId),p=vals(plan);
 if(plan?.entity!=="planos"||refs(plan).paciente_id!==patientId||p.status!=="Ativo")throw Error("Selecione um plano ativo deste paciente.");
 const items=store.list("plano_itens").filter(x=>refs(x).plano_id===planId).map(row=>{
  const r=refs(row),v=vals(row);
  if(r.alimento_id){
   const food=vals(store.get(r.alimento_id));return {id:row.id,name:food.descricao,meal:v.refeicao||"Refeição",quantity:v.quantidade_g,unit:"g",nutrients:scaled(food,v.quantidade_g)};
  }
  const recipe=vals(store.get(r.receita_id)),q=v.quantidade_porcoes??1;
  const ingredients=store.list("receita_ingredientes").filter(x=>refs(x).receita_id===r.receita_id).map(x=>scaled(vals(store.get(refs(x).alimento_id)),vals(x).quantidade_g));
  const nutrients=Object.fromEntries(keys.map(k=>[k,ingredients.length&&valid(recipe.porcoes)&&recipe.porcoes>0&&ingredients.every(i=>i[k]!=null)?ingredients.reduce((a,i)=>a+i[k],0)*q/recipe.porcoes:null]));
  return {id:row.id,name:recipe.nome,meal:v.refeicao||"Refeição",quantity:q,unit:"porção",nutrients};
 });
 return validatePlan({id:planId,name:p.nome,version:Number(p.version_no??1),notes:p.observacoes??"",items});
}
export function longitudinal(store,pid,entries){
 const assessments=store.related("avaliacoes",pid).map(x=>({day:vals(x).data,weight:vals(x).peso,waist:vals(x).cintura}));
 const measurements=entries.filter(x=>x.kind==="measurement");
 const panels=store.related("lab_panels",pid);
 const groups=new Map();
 for(const panel of panels){
  const pv=vals(panel);
  for(const row of store.list("lab_results").filter(x=>refs(x).panel_id===panel.id)){
   const v=vals(row),label=v.marker_name??v.nome??v.exame??"",unit=v.unit??v.unidade??"";
   const value=v.value_numeric??v.valor??v.value;
   if(!label||!unit||typeof value!=="number"||!Number.isFinite(value))continue;
   const key=JSON.stringify([label.trim().toLowerCase(),unit.trim()]);
   if(!groups.has(key))groups.set(key,{label,unit,rows:[]});
   groups.get(key).rows.push({day:pv.data_coleta??pv.data,value});
  }
 }
 return {clinicalWeight:trend(assessments,"weight"),clinicalWaist:trend(assessments,"waist"),reportedWeight:trend(measurements,"weight"),reportedWaist:trend(measurements,"waist"),
 labs:[...groups.values()].map(x=>({...x,trend:trend(x.rows,"value")}))};
}
export function portalClinic(store,patient,request){
 const panel=el("section","","card");const pid=patient.id;
 const plans=store.related("planos",pid).filter(x=>vals(x).status==="Ativo");
 const output=el("div"),status=el("p","Carregando acompanhamento…","muted");
 const run=async fn=>{try{await fn();}catch(e){status.textContent=e.message;}};
 async function refresh(){
  const data=await request(pid,"entries"),report=followup(data.entries,data.plan,data.publications),long=longitudinal(store,pid,data.entries);
  status.textContent=(data.active?"Acesso ativo":"Acesso inativo")+(data.plan?" • Plano publicado: "+data.plan.name:" • Nenhum plano publicado")+(data.truncated?" • Exibindo até 500 registros mais recentes":"");
  const percentage=n=>n==null?"N/D":num(n)+"%";
  const describeTrend=t=>t.delta==null?"Dados insuficientes":num(t.first.weight??t.first.waist??t.first.value)+" → "+num(t.last.weight??t.last.waist??t.last.value)+" (Δ "+num(t.delta)+")";
  const showTrend=(t,k)=>t.delta==null?"Dados insuficientes":num(t.first[k])+" → "+num(t.last[k])+" (Δ "+num(t.delta)+")";
  output.replaceChildren(card("Consumo registrado × plano publicado",muted(report.comparableDays+" dia(s) comparáveis; dados autorrelatados, sem estimar refeições ausentes."),
   table(["Dia","Versão","Cobertura","Itens vinculados","Energia","Proteína","Carboidrato","Lipídios","Água (mL)"],report.days.map(d=>[d.day,d.version??'—',d.coverage,d.matched+"/"+d.mealCount,...keys.map(k=>percentage(d.percent[k])),num(d.water)]))),
   card("Resumo para a próxima consulta",...report.suggestions.map(s=>el("p",s)),...report.days.flatMap(d=>d.difficulties.map(s=>el("p",d.day+" — "+s))),...report.days.flatMap(d=>d.symptoms.map(s=>el("p",d.day+" — "+s.description+" ("+s.severity+"/10)")))),
   card("Evolução antropométrica",table(["Fonte","Peso (kg)","Cintura (cm)"],[["Avaliações profissionais",showTrend(long.clinicalWeight,"weight"),showTrend(long.clinicalWaist,"waist")],["Autorrelato do paciente",showTrend(long.reportedWeight,"weight"),showTrend(long.reportedWaist,"waist")]])),
   card("Exames longitudinais",muted("Comparação apenas de marcadores com o mesmo nome e unidade; sem diagnóstico automático."),table(["Marcador","Unidade","Resultados","Evolução"],long.labs.map(x=>[x.label,x.unit,x.trend.count,showTrend(x.trend,"value")]))),
   card("Diário compartilhado",table(["Data","Tipo","Registro","Foto"],[...data.entries].reverse().map(e=>{
    const details=e.kind==="meal"?e.meal+": "+e.description+(e.quantity?" — "+e.quantity+" "+e.unit:""):e.kind==="water"?e.ml+" mL":e.kind==="measurement"?[e.weight!=null?e.weight+" kg":"",e.waist!=null?e.waist+" cm":""].filter(Boolean).join(" / "):e.kind==="review"?e.coverage+" — "+e.difficulty:e.description+" ("+e.severity+"/10)";
    let image=null;if(e.has_photo){const cell=el("div");const control=button("Ver foto",()=>run(async()=>{const result=await request(pid,"photo",{id:e.id});if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(result.photo))throw Error("Foto inválida.");const img=el("img");img.src=result.photo;img.alt="Foto da refeição";img.width=160;cell.replaceChildren(img);}));cell.append(control);image=cell;}
    return [e.day,e.kind,details,image];
   }))));
 }
 function grant(){edit("Liberar portal (90 dias)",[],async()=>{
  const result=await request(pid,"grant");const box=card("Código de acesso — copie agora",el("p",result.code),muted("Envie por canal privado. Gerar novo código invalida o anterior. O código não é o login do consultório."));
  const link=el("a","Abrir portal do paciente");link.href="./portal.html";box.append(link);panel.prepend(box);await refresh();
 },"Gerar código");}
 function publish(){edit("Publicar plano no portal",[field("plan","Plano ativo","select",{required:true,options:plans.map(x=>[x.id,vals(x).nome+" • v"+(vals(x).version_no??1)])})],async({plan})=>{
  const projection=projectPlan(store,pid,plan);
  if(!window.confirm("Compartilhar com o paciente os alimentos, porções e o texto de orientações deste plano?\n\n"+projection.notes))throw Error("Publicação cancelada.");
  await request(pid,"plan",projection);await refresh();
 },"Publicar");}
 function revoke(){edit("Revogar acesso ao portal",[],async()=>{await request(pid,"revoke");await refresh();},"Revogar");}
 panel.append(heading("Acompanhamento do paciente","Portal e diário compartilhado"),toolbar(button("Liberar / renovar acesso",grant,"primary"),...(plans.length?[button("Publicar plano",publish)]:[]),button("Revogar",revoke),button("Atualizar",()=>run(refresh))),status,output);
 run(refresh);return panel;
}
