import {test} from "node:test";
import assert from "node:assert/strict";
import {assessment, folds, planTotals} from "./clinical.mjs";
import {deriveCredential} from "./credentials.mjs";
import {pbkdf2Sync} from "node:crypto";

const profile={data:"2026-12-01",peso:70,altura_cm:170,atividade:"Sedentário",formula_tmb:"Mifflin-St Jeor"};
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);

test("assessment matches the desktop formula for IMC and bioimpedance",()=>{
    const r=assessment("F","1992-04-19",{...profile,bia_pg:29});
    for(const [key,value] of Object.entries({imc:24.221453287197235,tmb:1431.5,vet:1717.8,
        ptn_g:84,lip_g:57.26,cho_g:216.615,massa_gorda:20.3,massa_magra:49.7}))close(r[key],value);
    assert.equal(r.origem_pg,"Bioimpedância");
});

test("assessment blocks out-of-range composition returned by the legacy skinfold formula",()=>{
    const measures=Object.fromEntries(folds.map(name=>["dobra_"+name,13.5]));
    assert.throws(()=>assessment("F","1992-04-19",{...profile,...measures}),/0 a 100%/);
});

test("meal totals use per-100 g quantities and recipe portions",()=>{
    const make=(refs,values)=>({payload:{refs,values}});
    const items=[make({plano_id:"p",alimento_id:"rice"},{quantidade_g:150}),
        make({plano_id:"p",receita_id:"recipe"},{quantidade_porcoes:2}),
        make({plano_id:"other",alimento_id:"rice"},{quantidade_g:1000})];
    const ingredients=[make({receita_id:"recipe",alimento_id:"rice"},{quantidade_g:300})];
    const store={list:entity=>entity==="plano_itens"?items:ingredients,
        get:id=>make({},id==="rice"?{kcal:130,proteina:3}:{porcoes:3})};
    const totals=planTotals(store,"p");
    assert.equal(totals.kcal,455);
    assert.equal(totals.proteina,10.5);
});

test("the browser derives the same proof as the P1 desktop client",async()=>{
    const password="senha para teste de derivação", salt=Buffer.alloc(32,23);
    assert.equal(await deriveCredential(password,salt.toString("hex")),
        pbkdf2Sync(password,salt,600000,32,"sha256").toString("hex"));
});

test("unknown nutrients are never presented as measured zero",()=>{
 const item={payload:{refs:{plano_id:"p",alimento_id:"f"},values:{quantidade_g:100}}};
 const store={list:entity=>entity==="plano_itens"?[item]:[],get:()=>({payload:{values:{kcal:0,proteina:null,vitamina_b12:2}}})};
 const totals=planTotals(store,"p");
 assert.equal(totals.kcal,0);assert.equal(totals.proteina,null);assert.equal(totals.vitamina_b12,2);
});
