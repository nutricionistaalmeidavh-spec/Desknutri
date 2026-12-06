import {operation,maxAtomicRecords} from "./flows.mjs";
import {button,card,day,edit,el,field,layout,muted,refs,table,toolbar,vals} from "./ui.mjs";

const labels={patients:"Pacientes",assessments:"Avaliações",labs:"Exames laboratoriais",foods:"Alimentos"};
const aliases={nome_completo:"nome",paciente:"nome",paciente_nome:"nome",genero:"sexo",genero_sexo:"sexo",
    nascimento:"data_nascimento",data_de_nascimento:"data_nascimento",celular:"telefone",whatsapp:"telefone",e_mail:"email",
    paciente_email:"email",observacao:"observacoes",notas:"observacoes",id_paciente:"paciente_id",
    data_avaliacao:"data",data_da_avaliacao:"data",peso_kg:"peso",altura:"altura_cm",gordura:"pg_final",gordura_corporal:"pg_final",
    data_da_coleta:"data_coleta",coleta:"data_coleta",panel:"painel",grupo_exames:"painel",exame:"marcador",analito:"marcador",
    resultado:"valor",unit:"unidade",referencia_min:"ref_min",minimo:"ref_min",referencia_max:"ref_max",maximo:"ref_max"};
const key=value=>{
    const name=String(value??"").normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().trim()
        .replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
    return Object.hasOwn(aliases,name)?aliases[name]:name;
};
const plain=value=>value instanceof Date?value.toISOString().slice(0,10):String(value??"").trim();
const fold=value=>plain(value).toLocaleLowerCase("pt-BR");
const numeric=value=>{
    const text=plain(value).replace(",",".");
    if(!text)return null;
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)||!Number.isFinite(Number(text))) {
        throw Error("Número inválido: "+text);
    }
    return Number(text);
};
const iso=value=>{
    if(!value)return "";
    const days=value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const date=days?days[3]+"-"+days[2]+"-"+days[1]:value;
    const stamp=new Date(date+"T00:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+stamp)||stamp.toISOString().slice(0,10)!==date) {
        throw Error("Data inválida: "+value);
    }
    return date;
};

function csvRows(text,separator) {
    const rows=[];
    let row=[], cell="", quoted=false, closed=false;
    const push=()=>{row.push(cell);cell="";closed=false;};
    for(let index=0;index<text.length;index++){
        const char=text[index];
        if(quoted){
            if(char==='"' && text[index+1]==='"'){cell+='"';index++;}
            else if(char==='"'){quoted=false;closed=true;}
            else cell+=char;
        }else if(char===separator)push();
        else if(char==="\n"||char==="\r"){
            if(char==="\r"&&text[index+1]==="\n")index++;
            push();rows.push(row);row=[];
        }else if(char==='"'&&!cell&&!closed)quoted=true;
        else if(!closed)cell+=char;
        else if(char!==" "&&char!=="\t")throw Error("Aspas inválidas no CSV.");
    }
    if(quoted)throw Error("Há um campo aberto entre aspas.");
    if(row.length||cell||closed){push();rows.push(row);}
    return rows;
}
export function parseCSV(raw) {
    const text=raw.replace(/^\uFEFF/,"");
    const header=text.split(/\r?\n/,1)[0];
    const unquoted=header.replace(/"(?:[^"]|"")*"/g,"");
    const separator=[",",";","\t"].map(value=>[value,unquoted.split(value).length])
        .sort((a,b)=>b[1]-a[1])[0][0];
    return csvRows(text,separator);
}

async function readFile(file) {
    if(!file||file.size>10*1024*1024)throw Error("Selecione um arquivo de até 10 MiB.");
    if(/\.csv$/i.test(file.name))return parseCSV(await file.text());
    if(!/\.xlsx$/i.test(file.name))throw Error("Selecione um CSV ou XLSX.");
    return new Promise((resolve,reject)=>{
        const worker=new Worker("./xlsx-worker.mjs",{type:"module"});
        const finish=(fn,value)=>{clearTimeout(timer);worker.terminate();fn(value);};
        const fail=message=>finish(reject,Error(message));
        const timer=setTimeout(()=>fail("Tempo de leitura do XLSX excedido."),15000);
        worker.onmessage=({data})=>data.error?fail(data.error):finish(resolve,data.rows);
        worker.onerror=()=>fail("Não foi possível ler o XLSX.");
        worker.postMessage(file);
    });
}

