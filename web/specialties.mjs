import {growthAssessment,growthLabels} from "./growth.mjs";
import {operation} from "./flows.mjs";
import {button,card,day,date,edit,el,field,muted,num,table,toolbar,vals} from "./ui.mjs";

const packs={
    materno_infantil:["Materno-infantil","fase dpp idade_gestacional_semanas peso_pre_gestacional altura_cm peso_atual lactacao fase_introducao_alimentar paciente_relacionado_id observacoes"],
    esportiva:["Nutrição esportiva","modalidade frequencia_semanal volume_treino horarios_treino estrategia_pre estrategia_intra estrategia_pos meta_hidratacao_ml objetivos_performance observacoes"],
    metabolica:["Obesidade / Metabólica","condicoes meta_peso meta_cintura pressao_arterial barreiras metas_comportamentais observacoes"],
    renal:["Nutrição renal","condicao_renal estagio_registrado proteina_meta_g sodio_meta_mg potassio_meta_mg fosforo_meta_mg liquidos_meta_ml observacoes"],
    bariatrica:["Bariátrica","status_cirurgico data_cirurgia tipo_cirurgia fase_consistencia suplementos intolerancias sintomas observacoes"],
    gastrointestinal:["Gastrointestinal","bristol evacuacoes_dia refluxo constipacao diarreia intolerancias fase_fodmap sintomas alimento_sintoma observacoes"],
    sibo:["SIBO","status subtipo_documentado teste_externo tratamento_informado fase_dietetica gatilhos reintroducoes score_sintomas observacoes"],
};
for(const [slug,fields] of Object.entries({"materno_infantil":"gestacao_multipla idade_gestacional_nascimento_semanas aleitamento_registro idade_corrigida_registro peso_nascimento_kg comprimento_nascimento_cm introducao_textura suplementacao_registrada seguimento_pediatrico","esportiva":"duracao_treino_min intensidade_treino peso_pre_treino_kg peso_pos_treino_kg liquido_treino_ml recuperacao suplementos ciclo_menstrual_registro","bariatrica":"tempo_pos_operatorio volume_refeicao_ml proteina_ingestao_g hidratacao_ingestao_ml vomitos_registro exames_revisados seguimento_equipe","gastrointestinal":"duracao_sintomas diario_alimentar horario_sintomas reintroducoes sinais_alerta_registrados encaminhamento"}))packs[slug][1]+=" "+fields;
packs.vegetariana=["Vegetarianismo / Veganismo","padrao_alimentar tempo_adesao fontes_proteicas b12_suplementacao fortificados ferro_fontes calcio_fontes omega3_fontes iodo_fontes vitamina_d_registro exames_revisados observacoes"];
packs.geriatrica=["Nutrição geriátrica","perda_peso_involuntaria_kg periodo_perda_peso apetite mastigacao_degluticao autonomia_alimentar queda_recente forca_preensao_kg circunferencia_panturrilha_cm mobilidade hidratacao_registro suporte_cuidador triagem_externa observacoes"];
const expandedBounds={duracao_treino_min:[0,1440],peso_pre_treino_kg:[.001,1000],peso_pos_treino_kg:[.001,1000],liquido_treino_ml:[0,30000],volume_refeicao_ml:[0,10000],proteina_ingestao_g:[0,2000],hidratacao_ingestao_ml:[0,30000],perda_peso_involuntaria_kg:[0,1000],forca_preensao_kg:[0,200],circunferencia_panturrilha_cm:[.001,200],idade_gestacional_nascimento_semanas:[0,50],peso_nascimento_kg:[.001,20],comprimento_nascimento_cm:[.001,100]};
const flags=new Set("lactacao refluxo constipacao diarreia queda_recente".split(" "));
const lists=new Set("condicoes barreiras metas_comportamentais suplementos intolerancias sintomas gatilhos reintroducoes fontes_proteicas".split(" "));
const numbers=new Set(("idade_gestacional_semanas peso_pre_gestacional altura_cm peso_atual frequencia_semanal meta_hidratacao_ml "+
    "meta_peso meta_cintura proteina_meta_g sodio_meta_mg potassio_meta_mg fosforo_meta_mg liquidos_meta_ml bristol evacuacoes_dia score_sintomas").split(" "));
const statuses=["suspeito_registrado","encaminhado","confirmado_por_registro_externo","resolvido"];
const labels={
    dpp:"DPP",observacoes:"Observações",fase_introducao_alimentar:"Introdução alimentar",paciente_relacionado_id:"Paciente relacionado",
    frequencia_semanal:"Treinos por semana",bristol:"Escala de Bristol (1–7)",score_sintomas:"Pontuação de sintomas (0–10)",
    lactacao:"Lactação",meta_hidratacao_ml:"Meta de hidratação (mL)",estrategia_pre:"Estratégia pré-treino",
    estrategia_intra:"Estratégia durante o treino",estrategia_pos:"Estratégia pós-treino",pressao_arterial:"Pressão arterial",
    condicoes:"Condições",liquidos_meta_ml:"Meta de líquidos (mL)",fosforo_meta_mg:"Meta de fósforo (mg)",
    potassio_meta_mg:"Meta de potássio (mg)",sodio_meta_mg:"Meta de sódio (mg)",proteina_meta_g:"Meta de proteína (g)",
};
const label=key=>labels[key]||(key[0].toUpperCase()+key.slice(1)).replaceAll("_"," ");
const selected=rows=>rows.map(([slug,[name]])=>[slug,name]);
const dated=(name,title)=>field(name,title,"date",{value:day(),required:true});
const numeric=(name,title,value,min,max)=>field(name,title,"number",{value:value??"",min,max,required:true,step:"any"});
const sorted=(list,key)=>[...list].sort((a,b)=>String(vals(b)[key]).localeCompare(String(vals(a)[key]))||
    (b.sequence||0)-(a.sequence||0));
