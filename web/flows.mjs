import {randomId} from "./credentials.mjs";
import {refs, vals} from "./ui.mjs";

export const maxAtomicRecords=64;
export const recurrenceOptions=["Semanal","Quinzenal","Mensal"];
const pendingStatuses=new Set(["Agendada","Remarcada"]);
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function operation(entity, values, links, existing, file, deleted = false) {
    return {
        id: existing?.id || randomId(), operation_id: randomId(), entity,
        base: existing?.version || 0, deleted,
        payload: deleted ? null : {
            ...existing?.payload, values: {...vals(existing),...values},
            refs: {...refs(existing),...links}, ...(file && {file}),
        },
    };
}
const related=(store,entity,key,id)=>store.list(entity).filter(row=>refs(row)[key]===id);
const nextVersion=records=>Math.max(0,...records.map(row=>Number(vals(row).versao)||0))+1;
const dateOnly=value=>{
    if (typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("Informe uma data válida.");
    const stamp=new Date(value+"T00:00:00.000Z");
    if (!Number.isFinite(stamp.valueOf()) || stamp.toISOString().slice(0,10)!==value) throw Error("Informe uma data válida.");
    return stamp;
};

function event(patientId, record, type, date, title) {
    return operation("timeline_events",{event_type:type,event_date:date,title,metadata_json:"{}"},
        {paciente_id:patientId,entity_id:record.id});
}

export function recurrenceDates(start, end, frequency) {
    let cursor=dateOnly(start);
    const lastDate=dateOnly(end);
    if (!recurrenceOptions.includes(frequency)) throw Error("Selecione uma frequência válida.");
    if (end<start) throw Error("A data final da recorrência deve ser igual ou posterior à consulta.");
    const dates=[];
    for (;;) {
        if (frequency==="Mensal") {
            const day=cursor.getUTCDate();
            cursor.setUTCDate(1);
            cursor.setUTCMonth(cursor.getUTCMonth()+1);
            const last=new Date(cursor);
            last.setUTCMonth(last.getUTCMonth()+1,0);
            cursor.setUTCDate(Math.min(day,last.getUTCDate()));
        } else {
            cursor.setUTCDate(cursor.getUTCDate()+(frequency==="Semanal"?7:14));
        }
        if (cursor>lastDate) return dates;
        if (dates.length>=maxAtomicRecords-2) throw Error("A recorrência permite até 63 consultas por série.");
        dates.push(cursor.toISOString().slice(0,10));
    }
}

export function scheduleSeries(appointment, frequency, end) {
    const {values,refs:links}=appointment.payload;
    if (!timePattern.test(values.hora)) throw Error("Informe um horário válido.");
    const dates=recurrenceDates(values.data,end,frequency);
    const series=operation("consulta_recorrencias",{frequencia:frequency,intervalo:1,ate_data:end},
        {consulta_id:appointment.id});
    return [appointment,series,...dates.map(data=>operation("consultas",{...values,data},{...links,retorno_de_id:appointment.id}))];
}

export function guidedConsultation(store, input, completedAt = new Date().toISOString()) {
    const {paciente_id,agendamento,data,hora,tipo,objetivo="",abordagem="",observacoes="",anamnese="",
        plano_id,entregue,retorno,retorno_data,retorno_hora,reavaliar,atualizar_plano}=input;
    dateOnly(data);
    if (!timePattern.test(hora)) throw Error("Informe um horário válido para a consulta.");
    if (!tipo?.trim()) throw Error("Informe o tipo da consulta.");
    if (!store.patient(paciente_id) || vals(store.patient(paciente_id)).arquivado_em) throw Error("Selecione um paciente ativo.");
    if (retorno) {
        dateOnly(retorno_data);
        if (retorno_data<data) throw Error("O retorno não pode ser anterior à consulta.");
        if (!timePattern.test(retorno_hora)) throw Error("Informe um horário válido para o retorno.");
    }
    const appointments=store.related("consultas",paciente_id);
    let existing;
    if (agendamento) {
        existing=appointments.find(row=>row.id===agendamento);
        if (!existing || !pendingStatuses.has(vals(existing).status)) throw Error("O agendamento não está disponível para conclusão.");
    } else {
        const sameSlot=appointments.filter(row=>vals(row).data===data && vals(row).hora===hora);
        const candidates=sameSlot.filter(row=>pendingStatuses.has(vals(row).status));
        if (candidates.length>1) throw Error("Há agendamentos duplicados neste horário. Escolha um na primeira etapa.");
        existing=candidates[0];
        if (!existing && sameSlot.some(row=>vals(row).status==="Realizada")) throw Error("Já existe consulta realizada neste horário.");
    }
    const plan=entregue && store.related("planos",paciente_id).find(row=>row.id===plano_id && vals(row).status==="Ativo");
    if (entregue && !plan) throw Error("Selecione a versão ativa do plano já entregue.");
    const links={paciente_id,...(plan&&{plano_id_enviado:plan.id})};
    const main=operation("consultas",{
        data,hora,tipo,objetivo,abordagem,observacoes,status:"Realizada",finalizada_em:completedAt,finalization_key:randomId(),
        plano_enviado_em:plan?completedAt:null,plano_versao_enviada:plan?(vals(plan).version_no??1):null,
        reassessment_requested:Number(Boolean(reavaliar)),plan_update_requested:Number(Boolean(atualizar_plano)),
    }, links, existing);
    if (!plan) delete main.payload.refs.plano_id_enviado;
    const changes=[main];
    if (anamnese.trim()) {
        const answers={Consulta:anamnese.trim(),Objetivo:objetivo,Orientações:observacoes};
        const version=nextVersion(store.related("anamneses_paciente",paciente_id));
        const record=operation("anamneses_paciente",{
            nome_modelo:"Consulta guiada",conteudo:Object.entries(answers).filter(([,value])=>value.trim())
                .map(([name,value])=>name+": "+value).join("\n"),
            data,tipo:"Consulta guiada",dados_json:JSON.stringify(answers),versao:version,
        },{paciente_id});
        changes.push(record,event(paciente_id,record,"anamnese",data,"Anamnese v"+version));
    }
    for (const [wanted,kind,title] of [[reavaliar,"reassess_after_consultation","Registrar reavaliação"],
        [atualizar_plano,"plan_update_after_consultation","Atualizar plano alimentar"]]) {
        if (wanted) changes.push(operation("manual_pending_actions",{
            kind,title,detail:"Solicitado na consulta de "+data+". Conclua no prontuário.",severity:"media",
        },{paciente_id}));
    }
    if (retorno && !appointments.some(row=>refs(row).retorno_de_id===main.id &&
        vals(row).data===retorno_data && vals(row).hora===retorno_hora && !["Cancelada","Faltou"].includes(vals(row).status))) {
        changes.push(operation("consultas",{
            data:retorno_data,hora:retorno_hora,tipo:"Retorno",status:"Agendada",duracao_min:60,
        },{paciente_id,retorno_de_id:main.id}));
    }
    return changes;
}

export function assessmentBatch(store, patientId, values, {existing,motive="criação",stamp=new Date().toISOString()} = {}) {
    const clinical=operation("avaliacoes",values,{paciente_id:patientId},existing);
    const version=nextVersion(related(store,"avaliacao_revisoes","avaliacao_id",clinical.id));
    // The P1 desktop codec converts references in a historical snapshot to local IDs.
    const snapshot={...(existing?vals(existing):values),
        id:{sync_id:clinical.id,historical_id:null},paciente_id:{sync_id:patientId,historical_id:null}};
    const revision=operation("avaliacao_revisoes",{
        versao:version,motivo:motive,created_at:stamp,snapshot_json:JSON.stringify(snapshot),
    },{avaliacao_id:clinical.id});
    if (existing) return [clinical,revision,operation("audit_log",{
        entity_type:"avaliacao",action:"revision",details_json:JSON.stringify({motivo:motive,campos:Object.keys(values)}),
    },{entity_id:clinical.id})];
    const timeline=event(patientId,clinical,"avaliacao",values.data,"Avaliação nutricional");
    const changes=[clinical,revision,timeline,...resolveActions(store,patientId,"reassess_after_consultation",stamp)];
    if (changes.length>maxAtomicRecords) throw Error("A avaliação e suas pendências excedem o limite de 64 registros por gravação.");
    return changes;
}

function resolveActions(store,patientId,kind,stamp) {
    return store.related("manual_pending_actions",patientId)
        .filter(row=>vals(row).kind===kind&&!vals(row).resolved_at)
        .map(row=>operation("manual_pending_actions",{resolved_at:stamp},{},row));
}

export function planBatch(store,patientId,values,source,stamp=new Date().toISOString()) {
    const changes=[], parent=source && (refs(source).parent_plan_id||source.id);
    const family=parent ? store.related("planos",patientId).filter(row=>
        row.id===parent || refs(row).parent_plan_id===parent) : [];
    const version=Math.max(0,...family.map(row=>Number(vals(row).version_no)||1))+1;
    const plan=operation("planos",{...values,version_no:version,status:"Ativo"},
        {paciente_id:patientId,...(parent&&{parent_plan_id:parent})});
    changes.push(plan,...family.filter(row=>vals(row).status!=="Histórico")
        .map(row=>operation("planos",{status:"Histórico"},{},row)));
    if (source) {
        const copies=new Map();
        for (const row of related(store,"plano_itens","plano_id",source.id)) {
            const item=operation("plano_itens",vals(row),{...refs(row),plano_id:plan.id});
            changes.push(item);
            copies.set(row.id,item.id);
        }
        for (const row of related(store,"plano_substituicoes","plano_id",source.id)) {
            const item=copies.get(refs(row).plano_item_id);
            if (item) changes.push(operation("plano_substituicoes",vals(row),
                {...refs(row),plano_id:plan.id,plano_item_id:item}));
        }
        for (const entity of ["plano_metas","refeicao_metas"]) {
            changes.push(...related(store,entity,"plano_id",source.id)
                .map(row=>operation(entity,vals(row),{...refs(row),plano_id:plan.id})));
        }
    }
    changes.push(event(patientId,plan,"plano",values.data,"Plano alimentar v"+version),
        ...resolveActions(store,patientId,"plan_update_after_consultation",stamp));
    if (changes.length>maxAtomicRecords) throw Error("O plano e suas pendências excedem o limite de 64 registros por gravação.");
    return changes;
}