function matchPatient(row,patients) {
    const candidates=predicate=>patients.filter(patient=>predicate(vals(patient),patient));
    const only=(matches,message)=>{
        if(matches.length>1)throw Error(message);
        return matches[0];
    };
    const name=fold(row.nome),birth=iso(row.data_nascimento),email=fold(row.email);
    let patient;
    if(row.paciente_id && /^[a-f0-9]{32}$/i.test(row.paciente_id)){
        patient=patients.find(item=>item.id===row.paciente_id.toLowerCase());
        if(!patient)throw Error("ID de paciente não encontrado.");
    }else if(email)patient=only(candidates(value=>fold(value.email)===email),"E-mail duplicado no cadastro.");
    else if(row.paciente_id && !(name&&birth))throw Error("Use o ID sincronizado, e-mail ou nome e nascimento.");
    if(!patient&&name&&birth)patient=only(candidates(value=>fold(value.nome)===name&&value.data_nascimento===birth),
        "Nome e nascimento ambíguos.");
    if(!patient)return null;
    const old=vals(patient);
    if((name&&name!==fold(old.nome))||(birth&&birth!==old.data_nascimento)||(email&&old.email&&email!==fold(old.email))){
        throw Error("Dados divergentes para o mesmo paciente.");
    }
    return patient;
}
const event=(patientId,entityId,type,date,title)=>operation("timeline_events",
    {event_type:type,event_date:date,title},{paciente_id:patientId,entity_id:entityId});
const measurements=["peso","altura_cm","imc","pg_final","cintura"];
const nutrients=["kcal","proteina","carboidrato","lipideos","fibra","calcio","ferro","zinco","magnesio","vitamina_c","sodio","potassio"];

