import {portalClinic} from "./portal-clinic.mjs";
import {statusTone, quickRange} from "./visual.mjs";
import {importPage} from "./import-center.mjs";
import {specialtiesCard} from "./specialties.mjs";
import {operation, scheduleSeries, assessmentBatch, planBatch, recurrenceOptions} from "./flows.mjs";
import {openGuidedConsultation} from "./guided.mjs";
import {preview, printPlan, printReport, renderTemplate, sections, templateStyles, templates} from "./print.mjs";
import {assessment, factors, folds, formulas, nutrients, planTotals} from "./clinical.mjs";
import {el, button, layout, toolbar, grid, muted, card, heading, table, field, edit, vals, refs, date, num, day, byDate} from "./ui.mjs";

const sex = [["F", "Feminino"], ["M", "Masculino"]];
const types = ["Consulta", "Retorno", "Teleconsulta"];
const statuses = ["Agendada", "Realizada", "Faltou", "Cancelada", "Remarcada"];
const meals = ["Café da manhã", "Lanche da manhã", "Almoço", "Lanche da tarde", "Jantar", "Ceia"];
const anamnesisFields = ["Queixa principal","Objetivo","Histórico clínico","Medicamentos e suplementos",
    "Alergias/intolerâncias","Rotina alimentar","Sono e estresse","Atividade física","Hábito intestinal","Observações e conduta"];
const required = {required:true};
const text = (key, title, value = "", settings = {}) => field(key, title, "text", {value,...settings});
const area = (key, title, value = "") => field(key,title,"textarea",{value:value ?? ""});
const when = (key, title, value = day()) => field(key,title,"date",{value:value ?? "",required:true});
const numeric = (key, title, value, min = 0, max) => field(key,title,"number",{value:value ?? "",step:"any",min,...(max != null && {max})});
const select = (key, title, options, value) => field(key,title,"select",{options,...(value && {value}), required:true});
const ordered = (rows, field) => [...rows].sort((a,b) => String(vals(a)[field] || "").localeCompare(String(vals(b)[field] || ""), "pt-BR"));
const email = value => field("email","E-mail","email",{value:value ?? ""});
const asTime = record => [vals(record).data, vals(record).hora].join(" ");
const related = (store, entity, key, id) => store.list(entity).filter(record => refs(record)[key] === id);

