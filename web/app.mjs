import {glyph, NAV_ICONS} from "./visual.mjs";
import {createSyncClient} from "./sync-client.mjs";
import {createRecordView} from "./record-view.mjs";
import {deriveCredential, randomId} from "./credentials.mjs";
import {workspace} from "./workspace.mjs";
import {el, button, layout, toolbar, muted, card, heading, field, vals, date} from "./ui.mjs";

const client=createSyncClient(),store=createRecordView(client),root=document.getElementById("app");
const navItems=Object.entries(NAV_ICONS);
const themes=[["premium-rose-healthcare","Clínico rosé"],["professional-data-clinic","Profissional escuro"],
    ["premium-soft-healthcare","Clínico verde (legado)"]];
let page="Dashboard", patientId=null, activeTab="Resumo", libraryTab="Alimentos";
let status="", timer, syncing, pendingWrite=null, pendingBatch=null, atomicReady=false, menuOpen=false, installPrompt, noticeTimer;
let sendingBatch=false, sidebarCollapsed=false;
function savePreference(key,value){try{localStorage.setItem(key,String(value));}catch{}}
function readPreference(key){try{return localStorage.getItem(key)==="true";}catch{return false;}}
function setReducedMotion(value){document.body.dataset.reduceMotion=String(value);savePreference("nutridesk_reduce_motion",value);}
sidebarCollapsed=readPreference("nutridesk_sidebar_collapsed");
setReducedMotion(readPreference("nutridesk_reduce_motion"));

const notify=message=>{
    const notice=document.getElementById("notice");
    notice.textContent=message;notice.hidden=false;clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>{notice.hidden=true;},5000);
};
const messages={400:"Revise os dados informados.",401:"Usuário, senha ou sessão inválidos.",
    403:"A operação não está disponível nesta conta.",404:"Registro ou arquivo indisponível.",
    409:"O nome de usuário já está em uso.",413:"Arquivo ou registro acima do tamanho permitido.",
    429:"Muitas tentativas. Aguarde alguns minutos."};
function friendly(error) {
    if (messages[error.status]) return messages[error.status];
    if (error.status>=500 || error instanceof TypeError) return "Não foi possível acessar o servidor. Tente novamente.";
    if (/^[a-z_]+$/.test(error.message)) return "Não foi possível concluir a operação. Atualize a sessão e tente novamente.";
    return error.message || "Falha ao concluir a operação.";
}
function clear() {
    client.clearSession();
    store.clear();
    document.querySelectorAll("dialog,.print-output").forEach(element=>element.remove());
    clearInterval(timer); timer=null;pendingWrite=null;pendingBatch=null;atomicReady=false;
    page="Dashboard";patientId=null;activeTab="Resumo";libraryTab="Alimentos";status="";menuOpen=false;
}
function navigate(next) {page=next;patientId=null;menuOpen=false;render();window.scrollTo(0,0);}
function openPatient(id) {page="Pacientes";patientId=id;activeTab="Resumo";render();window.scrollTo(0,0);}
function refresh() {
    if (syncing) return syncing;
    syncing=store.refresh().then(result=>{
        status="Sincronizado às "+new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
        return result;
    }).finally(()=>{syncing=null;});
    return syncing;
}
async function refreshUI(notice=false) {
    if (!client.session() || pendingWrite || pendingBatch || document.querySelector("dialog[open]")) return;
    const before=store.cursor();
    try {
        const result=await refresh();
        if (notice) atomicReady=await client.atomicCapability().catch(()=>false);
        if (result.cursor!==before || notice) render();
        if (notice) notify(status);
    } catch (error) {
        if (!client.session()) {clear();render();}
        if (notice) notify(friendly(error));
    }
}

function equivalent(first, second) {
    const normalize=({operation_id,id,entity,base,deleted,payload})=>{
        const values={...payload?.values};
        delete values.atualizado_em;
        delete values.finalizada_em;
        if (!base) delete values.criado_em;
        if (values.arquivado_em) values.arquivado_em = true;
        return JSON.stringify({id:base?id:null,entity,base,deleted,values,refs:payload?.refs,file:payload?.file});
    };
    return normalize(first)===normalize(second);
}