export function planImport(kind, matrix, source, store, date=day()) {
    const headers=matrix[0]?.map(key)??[];
    const required={patients:["nome"],assessments:["data"],labs:["data_coleta","marcador"],foods:["descricao"]};
    if(!required[kind]||!required[kind].every(name=>headers.includes(name)))throw Error("As colunas obrigatórias não foram encontradas.");
    if (new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length) throw Error("A planilha contém colunas duplicadas.");
    const patients=store.list("pacientes"), assessments=store.list("avaliacoes"), panels=store.list("lab_panels"),
        results=store.list("lab_results"),foods=store.list("alimentos");
    const rows=[],groups=[];
    const staged=(list,entity,values,links)=>{const item=operation(entity,values,links);list.push(item);return item;};
    for(const [index, cells] of matrix.slice(1).entries()){
        if(!cells.some(value=>plain(value)))continue;
        const row=Object.fromEntries(headers.map((name,i)=>[name,plain(cells[i])]).filter(([name])=>name));
        const subject=row.nome||row.email||row.marcador||row.descricao||row.paciente_id||"—";
        const changes=[];
        let status="Pronta",message="";
        try {
            if(cells.slice(headers.length).some(value=>plain(value)))throw Error("A linha tem mais campos que o cabeçalho.");
            if(Object.values(row).some(value=>value.length>10000))throw Error("Um campo excede 10 mil caracteres.");
            if (kind==="foods"){
                if(!row.descricao)throw Error("Descrição obrigatória.");
                const values={descricao:row.descricao,categoria:row.categoria||"",origem:"Importado",
                    ...Object.fromEntries(nutrients.map(name=>[name,numeric(row[name])]))};
                if(foods.some(food=>fold(vals(food).descricao)===fold(values.descricao)&&fold(vals(food).categoria)===fold(values.categoria)&&
                    nutrients.every(name=>(vals(food)[name]??null)===values[name])))status="Duplicada";
                else changes.push(staged(foods,"alimentos",values,{}));
            }else{
                const patient=matchPatient(row,patients);
                if(kind==="patients"){
                    if(!row.nome)throw Error("Nome obrigatório.");
                    if(patient)status="Duplicada";
                    else{
                        const sex=fold(row.sexo);
                        const values={nome:row.nome,sexo:!sex||["f","feminino","female","mulher"].includes(sex)?"F":
                            ["m","masculino","male","homem"].includes(sex)?"M":null,data_nascimento:iso(row.data_nascimento)||null,
                            email:fold(row.email),telefone:row.telefone||"",observacoes:row.observacoes||""};
                        if(!values.sexo)throw Error("Sexo inválido.");
                        const entry=staged(patients,"pacientes",values,{});
                        changes.push(entry,event(entry.id,entry.id,"paciente",date,"Paciente importado"));
                    }
                }else if(!patient)throw Error("Paciente não localizado por e-mail, ID sincronizado ou nome e nascimento.");
                else if(kind==="assessments"){
                    const collected=iso(row.data);
                    if(!collected)throw Error("Data da avaliação obrigatória.");
                    const values={data:collected,...Object.fromEntries(measurements.map(name=>[name,numeric(row[name])])
                        .filter(([,value])=>value!==null))};
                    if(Object.keys(values).length===1)throw Error("Informe pelo menos uma medida.");
                    if(assessments.some(item=>refs(item).paciente_id===patient.id&&
                        Object.entries(values).every(([name,value])=>vals(item)[name]===value)))status="Duplicada";
                    else{
                        const item=staged(assessments,"avaliacoes",values,{paciente_id:patient.id});
                        changes.push(item,operation("avaliacao_revisoes",{versao:1,motivo:"importação",
                            snapshot_json:JSON.stringify({...values,id:{sync_id:item.id,historical_id:null},
                                paciente_id:{sync_id:patient.id,historical_id:null}})},{avaliacao_id:item.id}),
                            event(patient.id,item.id,"avaliacao",collected,"Avaliação importada"));
                    }
                }else{
                    const data_coleta=iso(row.data_coleta),marker_name=row.marcador;
                    if(!data_coleta||!marker_name)throw Error("Data da coleta e marcador são obrigatórios.");
                    const nome=row.painel||"Exames importados",laboratorio=row.laboratorio||"";
                    let value_numeric=null;
                    try {value_numeric=numeric(row.valor);} catch {}
                    const values={marker_name,value_numeric,value_text:value_numeric===null?row.valor||"":"",
                        unit:row.unidade||"",ref_min:numeric(row.ref_min),ref_max:numeric(row.ref_max)};
                    if(values.ref_min!==null&&values.ref_max!==null&&values.ref_min>values.ref_max)throw Error("Faixa de referência inválida.");
                    values.flag=value_numeric===null?"":values.ref_min!==null&&value_numeric<values.ref_min?"baixo":
                        values.ref_max!==null&&value_numeric>values.ref_max?"alto":"normal";
                    let panel=panels.find(item=>refs(item).paciente_id===patient.id&&vals(item).data_coleta===data_coleta&&
                        fold(vals(item).nome)===fold(nome)&&fold(vals(item).laboratorio)===fold(laboratorio));
                    if(panel&&results.some(item=>refs(item).panel_id===panel.id&&Object.entries(values).every(([name,value])=>
                        name==="flag"||(typeof value==="string"?fold(vals(item)[name])===fold(value):(vals(item)[name]??null)===value))))status="Duplicada";
                    else{
                        if(!panel){
                            panel=staged(panels,"lab_panels",{data_coleta,nome,laboratorio},{paciente_id:patient.id});
                            changes.push(panel,event(patient.id,panel.id,"laboratorio",data_coleta,"Exames - "+nome));
                        }
                        changes.push(staged(results,"lab_results",values,{panel_id:panel.id}));
                    }
                }
            }
        }catch(error){status="Inválida";message=error.message;}
        if(changes.length)groups.push(changes);
        rows.push([index+2,subject,status,message]);
    }
    const skipped=rows.filter(row=>row[2]==="Duplicada").length,invalid=rows.filter(row=>row[2]==="Inválida").length;
    return {rows,groups,history:operation("import_history",{import_kind:kind,source_name:source,total_rows:rows.length,
        imported_rows:groups.length,skipped_rows:skipped,invalid_rows:invalid,created_at:new Date().toISOString(),
        details_json:JSON.stringify({errors:rows.filter(row=>row[2]==="Inválida").slice(0,100).map(([row,,,reason])=>({row,reason}))})},{})};
}