export function workspace({store, commit, upload, download, openPatient, notify, atomicAction, atomicEnabled, portalRequest}) {
    const patients = (archived = false) => ordered(store.list("pacientes").filter(record => Boolean(vals(record).arquivado_em) === archived), "nome");
    const patientName = record => vals(store.get(refs(record).paciente_id)).nome || "Paciente indisponível";
    const patientOptions = () => patients().map(record => [record.id, vals(record).nome]);
    const save = (entity, values, links, old, file) => commit(operation(entity, values, links, old, file));
    function guided(patientId) {
        const choices=patientOptions();
        if (!choices.length) return notify("Cadastre um paciente antes de iniciar uma consulta.");
        if (!atomicEnabled()) return notify("A consulta guiada depende da rota de gravação atômica e da conta vinculada ao desktop.");
        openGuidedConsultation(store,choices,patientId,atomicAction());
    }

    function patientEditor(current) {
        const value = vals(current);
        edit(current ? "Editar paciente" : "Novo paciente", [
            text("nome", "Nome", value.nome, required), select("sexo", "Sexo", sex, value.sexo),
            field("data_nascimento","Nascimento","date",{value:value.data_nascimento ?? "",max:day()}),
            field("telefone","Telefone","tel",{value:value.telefone ?? ""}), email(value.email),
            area("observacoes","Observações",value.observacoes),
        ], async fields => {
            if (!fields.nome || fields.nome.length < 2) throw Error("Informe o nome do paciente.");
            if (fields.email && store.list("pacientes").some(row => row.id !== current?.id &&
                String(vals(row).email || "").toLowerCase() === fields.email.toLowerCase())) throw Error("Já existe um paciente com este e-mail.");
            if (fields.data_nascimento && store.list("pacientes").some(row => row.id !== current?.id &&
                String(vals(row).nome).toLowerCase() === fields.nome.toLowerCase() &&
                vals(row).data_nascimento === fields.data_nascimento)) throw Error("Já existe um paciente com este nome e nascimento.");
            const stamp = new Date().toISOString();
            const changes = {...fields, email:fields.email.toLowerCase(), data_nascimento:fields.data_nascimento || null, atualizado_em:stamp};
            if (!current) changes.criado_em = stamp;
            const id = await save("pacientes",changes,{},current);
            openPatient(id);
        }, current ? "Salvar" : "Cadastrar paciente");
    }

    function appointmentEditor(record, pid) {
        const value = vals(record), options = patientOptions();
        if (!pid && !options.length) return notify("Cadastre um paciente antes de agendar.");
        const prior = store.related("consultas", pid).filter(row => row.id !== record?.id);
        const recurrence=!record && atomicEnabled();
        const repeat=field("repeat","Recorrência","select",{options:[["","Não repetir"],...recurrenceOptions]});
        const until=field("until","Repetir até","date",{disabled:true});
        const atomic=recurrence?atomicAction():null;
        until.hidden=true;
        repeat.lastChild.addEventListener("change",()=>{
            until.hidden=!repeat.lastChild.value;
            until.lastChild.disabled=until.hidden;
            until.lastChild.required=!until.hidden;
        });
        edit(record ? "Editar consulta" : "Nova consulta", [
            ...(!pid ? [select("paciente_id","Paciente",options,refs(record).paciente_id)] : []),
            when("data","Data",value.data ?? day()), field("hora","Hora","time",{required:true,value:value.hora || "09:00"}),
            select("tipo","Tipo",types,value.tipo), field("duracao_min","Duração (min)","number",{min:5,max:1440,step:1,value:value.duracao_min ?? 60,required:true}),
            select("status","Status",statuses,value.status),
            ...(prior.length && !record ? [field("retorno_de_id","Retorno de","select",{options:[["","Selecione se aplicável"],...prior.map(row=>[row.id,date(vals(row).data)+" "+vals(row).hora]) ]})] : []),
            text("objetivo","Objetivo",value.objetivo), area("abordagem","Abordagem",value.abordagem),
            area("observacoes","Observações",value.observacoes),...(recurrence?[repeat,until]:[]),
        ], async ({paciente_id, retorno_de_id, repeat:frequency, until:end, ...values}) => {
            const links = {paciente_id:pid || paciente_id};
            if (retorno_de_id) links.retorno_de_id = retorno_de_id;
            if (values.status === "Realizada" && !value.finalizada_em) values.finalizada_em = new Date().toISOString();
            if (!frequency || !atomic) return save("consultas",values,links,record);
            if (values.status!=="Agendada") throw Error("Use o status Agendada para criar uma série.");
            await atomic({values,links,frequency,end},
                ()=>scheduleSeries(operation("consultas",values,links),frequency,end));
        });
    }

    function appointmentBadge(value) {
        const badge=el("span",value,"badge");badge.dataset.tone=statusTone(value);return badge;
    }
    function appointmentTable(records, includePatient = true) {
        return table(["Data","Hora",...(includePatient?["Paciente"]:[]),"Tipo","Status","Duração",""], [...records]
            .sort((a,b)=>asTime(a).localeCompare(asTime(b)))
            .map(row=>[date(vals(row).data),vals(row).hora,...(includePatient?[patientName(row)]:[]),vals(row).tipo,
                appointmentBadge(vals(row).status),vals(row).duracao_min,button("Editar",()=>appointmentEditor(row,refs(row).paciente_id))]));
    }

    function patientPage() {
        const filter = field("query","Buscar paciente","search",{placeholder:"Buscar paciente por nome"}), input = filter.lastChild;
        const archive = field("archive","Exibir","select",{options:[["active","Ativos"],["archive","Arquivados"]]});
        const result = layout("results");
        const render = () => result.replaceChildren(table(["Nome","Sexo","Nascimento","Telefone","Prontuário"],
            patients(archive.lastChild.value==="archive").filter(row=>vals(row).nome?.toLocaleLowerCase("pt-BR").includes(input.value.toLocaleLowerCase("pt-BR")))
                .map(row=>[vals(row).nome,sex.find(([id])=>id===vals(row).sexo)?.[1],date(vals(row).data_nascimento),vals(row).telefone,
                    button("Abrir prontuário",()=>openPatient(row.id))])));
        input.addEventListener("input",render);
        archive.lastChild.addEventListener("change",render);
        render();
        return [heading("Pacientes","Prontuário, avaliações, planos e evolução"),toolbar(filter,archive,
            button("Novo paciente",()=>patientEditor(),"primary"),button("Nova consulta",()=>appointmentEditor())),result];
    }

    function agendaPage() {
        const start = field("start","De","date",{value:day()});
        const endDate = new Date(); endDate.setDate(endDate.getDate()+30);
        const end = field("end","Até","date",{value:day(endDate)});
        const filter = field("status","Status","select",{options:[["","Todos"],...statuses]});
        const output = layout("results");
        const count=muted("");count.setAttribute("role","status");
        const apply = () => {
            const [min,max,status] = [start,end,filter].map(control=>control.lastChild.value);
            if(min && max && min>max){count.textContent="";output.replaceChildren(el("p","Informe um período válido.","error"));return;}
            const rows=store.list("consultas").filter(row=>(!min||vals(row).data>=min)&&(!max||vals(row).data<=max)&&(!status||vals(row).status===status));
            count.textContent=rows.length+" "+(rows.length===1?"consulta":"consultas")+" no período";
            output.replaceChildren(appointmentTable(rows));
        };
        const quick=toolbar(...[["Hoje",1],["7 dias",7],["30 dias",30]].map(([label,days])=>button(label,()=>{const [min,max]=quickRange(days);start.lastChild.value=min;end.lastChild.value=max;apply();})));
        for (const control of [start,end,filter]) control.lastChild.addEventListener("change",apply);
        apply();
        return [heading("Agenda","Consultas e retornos"),toolbar(start,end,filter,button("Agendar",()=>appointmentEditor(),"primary"),
            ...(atomicEnabled()?[button("Consulta guiada",()=>guided())]:[])),quick,count,output];
    }

    function evaluationEditor(patient, current=null) {
        const id = patient.id, last = store.related("avaliacoes",id).sort(byDate)[0];
        const prev = vals(current||last), reviewing=Boolean(current);
        const methods=["Estimativa antropométrica","Bioimpedância","Dobras cutâneas"];
        const preselected=reviewing && (prev.bia_pg!=null?methods[1]:
            folds.some(fold=>prev["dobra_"+fold]!=null)?methods[2]:methods[0]);
        const method=select("method","Método corporal",methods,preselected);
        const bio=numeric("bia_pg","Bioimpedância (% gordura)",reviewing?prev.bia_pg:null,1,80);
        const skin=folds.map((fold,i)=>numeric("dobra_"+fold,
            ["Tríceps","Bíceps","Subescapular","Suprailíaca","Abdominal","Coxa","Peitoral","Axilar","Panturrilha"][i]+" (mm)",
            reviewing?prev["dobra_"+fold]:null,.1,100));
        const visibility=()=>{
            const value=method.lastChild.value;
            bio.hidden=value!==methods[1];
            bio.lastChild.disabled=bio.hidden;
            bio.lastChild.required=!bio.hidden;
            for (const input of skin) {
                input.hidden=value!==methods[2];
                input.lastChild.disabled=input.hidden;
            }
        };
        method.lastChild.addEventListener("change",visibility);
        visibility();
        const atomic=atomicEnabled()?atomicAction():null;
        edit(reviewing?"Corrigir avaliação":"Nova avaliação", [
            when("data","Data",reviewing?prev.data:day()),numeric("peso","Peso (kg)",prev.peso,1,500),numeric("altura_cm","Altura (cm)",prev.altura_cm,30,250),
            numeric("cintura","Cintura (cm)",reviewing?prev.cintura:null),numeric("quadril","Quadril (cm)",reviewing?prev.quadril:null),
            numeric("pescoco","Pescoço (cm)",reviewing?prev.pescoco:null),
            select("atividade","Atividade",Object.keys(factors),prev.atividade),
            select("formula_tmb","Fórmula TMB",formulas,prev.formula_tmb),
            numeric("ajuste_pct","Ajuste energético (%)",prev.ajuste_pct ?? 0,-90,300),
            numeric("ptn_gkg","Proteína (g/kg)",prev.ptn_gkg ?? 1.2,0,5),numeric("lip_pct","Lipídios (%)",prev.lip_pct ?? 30,0,80),
            method,bio,...skin,
            area("observacoes","Observações",reviewing?prev.observacoes:""),
            ...(reviewing?[text("motivo","Motivo da correção","",required)]:[]),
        ], async ({method:_,motivo,...values}) => {
            values.ajuste_pct ??= 0; values.ptn_gkg ??= 1.2; values.lip_pct ??= 30;
            if (reviewing) {
                if (!motivo) throw Error("Informe o motivo da correção.");
                for(const fold of folds) values["dobra_"+fold] ??= null;
                values.bia_pg ??= null;
            }
            const patientData = vals(patient);
            const calculated = assessment(patientData.sexo,patientData.data_nascimento,values);
            if (Object.values(calculated).some(value=>typeof value==="number"&&!Number.isFinite(value))) {
                throw Error("Revise as medidas da avaliação.");
            }
            const measurements={...values,...calculated};
            if (atomic) await atomic({values,motivo},()=>assessmentBatch(store,id,measurements,{existing:current,motive:motivo}));
            else await save("avaliacoes",measurements,{paciente_id:id});
        }, "Calcular e salvar");
    }

    function anamnesisEditor(patient) {
        const copies = store.related("anamneses_paciente",patient.id);
        edit("Nova anamnese",[
            when("data","Data"),text("nome_modelo","Modelo","Consulta nutricional",required),
            ...anamnesisFields.map(name=>area(name,name)),
        ], ({data,nome_modelo,...answers}) => {
            if (!Object.values(answers).some(Boolean)) throw Error("Preencha pelo menos um campo.");
            const conteudo=Object.entries(answers).filter(([,value])=>value).map(([name,value])=>name+": "+value).join("\n");
            return save("anamneses_paciente", {data,nome_modelo,conteudo,tipo:nome_modelo,dados_json:JSON.stringify(answers),
                versao:Math.max(0,...copies.map(row=>Number(vals(row).versao)||0))+1},{paciente_id:patient.id});
        }, "Salvar nova versão");
    }

    function planEditor(patient,source) {
        const original=vals(source), atomic=atomicEnabled()?atomicAction():null;
        edit(source?"Criar versão do plano":"Novo plano alimentar",[
            text("nome","Nome do plano",original.nome,required),when("data","Data"),
            numeric("vet_meta","Meta de energia (kcal)",original.vet_meta),area("observacoes","Observações",original.observacoes),
        ], values=>{
            if (atomic) return atomic(values,()=>planBatch(store,patient.id,values,source));
            return save("planos",{...values,status:"Ativo",version_no:1},{paciente_id:patient.id});
        });
    }

    function mealEditor(plan, current) {
        const foods = ordered(store.list("alimentos"),"descricao");
        const recipes = ordered(store.list("receitas"),"nome");
        const old = vals(current), oldRef = refs(current), isRecipe = Boolean(oldRef.receita_id);
        if (!current && !foods.length && !recipes.length) return notify("Adicione alimentos à biblioteca antes de montar o plano.");
        const catalogue = [...foods.map(row=>["food:"+row.id,vals(row).descricao]),...recipes.map(row=>["recipe:"+row.id,vals(row).nome+" (receita)"])];
        edit(current ? "Editar item" : "Adicionar item",[
            select("refeicao","Refeição",meals,old.refeicao),
            ...(!current?[select("catalogue","Alimento ou receita",catalogue)]:[]),
            numeric("quantity",current ? (isRecipe?"Quantidade (porções)":"Quantidade (g)") : "Quantidade (g ou porções)",
                isRecipe ? old.quantidade_porcoes : old.quantidade_g ?? 100,.01),
        ], ({refeicao,catalogue:choice,quantity}) => {
            if (!(quantity > 0)) throw Error("Informe uma quantidade maior que zero.");
            const recipe = current ? isRecipe : choice.startsWith("recipe:");
            const itemRef = current ? oldRef : {
                plano_id:plan.id, [recipe?"receita_id":"alimento_id"]:choice.split(":")[1],
            };
            return save("plano_itens",{refeicao,quantidade_g:recipe?0:quantity,quantidade_porcoes:recipe?quantity:null},itemRef,current);
        });
    }

    function targetEditor(plan, current = null) {
        const v=vals(current);
        edit("Meta de nutriente", [
            select("nutriente","Nutriente",Object.entries(nutrients),v.nutriente),
            numeric("meta","Meta",v.meta),text("unidade","Unidade",v.unidade || "g"),
            numeric("limite_min","Limite mínimo",v.limite_min),numeric("limite_max","Limite máximo",v.limite_max),
        ], values => {
            if (!(values.meta>=0) || values.meta===null ||
                (values.limite_min!==null && values.limite_max!==null && values.limite_min>values.limite_max)) {
                throw Error("Informe uma meta válida e confira a ordem dos limites.");
            }
            const existing=related(store,"plano_metas","plano_id",plan.id).find(row=>vals(row).nutriente===values.nutriente);
            if (current && existing && existing.id!==current.id) throw Error("Já existe uma meta para esse nutriente.");
            return save("plano_metas",values,{plano_id:plan.id},current||existing);
        });
    }

    function substitutionEditor(plan, item) {
        const foods=ordered(store.list("alimentos"),"descricao");
        if (!foods.length) return notify("A biblioteca precisa conter pelo menos um alimento.");
        edit("Adicionar substituição",[
            select("food","Alimento alternativo",foods.map(row=>[row.id,vals(row).descricao])),
            numeric("quantidade_g","Quantidade (g)",100,.01),area("note","Observação"),
        ], ({food,...values})=>{
            if (!(values.quantidade_g>0)) throw Error("Informe a quantidade da substituição.");
            return save("plano_substituicoes",values,{plano_id:plan.id,plano_item_id:item.id,alternative_food_id:food});
        });
    }

    function planDetail(plan) {
        const byItem = related(store,"plano_itens","plano_id",plan.id);
        const totals = planTotals(store,plan.id);
        const substitutions = related(store,"plano_substituicoes","plano_id",plan.id);
        const target = related(store,"plano_metas","plano_id",plan.id);
        const distributions = related(store,"refeicao_metas","plano_id",plan.id);
        const values = vals(plan);
        const detail = el("details");
        detail.append(el("summary",values.nome),card(values.nome,
            toolbar(...(values.status==="Ativo"?[
                button("Adicionar item",()=>mealEditor(plan),"primary"),button("Definir meta",()=>targetEditor(plan)),
            ]:[]),...(atomicEnabled()?[button("Nova versão",()=>planEditor(store.patient(refs(plan).paciente_id),plan))]:[]),
            button("Imprimir plano",()=>withTemplate("Plano",template=>printPlan(store,plan,byItem,totals,template,archivePDF(refs(plan).paciente_id,"Plano alimentar"))))),
            muted([date(values.data),"Versão "+(values.version_no??1),values.status,values.observacoes].filter(Boolean).join(" · ")),
            grid(...Object.entries(nutrients).slice(0,4).map(([key,label])=>metric(label,num(totals[key])))),
            table(["Refeição","Alimento ou receita","Quantidade",""],byItem.map(row=>{
                const links=refs(row), values=vals(row), item=vals(store.get(links.alimento_id||links.receita_id));
                return [values.refeicao,item.descricao||item.nome,links.receita_id?num(values.quantidade_porcoes)+" porções":num(values.quantidade_g)+" g",
                    vals(plan).status!=="Ativo" ? null :
                        toolbar(button("Editar item",()=>mealEditor(plan,row)),button("Adicionar substituição",()=>substitutionEditor(plan,row)))];
            })),
            ...(target.length?[el("h3","Metas de nutrientes"),table(["Nutriente","Calculado","Meta",""],target.map(row=>
                [nutrients[vals(row).nutriente]||vals(row).nutriente,num(totals[vals(row).nutriente]),num(vals(row).meta),
                    values.status==="Ativo"?button("Editar meta",()=>targetEditor(plan,row)):null]))]:[]),
            ...(distributions.length?[el("h3","Distribuição por refeição"),table(["Refeição","VET (%)"],distributions.map(row=>
                [vals(row).refeicao,num(vals(row).percentual_vet)]))]:[]),
            ...(substitutions.length?[el("h3","Substituições"),table(["Alimento alternativo","Quantidade (g)","Observação"],substitutions.map(row=>
                [vals(store.get(refs(row).alternative_food_id)).descricao,num(vals(row).quantidade_g),vals(row).note]))]:[])
        ));
        return detail;
    }

    function withTemplate(type, open) {
        const choices=templates(store,type);
        if (!choices.length) return open(null);
        edit("Modelo de impressão",[
            select("template","Template",choices.map(row=>[row.id,vals(row).nome])),
        ], ({template})=>open(store.get(template)), "Abrir prévia");
    }

    function reportEditor(patient) {
        const choices=templates(store,"Relatório");
        edit("Gerar relatório clínico",[
            ...(choices.length?[select("template","Template",choices.map(row=>[row.id,vals(row).nome]))]:[]),
            ...sections.map(([key,label])=>field(key,label,"checkbox",{checked:true})),
        ], ({template,...flags})=>{
            const included=new Set(Object.keys(flags).filter(key=>flags[key]));
            if (!included.size) throw Error("Selecione pelo menos uma seção.");
            printReport(store,patient,included,template?store.get(template):null,archivePDF(patient.id,"Relatório"));
        }, "Abrir prévia");
    }

    function versions(record) {
        const history=related(store,"avaliacao_revisoes","avaliacao_id",record.id)
            .sort((a,b)=>vals(b).versao-vals(a).versao);
        if (!history.length) return muted("Sem versões");
        const details=el("details");
        details.append(el("summary",history.length+" versão(ões)"),table(["Versão","Motivo","Peso (kg)","IMC"],
            history.map(row=>{
                const value=vals(row);
                let snapshot={};
                try {snapshot=JSON.parse(value.snapshot_json)||{};} catch {}
                return [value.versao,value.motivo,num(snapshot.peso),num(snapshot.imc)];
            })));
        return details;
    }

    function archivePDF(patientId,type) {
        let metadata;
        return async file=>{
            metadata??=await upload(file);
            const existing=store.related("documentos_paciente",patientId).find(row=>
                row.payload.file?.hash===metadata.hash && vals(row).tipo===type);
            if (existing) return existing.id;
            return save("documentos_paciente",{tipo:type,nome_arquivo:file.name,data:day(),managed:1,sha256:metadata.hash},
                {paciente_id:patientId},null,metadata);
        };
    }

    function uploadEditor(patient, photo = false) {
        let baked, lastFile;
        edit(photo?"Adicionar foto":"Adicionar documento",[
            ...(photo?[area("observacao","Observação")]:
                [select("tipo","Tipo",["Documento","Avaliação","Plano","Orientação","Relatório","Outro"])]),
            when("data","Data"),field("attachment","Arquivo","file",{...required,...(photo&&{accept:"image/jpeg,image/png,image/webp"})}),
        ], async ({attachment,...values})=>{
            if (!attachment) throw Error("Selecione um arquivo.");
            if (photo && !["image/jpeg","image/png","image/webp"].includes(attachment.type)) {
                throw Error("Escolha uma foto JPEG, PNG ou WebP.");
            }
            if (attachment !== lastFile) {
                baked = await upload(attachment);
                lastFile = attachment;
            }
            await save(photo?"fotos_paciente":"documentos_paciente",
                photo?values:{...values,nome_arquivo:attachment.name,managed:1,sha256:baked.hash},
                {paciente_id:patient.id},null,baked);
        });
    }

    function labsCard(patient) {
        const panels=store.related("lab_panels",patient.id).sort((a,b)=>String(vals(b).data_coleta).localeCompare(String(vals(a).data_coleta)));
        function panelEditor() {
            const atomic=atomicEnabled()?atomicAction():null;
            edit("Novo painel de exames",[
                text("nome","Nome","Painel laboratorial",required),when("data_coleta","Data da coleta"),
                text("laboratorio","Laboratório"),area("observacoes","Observações"),
            ],values=>{
                const links={paciente_id:patient.id};
                if(!atomic)return save("lab_panels",values,links);
                return atomic(values,()=>{
                    const panel=operation("lab_panels",values,links);
                    return [panel,operation("timeline_events",{event_type:"laboratorio",event_date:values.data_coleta,
                        title:"Exames - "+values.nome},{...links,entity_id:panel.id})];
                });
            },"Criar painel");
        }
        function resultEditor(panel) {
            edit("Adicionar resultado",[
                text("marker_name","Marcador","",required),text("result","Valor","",required),
                text("unit","Unidade"),numeric("ref_min","Referência mínima",null,-1e9,1e9),
                numeric("ref_max","Referência máxima",null,-1e9,1e9),
                field("needs_review","Marcar para revisão","checkbox"),area("notes","Observações"),
            ],({result,needs_review,...values})=>{
                if(!result||!values.marker_name)throw Error("Informe o marcador e o resultado.");
                const {ref_min,ref_max}=values;
                if(ref_min!==null && ref_max!==null && ref_min>ref_max)throw Error("Confira a faixa de referência.");
                const parsed=Number(result.replace(",","."));
                const value_numeric=Number.isFinite(parsed)&&/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(result)?parsed:null;
                const flag=value_numeric===null?null:ref_min!==null&&value_numeric<ref_min?"baixo":
                    ref_max!==null&&value_numeric>ref_max?"alto":"normal";
                return save("lab_results",{...values,value_numeric,value_text:value_numeric===null?result:"",flag,
                    needs_review:Number(needs_review)},{panel_id:panel.id});
            },"Salvar resultado");
        }
        return card("Exames laboratoriais",button("Novo painel de exames",panelEditor),
            ...panels.map(panel=>{
                const v=vals(panel), details=disclosure(v.nome,[date(v.data_coleta),v.laboratorio,v.observacoes].filter(Boolean).join(" · "));
                details.append(button("Adicionar resultado",()=>resultEditor(panel)),
                    table(["Marcador","Valor","Unidade","Referência","Sinalização","Revisão"],related(store,"lab_results","panel_id",panel.id)
                        .map(row=>{
                            const item=vals(row);
                            const review=item.reviewed_at?"Revisado":item.needs_review?button("Marcar revisado",()=>edit("Confirmar revisão",[],
                                ()=>save("lab_results",{needs_review:0,reviewed_at:new Date().toISOString()},{},row),"Marcar revisado")):"—";
                            return [item.marker_name,item.value_numeric==null?item.value_text:num(item.value_numeric),item.unit,
                                item.ref_min!=null||item.ref_max!=null?[num(item.ref_min),num(item.ref_max)].join(" a "):"—",item.flag,review];
                        })));
                return details;
            }));
    }

    function patientRecord(id, active, selectTab) {
        const patient = store.patient(id);
        if (!patient) return [heading("Prontuário"),muted("Prontuário indisponível.")];
        const values = vals(patient);
        const tabs = ["Resumo","Consulta","Avaliações","Plano alimentar","Evolução","Arquivos","Acompanhamento"];
        const readings = store.related("avaliacoes",id).sort(byDate);
        const appointments = store.related("consultas",id);
        const history = store.related("timeline_events",id).sort(byDate);
        const actions = toolbar(button("Nova consulta",()=>appointmentEditor(null,id),"primary"),
            button("Editar paciente",()=>patientEditor(patient)));
        if (values.arquivado_em) actions.append(button("Reativar paciente",()=>archive(patient,false)));
        else actions.append(button("Arquivar paciente",()=>archive(patient,true)));
        const wrapper = layout("record",heading(values.nome,[date(values.data_nascimento),values.telefone].filter(Boolean).join(" · ")),actions,
            tabBar(tabs,active,selectTab));
        if (active==="Resumo") {
            const current = vals(readings[0]), plans = store.related("planos",id);
            wrapper.append(grid(metric("Último peso",current.peso!=null?num(current.peso)+" kg":"—"),
                metric("IMC",num(current.imc)),metric("Planos",plans.length),metric("Consultas",appointments.length)),
                card("Dados do paciente",el("p",values.email||"E-mail não informado"),el("p",values.observacoes||"Sem observações.")),
                card("Linha do tempo",table(["Data","Evento"],history.map(row=>[date(vals(row).event_date),vals(row).title]))),
                specialtiesCard(store,patient,atomicAction,atomicEnabled()));
        }
        if (active==="Consulta") {
            const notes = store.related("anamneses_paciente",id).sort(byDate);
            wrapper.append(card("Consultas",...(atomicEnabled() && !values.arquivado_em ?
                [button("Consulta guiada",()=>guided(id),"primary")]:[]),appointmentTable(appointments,false)),
                card("Anamneses",button("Nova anamnese",()=>anamnesisEditor(patient),"primary"),
                    ...notes.map(row=>disclosure([date(vals(row).data),vals(row).nome_modelo].join(" · "),vals(row).conteudo))));
        }
        if (active==="Avaliações") {
            wrapper.append(card("Avaliações",button("Nova avaliação",()=>evaluationEditor(patient),"primary"),
                table(["Data","Peso (kg)","IMC","Gordura (%)","VET (kcal)","Histórico",""],readings.map(row=>[date(vals(row).data),
                    num(vals(row).peso),num(vals(row).imc),num(vals(row).pg_final),num(vals(row).vet),versions(row),
                    atomicEnabled()?button("Corrigir avaliação",()=>evaluationEditor(patient,row)):null]))),
                labsCard(patient));
        }
        if (active==="Plano alimentar") {
            const plans=store.related("planos",id).sort(byDate);
            wrapper.append(card("Planos alimentares",button("Novo plano alimentar",()=>planEditor(patient),"primary"),
                ...(plans.length?plans.map(planDetail):[muted("Nenhum plano alimentar cadastrado.")])));
        }
        if (active==="Evolução") wrapper.append(grid(
            card("Evolução do peso",chart(readings,"peso","kg")),
            card("Evolução do IMC",chart(readings,"imc","")),
            card("Circunferência da cintura",chart(readings,"cintura","cm")),
            card("Gordura corporal",chart(readings,"pg_final","%"))));
        if (active==="Acompanhamento") wrapper.append(portalClinic(store,patient,portalRequest));
        if (active==="Arquivos") {
            const docs = store.related("documentos_paciente",id), photos = store.related("fotos_paciente",id);
            const fileRow = row=>[date(vals(row).data),vals(row).tipo||"Foto",vals(row).nome_arquivo||vals(row).observacao||"Foto",
                row.payload.file ? button("Baixar",()=>download(row)) : muted("Aguardando arquivo")];
            wrapper.append(card("Documentos e fotos",toolbar(button("Adicionar documento",()=>uploadEditor(patient),"primary"),
                button("Adicionar foto",()=>uploadEditor(patient,true)),button("Gerar relatório",()=>reportEditor(patient))),
                table(["Data","Tipo","Arquivo",""],[...docs,...photos].sort(byDate).map(fileRow))));
        }
        return [wrapper];
    }

    function archive(patient, archive) {
        edit(archive?"Arquivar paciente":"Reativar paciente",[],
            ()=>save("pacientes",{arquivado_em:archive?new Date().toISOString():null}, {}, patient),
            archive?"Arquivar":"Reativar");
    }

    function dashboardPage() {
        const today=day(), next=new Date();next.setDate(next.getDate()+7);
        const appointments=store.list("consultas"), active=patients();
        const current=appointments.filter(row=>vals(row).data===today&&vals(row).status!=="Cancelada");
        const returns=appointments.filter(row=>vals(row).data>today&&vals(row).data<=day(next)&&vals(row).tipo==="Retorno"&&vals(row).status==="Agendada");
        const pending=store.list("manual_pending_actions").filter(row=>!vals(row).resolved_at);
        const recent=[...active].sort((a,b)=>String(vals(b).atualizado_em||vals(b).criado_em||"").localeCompare(String(vals(a).atualizado_em||vals(a).criado_em||""))).slice(0,6);
        return [layout("page-heading",heading("Dashboard","Agenda, pendências e retornos • "+new Intl.DateTimeFormat("pt-BR",{dateStyle:"full"}).format(new Date())),button("Nova consulta",()=>appointmentEditor(),"primary")),
            grid(metric("Consultas de hoje",current.length),metric("Pacientes ativos",active.length),metric("Retornos próximos",returns.length),metric("Pendências registradas",pending.length)),
            grid(card("Agenda de hoje",appointmentTable(current)),card("Pacientes recentes",...(recent.length?recent.map(row=>
                layout("list-item",el("strong",vals(row).nome),button("Abrir prontuário",()=>openPatient(row.id)))):[muted("Nenhum paciente ativo.")]))),
            grid(card("Próximos retornos",appointmentTable(returns)),card("Pendências registradas",table(["Paciente","Ação","Prazo"],
                pending.map(row=>[patientName(row),vals(row).title,date(vals(row).due_date)]))))];
    }

    const catalogue = {
        Alimentos:["alimentos","descricao",["Descrição","kcal","Proteína (g)","Carboidrato (g)","Lipídios (g)","Origem"]],
        Receitas:["receitas","nome",["Nome","Categoria","Porções"]],
        Templates:["document_templates","nome",["Nome","Tipo"]],
        Protocolos:["clinical_protocols","titulo",["Título","Versão","Fonte"]],
        "Planos modelo":["planos_modelo","nome",["Nome","Categoria","VET alvo"]],
    };

    function recipeEditor(recipe) {
        const old=vals(recipe);
        edit(recipe?"Editar receita":"Nova receita",[
            text("nome","Nome",old.nome,required),text("categoria","Categoria",old.categoria),
            numeric("porcoes","Porções",old.porcoes??1,1),text("tags","Tags",old.tags),
            area("modo_preparo","Modo de preparo",old.modo_preparo),
        ], values=>{
            if (!values.nome || !(values.porcoes>=1)) throw Error("Informe o nome e o número de porções.");
            return save("receitas",values,{},recipe);
        });
    }

    function ingredientEditor(owner,entity,key,row) {
        const foods=ordered(store.list("alimentos"),"descricao");
        if (!foods.length) return notify("Adicione um alimento à biblioteca.");
        const item=vals(row), model=entity==="planos_modelo_itens";
        edit(row?"Editar ingrediente":"Adicionar ingrediente",[
            ...(model?[text("refeicao","Refeição",item.refeicao,required)]:[]),
            select("alimento_id","Alimento",foods.map(food=>[food.id,vals(food).descricao]),refs(row).alimento_id),
            numeric("quantidade_g","Quantidade (g)",item.quantidade_g??100,.01),
        ],({alimento_id,...values})=>{
            if (!(values.quantidade_g>0)) throw Error("Informe a quantidade.");
            return save(entity,values,{[key]:owner.id,alimento_id},row);
        });
    }

    function ingredients(owner,entity,key) {
        const rows=related(store,entity,key,owner.id), model=key==="modelo_id";
        return [
            button("Adicionar ingrediente",()=>ingredientEditor(owner,entity,key)),
            ...(rows.length?[table([...(model?["Refeição"]:[]),"Ingrediente","Quantidade (g)",""],rows.map(row=>[
                ...(model?[vals(row).refeicao]:[]),vals(store.get(refs(row).alimento_id)).descricao,num(vals(row).quantidade_g),
                toolbar(button("Editar ingrediente",()=>ingredientEditor(owner,entity,key,row)),
                    button("Remover ingrediente",()=>edit("Remover ingrediente",[],
                        ()=>commit(operation(entity,{},{},row,null,true)),"Remover"))),
            ]))]:[]),
        ];
    }

    function recipeDetail(recipe) {
        const detail=disclosure(vals(recipe).nome,vals(recipe).modo_preparo);
        detail.append(button("Editar receita",()=>recipeEditor(recipe)),...ingredients(recipe,"receita_ingredientes","receita_id"));
        return detail;
    }

    function modelEditor(row) {
        const model=vals(row);
        edit(row?"Editar plano modelo":"Novo plano modelo",[
            text("nome","Nome",model.nome,required),text("categoria","Categoria",model.categoria),
            numeric("vet_alvo","VET alvo",model.vet_alvo),area("descricao","Descrição",model.descricao),
        ],values=>save("planos_modelo",values,{},row));
    }

    function modelDetail(row) {
        const detail=disclosure(vals(row).nome,vals(row).descricao);
        detail.append(button("Editar modelo",()=>modelEditor(row)),...ingredients(row,"planos_modelo_itens","modelo_id"));
        return detail;
    }

    function protocolEditor(row) {
        const old=vals(row), atomic=atomicEnabled()?atomicAction():null;
        edit("Nova versão de protocolo",[
            text("slug","Identificador",old.slug,required),text("versao","Versão","",required),
            text("titulo","Título",old.titulo,required),text("fonte","Fonte",old.fonte),
            text("publico_alvo","População-alvo",old.publico_alvo),
            field("conteudo","Conteúdo","textarea",{value:old.conteudo||"",required:true,maxLength:20000}),
        ],values=>{
            if (store.list("clinical_protocols").some(record=>vals(record).slug===values.slug &&
                vals(record).versao===values.versao)) throw Error("Esta versão já existe. Informe uma nova versão.");
            if (!atomic) throw Error("Atualize a conexão com o servidor para versionar o protocolo.");
            return atomic(values,()=>[operation("clinical_protocols",{...values,ativo:1,created_at:new Date().toISOString()},{})]);
        });
    }

    function templateEditor(record) {
        const old=vals(record), atomic=atomicEnabled()?atomicAction():null;
        edit(record?"Editar template":"Novo template",[
            text("nome","Nome",old.nome,required),
            select("tipo","Tipo",["Avaliação","Plano","Orientação","Receita","Encaminhamento","Evolução","Relatório"],old.tipo),
            select("style_key","Estilo",templateStyles,old.style_key),
            text("specialty_tags","Especialidades",old.specialty_tags),
            ...(atomic?[field("is_default","Usar como template padrão do tipo","checkbox",{checked:Boolean(old.is_default)})]:[]),
            field("conteudo","Conteúdo","textarea",{value:old.conteudo??"",required:true,maxLength:10000}),
        ], ({is_default,...fields})=>{
            const stamp=new Date().toISOString();
            const values={...fields,ativo:old.ativo??1,updated_at:stamp,is_default:Number(is_default??old.is_default??0),
                ...(record?{}:{created_at:stamp})};
            if (!atomic) return save("document_templates",values,{},record);
            return atomic({is_default,fields},()=>{
                const reset=values.is_default?store.list("document_templates").filter(row=>
                    row.id!==record?.id && vals(row).tipo===values.tipo && vals(row).is_default):[];
                return [operation("document_templates",values,{},record),
                    ...reset.map(row=>operation("document_templates",{is_default:0,updated_at:stamp},{},row))];
            });
        });
    }

    function generateTemplate(record) {
        const options=patientOptions(), tpl=vals(record);
        if(!options.length) return notify("Cadastre um paciente antes de gerar o documento.");
        edit("Gerar documento",[
            select("patient","Paciente",options),area("conteudo","Conteúdo"),text("destino","Destino"),
        ],({patient,conteudo,destino})=>{
            const body=renderTemplate(tpl.conteudo,{paciente:vals(store.patient(patient)),data:day(),conteudo,destino});
            return preview(tpl.nome,[el("p",body,"preserve")],tpl.style_key,archivePDF(patient,tpl.tipo));
        },"Abrir prévia");
    }

    function libraryPage(active, changeTab) {
        const header=[heading("Biblioteca","Alimentos, receitas, modelos e protocolos"),
            tabBar([...Object.keys(catalogue),"Central de importação"],active,changeTab)];
        if(active==="Central de importação")return [...header,importPage(store,atomicAction,atomicEnabled())];
        const [entity,title,columns]=catalogue[active];
        const search=field("query","Buscar","search");
        const results=layout("results");
        const apply=()=>{
            const term=search.lastChild.value.toLocaleLowerCase("pt-BR");
            const records=ordered(store.list(entity),title).filter(row=>String(vals(row)[title]||"").toLocaleLowerCase("pt-BR").includes(term));
            results.replaceChildren(table(columns, records.map(row=>{
                const v=vals(row);
                if (entity==="alimentos") return [layout("template-row",el("span",v.descricao),
                    ...(v.origem==="Personalizado"||v.origem==="Importado"?[button("Editar alimento",()=>foodEditor(row))]:[])),
                    num(v.kcal),num(v.proteina),num(v.carboidrato),num(v.lipideos),v.origem];
                if (entity==="receitas") return [recipeDetail(row),v.categoria,num(v.porcoes)];
                if (entity==="document_templates") return [
                    layout("template-row",disclosure(v.nome,v.conteudo),button("Editar template",()=>templateEditor(row)),
                        button("Gerar documento",()=>generateTemplate(row))),v.tipo+(v.is_default?" · Padrão":""),
                ];
                if (entity==="clinical_protocols") return [layout("template-row",disclosure(v.titulo,v.conteudo),
                    ...(atomicEnabled()?[button("Nova versão",()=>protocolEditor(row))]:[])),v.versao,v.fonte];
                return [modelDetail(row),v.categoria,num(v.vet_alvo)];
            })));
        };
        search.lastChild.addEventListener("input",apply);apply();
        const create={alimentos:["Novo alimento",foodEditor],receitas:["Nova receita",recipeEditor],
            document_templates:["Novo template",templateEditor],planos_modelo:["Novo plano modelo",modelEditor],
            ...(atomicEnabled()&&{clinical_protocols:["Novo protocolo",protocolEditor]})}[entity];
        const add=create?button(create[0],()=>create[1](),"primary"):null;
        return [...header,toolbar(search,...(add?[add]:[]),
            ...(entity==="alimentos"?[button("Importar alimentos",()=>changeTab("Central de importação"))]:[])),results];
    }

    function foodEditor(row) {
        const old=vals(row);
        if(row&&(old.nd_source_json||["USDA","Open Food Facts","TACO"].includes(old.origem)))return notify("Este alimento tem composição de fonte versionada. Cadastre um alimento personalizado em vez de alterar o original.");
        edit(row?"Editar alimento":"Novo alimento",[
            text("descricao","Descrição",old.descricao,required),text("categoria","Categoria",old.categoria),
            ...Object.entries(nutrients).map(([key,label])=>numeric(key,label,old[key])),
        ], values=>save("alimentos",{...values,origem:old.origem||"Personalizado"},{},row));
    }

    return {dashboardPage,patientPage,patientRecord,agendaPage,libraryPage};
}

