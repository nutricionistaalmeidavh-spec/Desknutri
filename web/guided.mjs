import {guidedConsultation} from "./flows.mjs";
import {el, field, button, layout, toolbar, muted, data, vals, date, day} from "./ui.mjs";

const stepNames=["Dados da consulta","Anamnese","Avaliação","Plano alimentar","Orientações","Retorno"];
const select=(name,label,options,value)=>field(name,label,"select",{options,...(value&&{value}),required:true});
const check=(name,label)=>field(name,label,"checkbox");
const note=(name,label)=>field(name,label,"textarea",{maxLength:12000});
const localHour=()=>{
    const now=new Date();
    return String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
};

function options(control, rows) {
    control.replaceChildren(...rows.map(([value,label])=>{
        const option=el("option",label);option.value=value;return option;
    }));
}

export function openGuidedConsultation(store, patients, patientId, save) {
    const dialog=el("dialog"), form=el("form"), patient=select("paciente_id","Paciente",patients,patientId);
    const appointment=field("agendamento","Agendamento","select");
    const when=field("data","Data da consulta","date",{value:day(),required:true});
    const hour=field("hora","Hora da consulta","time",{value:localHour(),required:true});
    const kind=select("tipo","Tipo",["Consulta inicial","Consulta","Retorno","Teleconsulta"]);
    const goal=field("objetivo","Objetivo principal","text",{maxLength:200});
    const approach=field("abordagem","Abordagem nutricional","text",{maxLength:300});
    const deliver=check("entregue","Confirmar plano já entregue ao paciente");
    const plan=select("plano_id","Plano entregue (versão ativa)",[]);
    const returning=check("retorno","Agendar retorno");
    const future=new Date();future.setDate(future.getDate()+30);
    const returnDate=field("retorno_data","Data do retorno","date",{value:day(future)});
    const returnTime=field("retorno_hora","Hora do retorno","time",{value:"09:00"});
    const panes=[
        layout("fields",patient,appointment,when,hour,kind,goal,approach),
        layout("fields",note("anamnese","Registro da anamnese")),
        layout("fields",check("reavaliar","Registrar reavaliação em seguida no prontuário"),
            muted("A reavaliação aparece como pendência até registrar novas medidas.")),
        layout("fields",deliver,plan,check("atualizar_plano","Atualizar o plano após a consulta"),
            muted("Confirme a entrega somente se o paciente já recebeu a versão selecionada.")),
        layout("fields",note("observacoes","Orientações combinadas")),
        layout("fields",returning,returnDate,returnTime),
    ];
    const progress=el("p","","muted"), title=el("h2"), error=el("p","","error");
    dialog.setAttribute("aria-label","Consulta guiada");
    error.setAttribute("role","alert");
    const back=button("Voltar",()=>{index--;renderStep();}), cancel=button("Cancelar",()=>dialog.close());
    const advance=el("button","Avançar","primary");advance.type="submit";
    let index=0, submitting=false;

    const reflect=(flag,fields)=>{
        for (const label of fields) {
            label.hidden=!flag.lastChild.checked;
            label.lastChild.disabled=label.hidden;
            label.lastChild.required=!label.hidden;
        }
    };
    const updateAppointment=()=>{
        const selected=store.get(appointment.lastChild.value);
        if (!selected) return;
        const value=vals(selected);
        when.lastChild.value=value.data||day();
        hour.lastChild.value=value.hora||localHour();
        if (value.tipo) kind.lastChild.value=value.tipo;
        if (!kind.lastChild.value) kind.lastChild.value="Consulta";
        goal.lastChild.value=value.objetivo||"";
        approach.lastChild.value=value.abordagem||"";
    };
    const updatePatient=()=>{
        const id=patient.lastChild.value;
        const appointments=store.related("consultas",id).filter(row=>["Agendada","Remarcada"].includes(vals(row).status));
        const activePlans=store.related("planos",id).filter(row=>vals(row).status==="Ativo");
        options(appointment.lastChild,[["","Nova consulta sem agendamento"],...appointments.map(row=>[
            row.id,date(vals(row).data)+" · "+vals(row).hora+" · "+vals(row).tipo,
        ])]);
        options(plan.lastChild,[["","Selecione o plano"],...activePlans.map(row=>[row.id,vals(row).nome+" · versão "+(vals(row).version_no||1)])]);
        deliver.lastChild.checked=false;
        reflect(deliver,[plan]);
    };
    function renderStep() {
        panes.forEach((pane,i)=>pane.hidden=i!==index);
        progress.textContent="Etapa "+(index+1)+" de "+stepNames.length;
        title.textContent=stepNames[index];
        back.disabled=index===0;
        advance.textContent=index===panes.length-1?"Concluir consulta":"Avançar";
        error.textContent="";
        panes[index].querySelector("input,select,textarea")?.focus();
    }

    patient.lastChild.addEventListener("change",updatePatient);
    appointment.lastChild.addEventListener("change",updateAppointment);
    deliver.lastChild.addEventListener("change",()=>reflect(deliver,[plan]));
    returning.lastChild.addEventListener("change",()=>reflect(returning,[returnDate,returnTime]));
    updatePatient();
    reflect(returning,[returnDate,returnTime]);
    form.noValidate=true;
    form.append(el("h1","Consulta guiada"),progress,title,...panes,error,toolbar(back,cancel,advance));
    dialog.append(form);
    form.addEventListener("submit",async event=>{
        event.preventDefault();
        if (submitting || [...panes[index].querySelectorAll("input,select,textarea")]
            .some(control=>!control.disabled && !control.reportValidity())) return;
        if (index<panes.length-1) {index++;renderStep();return;}
        const fields=data(form);
        submitting=advance.disabled=back.disabled=cancel.disabled=true;
        error.textContent="";
        try {
            await save(fields,()=>guidedConsultation(store,fields));
            dialog.close();
        } catch(issue) {error.textContent=issue.message;}
        finally {submitting=advance.disabled=back.disabled=cancel.disabled=false;}
    });
    dialog.addEventListener("cancel",event=>{if (submitting) event.preventDefault();});
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
    renderStep();
}
