import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {parseCSV,planImport} from "./import-center.mjs";
import {growthAssessment} from "./growth.mjs";
import {maternalReference} from "./specialties.mjs";

const pid="e".repeat(32);
const patient={id:pid,payload:{values:{nome:"Paciente Fictícia",email:"qa@example.test",data_nascimento:"2018-03-11"}}};
const store={list:entity=>entity==="pacientes"?[patient]:[]};
const reference=JSON.parse(readFileSync(new URL("./who-lms.json",import.meta.url),"utf8"));

test("CSV reads quoted headers, delimiters and multiline fields without shifting columns",()=>{
    const rows=parseCSV('\uFEFF"Nome";"Observação";"E-mail"\r\n"Paciente QA";"Uma ""linha"";\noutra linha";qa@example.test\r\n');
    assert.deepEqual(rows,[["Nome","Observação","E-mail"],["Paciente QA",'Uma "linha";\noutra linha',"qa@example.test"]]);
    assert.throws(()=>parseCSV('nome,email\n"Paciente,qa@example.test'),/aspas/);
});

test("import stages one panel and preserves valid, duplicate and invalid row counts",()=>{
    const matrix=parseCSV("nome;email;coleta;painel;marcador;valor;ref_max\n"+
        "Paciente Fictícia;qa@example.test;28/11/2026;Exames;QA;15,2;14\n"+
        "Paciente Fictícia;qa@example.test;28/11/2026;Exames;QA;15,2;14\n"+
        "Paciente Fictícia;qa@example.test;28/11/2026;Exames;QB;Traços;\n"+
        "Paciente incorreta;qa@example.test;28/11/2026;Exames;QC;10;14");
    const preview=planImport("labs",matrix,"exames.csv",store,"2026-11-30");
    assert.deepEqual(preview.rows.map(row=>row[2]),["Pronta","Duplicada","Pronta","Inválida"]);
    assert.deepEqual(preview.groups.map(group=>group.map(row=>row.entity)),[
        ["lab_panels","timeline_events","lab_results"],["lab_results"]]);
    const [panel,,result]=preview.groups[0];
    assert.equal(result.payload.values.flag,"alto");
    assert.equal(result.payload.values.value_numeric,15.2);
    assert.equal(preview.groups[1][0].payload.refs.panel_id,panel.id);
    assert.equal(preview.history.payload.values.invalid_rows,1);
});

test("WHO reference matches the desktop at a shared reference row and covers adolescent days",()=>{
    const now=day=>new Date(Date.UTC(2020,0,1+day)).toISOString().slice(0,10);
    const young=growthAssessment(reference,"F",now(0),now(1000),13.2,92);
    assert.ok(Math.abs(young.values.waz+0.033280518572459686)<1e-10);
    assert.ok(Math.abs(young.values.haz+0.2231149657000927)<1e-10);
    assert.ok(Math.abs(young.result.bmiz.percentile-54.08202809009385)<0.001);
    const teen=growthAssessment(reference,"M",now(0),now(4000),35.6,146);
    assert.ok(Number.isFinite(teen.values.haz));
    assert.equal(teen.values.waz,null);
    assert.throws(()=>growthAssessment(reference,"M",now(0),now(6950),76,180),/referência/);
});

test("gestation and lactation retain the desktop reference tables",()=>{
    const result=maternalReference(60,165,"2º trimestre");
    assert.equal(result.energy,340);
    assert.equal(result.category,"Peso adequado");
    assert.deepEqual([result.min,result.max],[11.5,16]);
    assert.equal(maternalReference(60,165,"Lactação 0-6 meses").iron,9);
});
