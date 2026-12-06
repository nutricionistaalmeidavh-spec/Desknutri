import {test} from 'node:test';
import {createRecordView} from './record-view.mjs';
async function viewTests(make){
 const a="a".repeat(32),b="b".repeat(32),p="c".repeat(32),q="d".repeat(32);
 let workspace=a,pages=[];const client={session:()=>workspace?{workspace}:null,pull:async()=>{const v=pages.shift();if(v instanceof Error)throw v;if(!v)throw Error("unexpected_pull");return v;}};
 const view=make(client),assert=(v,msg)=>{if(!v)throw Error(msg);},row=(id,entity,version,sequence,values,refs={},deleted=false)=>({id,entity,version,sequence,deleted,payload:deleted?null:{values,refs}});
 pages=[{changes:[row(p,"pacientes",1,1,{nome:"Paciente fictício"})],cursor:1,more:true},{changes:[row(q,"consultas",1,2,{data:"2026-11-30"},{paciente_id:p})],cursor:2,more:false}];await view.refresh();assert(view.list("pacientes").length===1&&view.related("consultas",p).length===1&&view.cursor()===2,"pagination + reference");
 const copy=view.patient(p);copy.payload.values.nome="changed";assert(view.patient(p).payload.values.nome==="Paciente fictício","no mutable references");
 pages=[{changes:[row(p,"pacientes",2,3,{nome:"Novo nome"})],cursor:3,more:true},Error("network")];try{await view.refresh();throw Error("expected failure");}catch(e){assert(e.message==="network","network failure");}assert(view.cursor()===2&&view.patient(p).payload.values.nome==="Paciente fictício","atomic cursor and data");
 pages=[{changes:[row(p,"pacientes",2,3,null,{},true)],cursor:3,more:false}];await view.refresh();assert(view.patient(p)===null&&view.cursor()===3,"tombstone");
 workspace=b;assert(view.list("consultas").length===0&&view.cursor()===0,"workspace isolation");
 pages=[{changes:[row(p,"pacientes",1,1,{nome:"Outra conta"})],cursor:1,more:false}];await view.refresh();assert(view.patient(p).payload.values.nome==="Outra conta","new workspace");
 workspace=null;assert(view.list("pacientes").length===0,"logout");return 7;
}
test('atomic read-only view',async()=>{if(await viewTests(createRecordView)!==7)throw Error('incomplete');});