function parsed(record) {
    try {return JSON.parse(vals(record).data_json)||{};}catch{return {};}
}

function packField(key,value,store,patientId){
    if(key==="status")return field(key,"Status registrado","select",{options:statuses,value:value||statuses[0]});
    if(key==="paciente_relacionado_id"){
        const options=store.list("pacientes").filter(row=>row.id!==patientId).map(row=>[row.id,vals(row).nome]);
        // Older desktop snapshots may contain an SQLite-only numeric ID.
        if(value!=null&&value!==""&&!options.some(([id])=>id===value))options.unshift([value,"Vínculo registrado no desktop"]);
        return field(key,label(key),"select",{options:[["","Sem vínculo"],...options],value:value||""});
    }
    if(flags.has(key))return field(key,label(key),"checkbox",{checked:value===true});
    if(Object.hasOwn(expandedBounds,key)){
        const [min,max]=expandedBounds[key];return field(key,label(key),"number",{value:value??"",min,max,step:"any"});
    }
    if(numbers.has(key)){
        const bristol=key==="bristol",score=key==="score_sintomas";
        return field(key,label(key),"number",{value:value??(bristol?4:score?0:""),min:bristol?1:0,
            ...((bristol||score)&&{max:bristol?7:10}),step:bristol||score?1:"any"});
    }
    const type=key==="observacoes"?"textarea":["dpp","data_cirurgia"].includes(key)?"date":"text";
    return field(key,label(key),type,{value:Array.isArray(value)?value.join(", "):value??""});
}

const phases=[["1º trimestre",0],["2º trimestre",340],["3º trimestre",452],["Lactação 0-6 meses",500]];
export function maternalReference(weight,height,phase,age=30){
    if(!(age>=14&&age<=50)||!(weight>=20&&weight<=300&&height>=100&&height<=230)||!phases.some(([name])=>name===phase)){
        throw Error("Confira o peso, a altura e a fase.");
    }
    const bmi=weight/(height/100)**2;
    const [category,min,max]=bmi<18.5?["Baixo peso",12.5,18]:bmi<25?["Peso adequado",11.5,16]:
        bmi<30?["Sobrepeso",7,11.5]:["Obesidade",5,9];
    const lactating=phase===phases[3][0];
    return {bmi,category,min,max,energy:phases.find(([name])=>name===phase)[1],
        calcium:age<19?1300:1000,iron:lactating?(age<19?10:9):27,zinc:lactating?(age<19?13:12):(age<19?12:11),vitaminC:lactating?(age<19?115:120):(age<19?80:85)};
}
function maternalEditor(){
    const result=el("p","","preserve");
    edit("Gestação / lactação",[
        numeric("weight","Peso pré-gestacional (kg)",null,20,300),numeric("height","Altura (cm)",null,100,230),numeric("age","Idade em anos",null,14,50),
        field("phase","Fase","select",{options:phases.map(([name])=>name)}),
    ],({weight,height,phase,age})=>{
        const ref=maternalReference(weight,height,phase,age);
        result.textContent="IMC pré-gestacional: "+num(ref.bmi,1)+" · "+ref.category+"\nGanho total de referência: "+
            num(ref.min)+"–"+num(ref.max)+" kg\nEnergia adicional de referência: "+ref.energy+
            " kcal/dia\nCálcio: "+ref.calcium+" mg · Ferro: "+ref.iron+" mg · Zinco: "+ref.zinc+" mg · Vitamina C: "+ref.vitaminC+" mg";
        edit("Referência para "+phase,[result],()=>{},"Concluir");
    },"Calcular referência");
}

let reference;
async function growthEditor(store,patient,atomic){
    edit("Crescimento WHO",[
        dated("data","Data da medida"),numeric("peso","Peso (kg)",null,1,300),numeric("altura_cm","Comprimento deitado até 730 dias; altura em pé a partir de 731 dias (cm)",null,30,230),
    ],async input=>{
        if(!reference){
            const response=await fetch("./who-lms.json");
            if(!response.ok)throw Error("Não foi possível carregar a referência de crescimento.");
            reference=await response.json();
        }
        const p=vals(store.patient(patient.id));
        const {values,result}=growthAssessment(reference,p.sexo,p.data_nascimento,input.data,input.peso,input.altura_cm);
        await atomic(input,()=>{
            const record=operation("growth_measurements",values,{paciente_id:patient.id});
            return [record,operation("timeline_events",{event_type:"crescimento",event_date:values.data,
                title:"Avaliação de crescimento WHO"},{paciente_id:patient.id,entity_id:record.id})];
        });
        edit("Resultado de crescimento WHO",[table(["Indicador","Escore Z","Percentil","Classificação"],
            Object.entries(result).map(([key,data])=>[growthLabels[key],num(data.z),num(data.percentile),data.classification]))],
        ()=>{},"Concluir");
    },"Calcular e registrar");
}