async function commit(candidate) {
    if (pendingBatch) throw Error("Confirme a gravação anterior antes de iniciar outra alteração.");
    if (pendingWrite && !equivalent(pendingWrite,candidate)) {
        throw Error("Confirme a gravação anterior enviando os mesmos dados antes de iniciar outra alteração.");
    }
    const change=pendingWrite || candidate;
    pendingWrite=change;
    if (syncing) await syncing.catch(()=>{});
    let receipt;
    try {
        [receipt]=await client.push([change]);
    } catch (error) {
        if (error.status && error.status<500 && error.status!==429) pendingWrite=null;
        const text=friendly(error);
        throw Error(pendingWrite ? text+" Repita a gravação com os mesmos dados para confirmar." : text);
    }
    pendingWrite=null;
    if (receipt.status!=="accepted") {
        await refresh().catch(()=>{});
        throw Error(receipt.version===0 && change.base===0 ?
            "O servidor recusou a gravação. Vincule esta conta ao NutriDesk desktop antes de gravar." :
            "Este registro mudou em outro dispositivo. Feche o formulário e confira a versão atual antes de editar.");
    }
    try {
        await refresh();
        render();
        notify("Registro salvo e sincronizado.");
    } catch {
        notify("Registro salvo no servidor. Atualize os dados para exibi-lo.");
    }
    return change.id;
}

async function sendBatch(batch) {
    if (sendingBatch) throw Error("Aguarde a confirmação da gravação em andamento.");
    sendingBatch=true;
    try {
        if (syncing) await syncing.catch(()=>{});
        if (pendingBatch!==batch || client.session()?.workspace!==batch.workspace) return;
        try {
            const receipts=await client.push(batch.changes,batch.cursor);
            if (receipts.some(receipt=>receipt.status!=="accepted")) throw Error("invalid_atomic_receipt");
        } catch(error) {
            if (pendingBatch!==batch) return;
            if (error.status && error.status<500 && error.status!==429) pendingBatch=null;
            if (error.status===409) {
                await refresh().catch(()=>{});
                render();
                throw Error("Os dados mudaram em outro dispositivo. Feche o formulário, confira as alterações e reabra para gravar.");
            }
            render();
            throw Error(friendly(error)+(pendingBatch?" Repita a gravação com os mesmos dados para confirmar.":""));
        }
        if (pendingBatch!==batch) return;
        pendingBatch=null;
        try {
            await refresh();
            render();
            notify("Alterações salvas e sincronizadas.");
        } catch {
            render();
            notify("Alterações salvas no servidor. Atualize os dados para exibi-las.");
        }
        return batch.changes[0].id;
    } finally {sendingBatch=false;}
}

function atomicAction() {
    const owner={}, cursor=store.cursor(), workspace=client.session()?.workspace;
    return async (fields,build) => {
        if (!atomicReady) throw Error("O servidor ainda não habilitou a gravação em lote.");
        if (client.session()?.workspace!==workspace) throw Error("A sessão mudou. Reabra o formulário.");
        if (pendingWrite || (pendingBatch && pendingBatch.owner!==owner)) {
            throw Error("Confirme a gravação anterior antes de iniciar outra alteração.");
        }
        const signature=JSON.stringify(fields);
        if (pendingBatch && pendingBatch.signature!==signature) {
            throw Error("Repita a gravação com os mesmos dados para confirmar o resultado anterior.");
        }
        pendingBatch??={owner,signature,changes:build(),cursor,workspace};
        return sendBatch(pendingBatch);
    };
}

function deliver(blob, name) {
    const href=URL.createObjectURL(blob), link=el("a");
    link.href=href;link.download=name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),1000);
}
async function download(record) {
    try {
        const {hash,suffix}=record.payload.file;
        const bytes=await client.downloadFile(hash);
        deliver(new Blob([bytes],{type:"application/octet-stream"}),vals(record).nome_arquivo||"nutridesk"+(suffix||""));
    } catch(error) {notify(friendly(error));}
}

const api=workspace({store,commit,upload:file=>client.uploadFile(file).catch(error=>{throw Error(friendly(error));}),
    download,openPatient,notify,atomicAction,atomicEnabled:()=>atomicReady,portalRequest:(...args)=>client.portal(...args)});

function exportPage() {
    const safe=value=>{
        const string=String(value??"");
        return '"'+(/^[\s]*[=+\-@]|^[\t\r]/.test(string)?"'":"")+string.replaceAll('"','""')+'"';
    };
    const make=(records,headers,values,name)=>{
        const rows=[headers,...records.map(values)].map(row=>row.map(safe).join(";")).join("\r\n");
        deliver(new Blob(["\uFEFF",rows],{type:"text/csv;charset=utf-8"}),name+".csv");
    };
    return [heading("Exportações","Baixe os registros sincronizados em CSV."),
        card("Pacientes",button("Exportar pacientes",()=>make(store.list("pacientes"),["Nome","Nascimento","Sexo","Telefone","E-mail"],
            row=>{const v=vals(row);return [v.nome,date(v.data_nascimento),v.sexo,v.telefone,v.email];},"nutridesk-pacientes"))),
        card("Agenda",button("Exportar agenda",()=>make(store.list("consultas"),["Paciente","Data","Hora","Tipo","Status"],
            row=>{const v=vals(row);return [vals(store.get(row.payload.refs.paciente_id)).nome,date(v.data),v.hora,v.tipo,v.status];},"nutridesk-agenda")))];
}