const metric = (label,value) => layout("card metric-card",muted(label),el("strong",value,"metric"));
function disclosure(title,text) {
    const details=el("details");details.append(el("summary",title),el("p",text||"Sem conteúdo.","preserve"));
    return details;
}
export function tabBar(items, active, select) {
    const tabs=layout("tabs");
    tabs.setAttribute("aria-label","Seções");
    for (const item of items) {
        const b=button(item,()=>select(item),item===active?"primary":"");
        b.setAttribute("aria-pressed",String(item===active));tabs.append(b);
    }
    return tabs;
}

function chart(records,key,unit) {
    const points=records.filter(row=>Number.isFinite(vals(row)[key])&&/^\d{4}-\d{2}-\d{2}$/.test(vals(row).data)).sort((a,b)=>byDate(b,a));
    if (!points.length) return muted("Nenhuma medida registrada.");
    const values=points.map(row=>vals(row)[key]), dates=points.map(row=>Date.parse(vals(row).data));
    const min=Math.min(...values),max=Math.max(...values),start=dates[0],end=dates.at(-1);
    const svg=(tag,attributes={})=>{
        const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
        for(const [k,v] of Object.entries(attributes))node.setAttribute(k,v);
        return node;
    };
    const graph=svg("svg",{viewBox:"0 0 520 185",class:"chart",role:"img",
        "aria-label":points.map((record,i)=>date(vals(record).data)+" "+num(values[i])+" "+unit).join(", ")});
    const x=i=>start===end?260:42+(dates[i]-start)/(end-start)*448;
    const y=value=>max===min?76:136-(value-min)/(max-min)*118;
    graph.append(svg("line",{x1:42,y1:136,x2:490,y2:136,class:"axis"}),
        svg("polyline",{points:values.map((value,i)=>x(i)+","+y(value)).join(" "),class:"series"}));
    for(const [i,value] of values.entries()){
        const dot=svg("circle",{cx:x(i),cy:y(value),r:4}),tip=svg("title");
        tip.textContent=date(vals(points[i]).data)+" · "+num(value)+" "+unit;dot.append(tip);graph.append(dot);
    }
    for(const i of new Set([0,points.length-1])) {
        const label=svg("text",{x:x(i),y:161,"text-anchor":start===end?"middle":i===0?"start":"end"});
        label.textContent=date(vals(points[i]).data);graph.append(label);
    }
    return layout("chart-area",graph,muted("Última medida "+num(values.at(-1))+" "+unit));
}