export function specialtiesCard(store,patient,atomicAction,atomicEnabled){
    const id=patient.id, p=vals(patient);
    const records=sorted(store.related("clinical_pack_records",id),"record_date");
    const active=store.related("patient_clinical_packs",id);
    const growth=sorted(store.related("growth_measurements",id),"data");
    const activation=(slug,on)=>{
        const current=active.find(row=>vals(row).pack_slug===slug),stamp=new Date().toISOString();
        return operation("patient_clinical_packs",{pack_slug:slug,ativo:Number(on),deactivated_at:on?null:stamp,
            ...(!current&&{activated_at:stamp})},{paciente_id:id},current);
    };
    function choosePack(){
        edit("Packs clínicos",[field("slug","Especialidade","select",{options:selected(Object.entries(packs))})],
            ({slug})=>openPack(slug),"Abrir acompanhamento");
    }
    function openPack(slug){
        const [name,names]=packs[slug], latest=parsed(records.find(row=>vals(row).pack_slug===slug));
        const atomic=atomicAction();
        const current=active.find(row=>vals(row).pack_slug===slug);
        edit(name,[
            dated("record_date","Data do acompanhamento"),
            ...names.split(" ").map(key=>packField(key,latest[key]??(key==="fase"&&slug==="materno_infantil"?"gestacao":
                key==="status_cirurgico"?"pre_operatorio":undefined),store,id)),
        ],({record_date,...payload})=>{
            // The activation and the linked note are written with the same cursor.
            return atomic({record_date,payload},()=>{
                for(const key of lists)if(Object.hasOwn(payload,key))payload[key]=payload[key].split(",").map(value=>value.trim()).filter(Boolean);
                for(const [key,[min,max]] of Object.entries(expandedBounds))if(payload[key]!=null&&(typeof payload[key]!=="number"||!Number.isFinite(payload[key])||payload[key]<min||payload[key]>max))throw Error(label(key)+": valor inválido.");
                const record=operation("clinical_pack_records",{pack_slug:slug,record_date,
                    data_json:JSON.stringify({...latest,...payload}),notes:payload.observacoes},{paciente_id:id});
                return [...(vals(current).ativo?[]:[activation(slug,true)]),record,
                    operation("timeline_events",{event_type:"pack_clinico",event_date:record_date,title:"Acompanhamento - "+slug,
                        metadata_json:JSON.stringify({pack_slug:slug})},{paciente_id:id,entity_id:record.id})];
            });
        },"Salvar acompanhamento");
    }
    const controls=[];
    if(atomicEnabled&&!p.arquivado_em){
        controls.push(button("Packs clínicos",choosePack),button("Ativar pack",()=>{
            const atomic=atomicAction();
            edit("Ativar pack",[field("slug","Especialidade","select",{options:selected(Object.entries(packs))})],
                ({slug})=>atomic({slug},()=>[activation(slug,true)]),"Ativar");
        }));
        if(p.data_nascimento)controls.push(button("Crescimento WHO",()=>growthEditor(store,patient,atomicAction())));
    }
    if(p.sexo==="F")controls.push(button("Gestação / lactação",maternalEditor));
    return card("Módulos clínicos",toolbar(...controls),
        ...(active.some(row=>vals(row).ativo)?[el("p","Packs ativos: "+active.filter(row=>vals(row).ativo)
            .map(row=>packs[vals(row).pack_slug]?.[0]||vals(row).pack_slug).join(" · "))]:[]),
        ...(records.length?[table(["Data","Acompanhamento"],records.map(row=>{
            const value=vals(row),details=el("details"), data=parsed(row);
            details.append(el("summary",packs[value.pack_slug]?.[0]||value.pack_slug),el("p",Object.entries(data)
                .filter(([,value])=>value!=null&&value!==""&&(!Array.isArray(value)||value.length))
                .map(([key,value])=>label(key)+": "+(typeof value==="boolean"?value?"Sim":"Não":value)).join("\n"),"preserve"));
            return [date(value.record_date),details];
        }))]:[muted("Nenhum acompanhamento registrado.")]),
        ...(growth.length?[el("h3","Histórico de crescimento"),table(["Data","Peso (kg)","Altura (cm)","Z peso","Z estatura","Z IMC","Z peso por estatura"],
            growth.map(row=>{const v=vals(row);return [date(v.data),num(v.peso),num(v.altura_cm),num(v.waz),num(v.haz),num(v.bmiz),num(v.wfhz)];}))]:[]));
}
