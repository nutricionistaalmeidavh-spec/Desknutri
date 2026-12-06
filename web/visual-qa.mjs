// QA-only browser run. No real credentials, network API or patient records.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
import {createWebServer} from "./dev-server.mjs";
import {day} from "./ui.mjs";

const server=createWebServer();
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
const origin="http://127.0.0.1:"+server.address().port;
const out=new URL("./visual-output/",import.meta.url);
await mkdir(out,{recursive:true});
const workspace="a".repeat(32),pid="b".repeat(32);
const records=[
    {id:pid,entity:"pacientes",version:1,sequence:1,deleted:false,payload:{values:{nome:"Mariana Ribeiro",sexo:"F",data_nascimento:"1991-04-15",telefone:"11999999999",email:"mariana@example.invalid"},refs:{}}},
    {id:"c".repeat(32),entity:"consultas",version:1,sequence:2,deleted:false,payload:{values:{data:day(),hora:"09:30",tipo:"Consulta",status:"Agendada",duracao_min:60},refs:{paciente_id:pid}}},
    {id:"d".repeat(32),entity:"consultas",version:1,sequence:3,deleted:false,payload:{values:{data:day(),hora:"11:00",tipo:"Retorno",status:"Realizada",duracao_min:45},refs:{paciente_id:pid}}}
];
let browser;
try{
    browser=await chromium.launch({headless:true});
    for(const [label,width,height] of [["desktop",1440,900],["mobile",390,844]]){
        const context=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
        const page=await context.newPage();
        const errors=[];page.on("pageerror",error=>errors.push(error.message));
        await page.route("**/api/v1/sync/**",async route=>{
            const url=new URL(route.request().url()),path=url.pathname;
            let json;
            if(path.endsWith("/challenge"))json={salt:"e".repeat(64)};
            else if(path.endsWith("/login"))json={token:"f".repeat(64),workspace,expires_at:4102444800};
            else if(path.endsWith("/session"))json={workspace};
            else if(path.endsWith("/pull")){const after=Number(url.searchParams.get("after"));json={changes:records.filter(x=>x.sequence>after),cursor:Math.max(after,3),more:false};}
            else if(path.endsWith("/push-atomic"))json={protocol:1,linked:true};
            else return route.fulfill({status:404,json:{error:"qa_route_not_found"}});
            await route.fulfill({json});
        });
        const shot=async name=>{
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Horizontal page overflow: "+name);
            await page.screenshot({path:new URL(label+"-"+name+".png",out).pathname,fullPage:true,animations:"disabled"});
        };
        const navigate=async name=>{
            if(label==="mobile") await page.getByRole("button",{name:"Abrir menu",exact:true}).click();
            await page.getByRole("navigation",{name:"Navegação principal"}).getByRole("button",{name,exact:true}).click();
            await page.getByRole("heading",{name,exact:true,level:1}).waitFor();
        };
        await page.goto(origin);
        await page.getByRole("heading",{name:"Entre no NutriDesk"}).waitFor();
        await shot("login");
        await page.getByLabel("Usuário").fill("qa-ficticio");
        await page.getByLabel("Senha").fill("qa-ficticio-sem-dados-reais");
        await page.getByRole("button",{name:"Entrar",exact:true}).click();
        await page.getByRole("heading",{name:"Dashboard",exact:true,level:1}).waitFor();
        await shot("dashboard");
        if(label==="desktop"){
            await page.getByRole("button",{name:"Recolher menu"}).click();
            assert.equal(await page.getByRole("button",{name:"Expandir menu"}).count(),1);
            await shot("collapsed");
            await page.getByRole("button",{name:"Expandir menu"}).click();
        }
        await navigate("Agenda");
        await page.getByRole("button",{name:"7 dias",exact:true}).click();
        assert.equal(await page.getByText("2 consultas no período",{exact:true}).count(),1);
        await shot("agenda");
        await navigate("Pacientes");
        await shot("pacientes");
        await navigate("Configurações");
        await page.getByLabel("Reduzir animações").check();
        assert.equal(await page.locator("body").getAttribute("data-reduce-motion"),"true");
        await shot("configuracoes");
        assert.deepEqual(errors,[]);
        await context.close();
    }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