function setTheme(value) {
    if (!themes.some(([key])=>key===value)) return;
    document.body.dataset.theme=value;
    try {localStorage.setItem("nutridesk_theme",value);} catch {}
}
function settingsPage() {
    const select=field("theme","Tema","select",{options:themes,value:document.body.dataset.theme});
    select.lastChild.addEventListener("change",()=>setTheme(select.lastChild.value));
    const motion=field("motion","Reduzir animações","checkbox",{checked:document.body.dataset.reduceMotion==="true"});
    motion.lastChild.addEventListener("change",()=>setReducedMotion(motion.lastChild.checked));
    return [heading("Configurações"),card("Aparência",select,motion),
        card("Sincronização web",muted("Para vincular o histórico e liberar gravações, entre com esta conta em Configurações → Dados e portabilidade no NutriDesk desktop."),
            button("Atualizar dados",()=>refreshUI(true))),
        card("Instalar NutriDesk",muted("No celular, use a opção de adicionar à tela inicial do navegador."),
            ...(installPrompt?[button("Instalar",installApp,"primary")]:[]))];
}
function supportPage() {
    return [heading("Suporte"),card("Conexão com o consultório",muted(status||"Nenhuma atualização nesta sessão."),
        button("Testar conexão",async()=>{
            try {await client.verifySession();notify("Sessão ativa. Conexão com o servidor confirmada.");}
            catch(error){notify(friendly(error));}
        })),card("Uso offline",muted("A interface instalada abre offline. Consultar e gravar prontuários na web requer conexão. Para atendimentos offline, use o desktop."))];
}
function updatesPage() {
    return [heading("Atualizações"),card("Interface web",muted("A versão web é atualizada pelo navegador."),
        button("Verificar atualizações",async()=>{
            try {
                const registration=await navigator.serviceWorker?.getRegistration();
                if (!registration) return notify("O navegador não tem atualização de PWA configurada.");
                await registration.update();
                notify(registration.waiting ?
                    "Nova versão pronta. Feche as outras abas do NutriDesk e reabra o aplicativo." :
                    "Verificação concluída.");
            } catch {notify("Não foi possível verificar as atualizações agora.");}
        }))];
}
async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    installPrompt=null;render();
}
async function logout() {
    clearInterval(timer);
    document.querySelectorAll("dialog").forEach(dialog=>dialog.remove());
    root.replaceChildren();
    let notice="";
    try {await client.logout();}
    catch {notice="O acesso foi encerrado neste dispositivo. O servidor estava indisponível para revogar a sessão.";}
    finally {clear();render();if(notice)notify(notice);}
}

function login(register=false) {
    const shell=el("main","","login card"),form=el("form");
    const username=field("username","Usuário","text",{required:true,autocomplete:"username",maxLength:32});
    const password=field("password","Senha","password",{required:true,autocomplete:register?"new-password":"current-password",minLength:register?15:1});
    const error=el("p","","error");error.setAttribute("role","alert");
    const submit=el("button",register?"Criar conta":"Entrar","primary");submit.type="submit";
    const toggle=button(register?"Já tenho uma conta":"Criar conta",()=>root.replaceChildren(login(!register)));
    shell.append(el("div","NutriDesk","brand"),heading(register?"Criar conta":"Entre no NutriDesk",
        register?"Use pelo menos 15 caracteres na senha.":"Acesse seu consultório e os registros sincronizados."));
    form.append(username,password,submit,error);
    const patientLink=el('a','Portal do paciente');patientLink.href='./portal.html';shell.append(form,toggle,patientLink);
    form.addEventListener("submit",async event=>{
        event.preventDefault();error.textContent="";submit.disabled=toggle.disabled=true;
        const name=username.lastChild.value.trim().toLowerCase(), secret=password.lastChild.value;
        password.lastChild.value="";
        try {
            if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(name)) throw Error("Use 3 a 32 caracteres. São aceitos letras sem acento, números, ponto, hífen e sublinhado.");
            if (register&&([...secret].length<15||new TextEncoder().encode(secret).length>512)) throw Error("A senha deve ter pelo menos 15 caracteres e até 512 bytes.");
            store.clear();
            const salt=register?randomId(32):(await client.challenge(name)).salt;
            const proof=await deriveCredential(secret,salt);
            if (register) await client.register(name,salt,proof);else await client.login(name,proof);
            await client.verifySession();
            await refresh();
            atomicReady=await client.atomicCapability().catch(()=>false);
            render();
            timer=setInterval(()=>refreshUI(),45000);
            if(register)notify("Conta criada. Vincule-a ao desktop para gravar e sincronizar os registros.");
        } catch(issue) {
            clear();error.textContent=friendly(issue);
        } finally {
            submit.disabled=toggle.disabled=false;
        }
    });
    return shell;
}