export function importPage(store,atomicAction,atomicEnabled) {
    const history=store.list("import_history").sort((a,b)=>String(vals(b).created_at).localeCompare(String(vals(a).created_at)));
    return card("Central de importação",
        muted("Importe CSV ou XLSX. Confira os pacientes, os campos inválidos e as duplicatas antes de gravar."),
        ...(atomicEnabled?[button("Importar arquivo",()=>edit("Importar arquivo",[
            field("kind","Tipo","select",{options:Object.entries(labels)}),
            field("file","Arquivo","file",{accept:".csv,.xlsx",required:true}),
        ],async ({kind,file})=>{
            const preview=planImport(kind,await readFile(file),file.name,store);
            showPreview(preview,atomicAction,store);
        },"Revisar importação"),"primary")]:[muted("Vincule o desktop e habilite a gravação em lote para importar.")]),
        table(["Arquivo","Tipo","Total","Importadas","Duplicadas","Inválidas"],history.map(row=>{
            const value=vals(row);
            return [value.source_name,labels[value.import_kind]||value.import_kind,value.total_rows,value.imported_rows,
                value.skipped_rows,value.invalid_rows];
        })));
}

function showPreview(preview,atomicAction,store) {
    const dialog=el("dialog"),message=el("p","","error"),heading=el("h2","Prévia da importação");
    message.setAttribute("role","alert");
    const close=button("Fechar",()=>dialog.close());
    const batches=[[]];
    const encoder=new TextEncoder();
    let currentBytes=0;
    for(const group of [...preview.groups,[preview.history]]){
        const groupBytes=encoder.encode(JSON.stringify(group)).length;
        if(batches.at(-1).length+group.length>maxAtomicRecords || currentBytes+groupBytes>768000){
            batches.push([]);
            currentBytes=0;
        }
        batches.at(-1).push(...group);
        currentBytes+=groupBytes;
    }
    let index=0,action=atomicAction(),expected=store.cursor();
    const confirm=button("Confirmar importação",async ()=>{
        confirm.disabled=close.disabled=true;
        try {
            while(index<batches.length){
                const changes=batches[index];
                if(index>0&&store.cursor()!==expected)throw Error("Os dados mudaram durante a importação. Revise o arquivo novamente.");
                await action({index},()=>changes);
                index++;
                expected=Math.max(...changes.map(row=>store.get(row.id)?.sequence??0));
                action=atomicAction();
                message.textContent="Lotes concluídos: "+index+" de "+batches.length+".";
            }
            dialog.close();
        }catch(error){message.textContent=error.message+" Lotes concluídos: "+index+" de "+batches.length+".";}
        finally{confirm.disabled=close.disabled=false;}
    },"primary");
    dialog.append(heading,muted(preview.groups.length+" prontas, "+vals(preview.history).skipped_rows+" duplicadas, "+
        vals(preview.history).invalid_rows+" inválidas."),
        table(["Linha","Registro","Situação","Motivo"],preview.rows.slice(0,250)),
        ...(preview.rows.length>250?[muted("A prévia mostra as primeiras 250 linhas. A gravação considera todas as linhas válidas.")]:[]),
        message,toolbar(close,confirm));
    dialog.addEventListener("cancel",event=>{if(confirm.disabled)event.preventDefault();});
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    document.body.append(dialog);dialog.showModal();
}
