import {el, toolbar, button, vals, date, day, table, num, refs} from "./ui.mjs";

const token=/{{\s*([a-zA-Z0-9_.]+)\s*}}/g;
export const templateStyles=[
    ["clean_clinical","Clínico clean"],["minimal","Minimal"],
    ["modern_teal","Moderno teal"],["materno_infantil","Materno-infantil"],
];
export const sections=[
    ["patient","Identificação"],["anamnesis","Anamnese"],["assessment","Avaliações"],
    ["evolution","Evolução"],["plan","Planos alimentares"],["labs","Exames laboratoriais"],
    ["packs","Acompanhamentos"],["timeline","Linha do tempo"],
];

export function renderTemplate(content, context) {
    return String(content).replace(token,(_,name)=>{
        let value=context;
        for(const part of name.split(".")) value=value && Object.hasOwn(value,part) ? value[part] : null;
        return value==null || typeof value==="object" ? "" : String(value);
    });
}

function ident(store) {
    const values=new Map(store.list("configuracoes").map(row=>[vals(row).chave,vals(row).valor]));
    const read=key=>{
        const value=values.get(key);
        if(value==null) return "";
        try {
            const parsed=JSON.parse(value);
            return ["string","number"].includes(typeof parsed)?String(parsed):"";
        } catch {return String(value);}
    };
    return [read("clinica_nome"),[read("profissional_nome"),read("profissional_crn")].filter(Boolean).join(" · "),
        [read("profissional_telefone"),read("profissional_email")].filter(Boolean).join(" | ")].filter(Boolean);
}

export function templates(store, type) {
    return store.list("document_templates").filter(row=>vals(row).tipo===type && vals(row).ativo!==0)
        .sort((a,b)=>Number(Boolean(vals(b).is_default))-Number(Boolean(vals(a).is_default))||
            String(vals(a).nome).localeCompare(String(vals(b).nome),"pt-BR"));
}

export function preview(title, nodes, style, archive) {
    const paper=el("article","","print-preview"), dialog=el("dialog","","print-dialog");
    paper.dataset.template=templateStyles.some(([key])=>key===style)?style:"clean_clinical";
    paper.append(el("h1",title),...nodes);
    const output=paper.cloneNode(true);
    output.classList.add("print-output");
    const status=el("p","","error");
    status.setAttribute("role","alert");
    const close=button("Fechar",()=>dialog.close());
    let file, archived=false;
    const exportPDF=button("Salvar PDF no prontuário",async ()=>{
        exportPDF.disabled=close.disabled=true;
        status.textContent="";
        try {
            if (!file) {
                const {makePDF}=await import("./pdf-file.mjs");
                const date=day(), name=title.normalize("NFD").replace(/\p{Diacritic}/gu,"")
                    .replace(/[^a-z0-9]+/gi,"-").toLowerCase().replace(/^-|-$/g,"").slice(0,70);
                file=new File([await makePDF(paper,title,date)],name+"-"+date+".pdf",{type:"application/pdf"});
            }
            if (!archived){await archive(file);archived=true;}
            const url=URL.createObjectURL(file), link=el("a");
            link.href=url;link.download=file.name;
            document.body.append(link);link.click();link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            exportPDF.textContent="Baixar PDF novamente";
        } catch(error){status.textContent=error.message;}
        finally {exportPDF.disabled=close.disabled=false;}
    },"primary");
    dialog.append(paper,status,toolbar(close,...(archive?[exportPDF]:[])));
    dialog.addEventListener("cancel",event=>{if(exportPDF.disabled)event.preventDefault();});
    dialog.setAttribute("aria-label","Prévia de impressão");
    dialog.addEventListener("close",()=>{output.remove();dialog.remove();},{once:true});
    document.body.append(dialog,output);dialog.showModal();
}

export function printPlan(store,plan,items,totals,template,archive) {
    const values=vals(plan),patient=vals(store.get(refs(plan).paciente_id));
    const note=template?renderTemplate(vals(template).conteudo,{paciente:patient,data:date(values.data),conteudo:values.observacoes||""}):
        [patient.nome,date(values.data),values.observacoes].filter(Boolean).join("\n");
    preview(values.nome,[...ident(store).map(line=>el("p",line,"print-identity")),el("p",note,"preserve"),
        table(["Refeição","Alimento ou receita","Quantidade"],items.map(row=>{
            const link=refs(row), item=vals(store.get(link.alimento_id||link.receita_id));
            return [vals(row).refeicao,item.descricao||item.nome,link.receita_id?num(vals(row).quantidade_porcoes)+" porções":num(vals(row).quantidade_g)+" g"];
        })),el("p",num(totals.kcal)+" kcal · "+num(totals.proteina)+" g de proteína · "+num(totals.carboidrato)+" g de carboidratos")],
        vals(template).style_key,archive);
}

export function printReport(store, patient, included, template, archive) {
    const v=vals(patient), readings=store.related("avaliacoes",patient.id), nodes=[];
    for (const [key,label] of sections) {
        if (!included.has(key)) continue;
        let content;
        const map=(entity, fn)=>store.related(entity,patient.id).map(row=>fn(vals(row)));
        switch(key) {
            case "patient": content=el("p",[v.nome,date(v.data_nascimento),v.telefone,v.email].filter(Boolean).join(" · ")); break;
            case "anamnesis": content=table(["Data","Registro"],map("anamneses_paciente",data=>[date(data.data),data.conteudo]));break;
            case "assessment":
            case "evolution": content=table(["Data","Peso (kg)","IMC","Gordura (%)"],readings.map(row=>
                [date(vals(row).data),num(vals(row).peso),num(vals(row).imc),num(vals(row).pg_final)]));break;
            case "plan": content=table(["Data","Plano","Meta VET"],map("planos",data=>[date(data.data),data.nome,num(data.vet_meta)]));break;
            case "labs": content=table(["Data","Painel","Resultados"],store.related("lab_panels",patient.id).map(panel=>{
                const results=store.list("lab_results").filter(row=>refs(row).panel_id===panel.id);
                return [date(vals(panel).data_coleta),vals(panel).nome,results.map(row=>{
                    const d=vals(row);return [d.marker_name,d.value_text||num(d.value_numeric),d.unit].filter(Boolean).join(" ");
                }).join(" · ")];
            }));break;
            case "packs": content=table(["Acompanhamento","Data","Observações"],map("clinical_pack_records",data=>[
                data.pack_slug,date(data.record_date),data.notes]));break;
            case "timeline": content=table(["Data","Evento"],map("timeline_events",data=>[date(data.event_date),data.title]));break;
        }
        nodes.push(el("h2",label),content);
    }
    const intro=template?renderTemplate(vals(template).conteudo,{
        paciente:included.has("patient")?v:{},data:date(day()),conteudo:"",
    }):"";
    preview("Relatório clínico nutricional",[...ident(store).map(line=>el("p",line,"print-identity")),
        ...(intro?[el("p",intro,"preserve")]:[]),...nodes],vals(template).style_key,archive);
}