function render() {
    if (!client.session()) {root.replaceChildren(login());return;}
    const shell=layout("shell"+(sidebarCollapsed?" collapsed":"")),side=el("aside","",menuOpen?"sidebar sidebar-open":"sidebar");
    side.id="main-sidebar";
    const navigation=el("nav");navigation.setAttribute("aria-label","Navegação principal");
    side.append(el("div","NutriDesk","brand"));
    for(const [item,icon] of navItems){
        const control=button("",()=>navigate(item),"nav"+(page===item?" active":""));
        control.append(glyph(icon),el("span",item,"nav-label"));
        control.setAttribute("aria-label",item);control.title=item;
        if (page===item) control.setAttribute("aria-current","page");
        navigation.append(control);
    }
    side.append(navigation);
    const main=el("main","","main"),top=layout("topbar"),content=layout("content");
    const menu=button("",()=>{menuOpen=!menuOpen;render();if(menuOpen)document.querySelector(".sidebar .nav")?.focus();else document.querySelector(".mobile-menu")?.focus();},"mobile-menu");
    menu.append(glyph(menuOpen?"panel-left-close":"panel-left-open"),el("span",menuOpen?"Fechar":"Menu"));
    menu.setAttribute("aria-label",menuOpen?"Fechar menu":"Abrir menu");
    menu.setAttribute("aria-expanded",String(menuOpen));menu.setAttribute("aria-controls","main-sidebar");
    const desktopMenu=button("",()=>{sidebarCollapsed=!sidebarCollapsed;savePreference("nutridesk_sidebar_collapsed",sidebarCollapsed);render();document.querySelector(".desktop-menu")?.focus();},"desktop-menu sidebar-toggle");
    desktopMenu.append(glyph(sidebarCollapsed?"panel-left-open":"panel-left-close"));
    desktopMenu.setAttribute("aria-label",sidebarCollapsed?"Expandir menu":"Recolher menu");desktopMenu.title=desktopMenu.getAttribute("aria-label");
    desktopMenu.setAttribute("aria-expanded",String(!sidebarCollapsed));desktopMenu.setAttribute("aria-controls","main-sidebar");
    const context=layout("route",el("strong",patientId?"Prontuário":page),el("span",status,"sync-state"));
    top.append(menu,desktopMenu,context,toolbar(
        ...(pendingBatch?[button("Confirmar gravação",()=>sendBatch(pendingBatch).catch(error=>notify(error.message)))]:[]),
        button("Atualizar",()=>refreshUI(true)),button("Sair",logout)));
    if(page==="Dashboard")content.append(...api.dashboardPage());
    if(page==="Pacientes"){
        if(patientId)content.append(toolbar(button("Voltar aos pacientes",()=>navigate("Pacientes"))),...api.patientRecord(patientId,activeTab,t=>{activeTab=t;render();}));
        else content.append(...api.patientPage());
    }
    if(page==="Agenda")content.append(...api.agendaPage());
    if(page==="Biblioteca")content.append(...api.libraryPage(libraryTab,t=>{libraryTab=t;render();}));
    if(page==="Atualizações")content.append(...updatesPage());
    if(page==="Exportações")content.append(...exportPage());
    if(page==="Configurações")content.append(...settingsPage());
    if(page==="Suporte")content.append(...supportPage());
    main.append(top,content);shell.append(side,main);root.replaceChildren(shell);
}

try {setTheme(localStorage.getItem("nutridesk_theme"));} catch {}
window.addEventListener("keydown",event=>{if(event.key==="Escape"&&menuOpen&&!document.querySelector("dialog[open]")){menuOpen=false;render();document.querySelector(".mobile-menu")?.focus();}});
window.addEventListener("online",()=>refreshUI());
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;if(page==="Configurações")render();});
window.addEventListener("pagehide",()=>{clear();root.replaceChildren();});
window.addEventListener("pageshow",event=>{if(event.persisted)render();});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(()=>{});
render();
