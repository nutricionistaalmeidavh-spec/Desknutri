import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {withAtomicSync} from "./server/atomic-sync.mjs";
import {operation, scheduleSeries, recurrenceDates, guidedConsultation, assessmentBatch, planBatch} from "./flows.mjs";

const id=value=>value.toString(16).padStart(32,"0");
const record=(id,entity,values,refs={})=>({id,entity,version:1,payload:{values,refs}});

test("recurrence follows desktop month-end behavior and rejects oversized series",()=>{
    assert.deepEqual(recurrenceDates("2024-01-31","2024-04-30","Mensal"),["2024-02-29","2024-03-29","2024-04-29"]);
    assert.deepEqual(recurrenceDates("2024-01-31","2024-02-28","Quinzenal"),["2024-02-14","2024-02-28"]);
    assert.throws(()=>recurrenceDates("2024-02-31","2024-03-31","Semanal"),/data válida/);
    assert.throws(()=>recurrenceDates("2024-01-01","2026-01-01","Semanal"),/63 consultas/);
});

test("guided consultation reuses the booking and keeps all clinical references",()=>{
    const patient=record(id(1),"pacientes",{nome:"Paciente fictício"});
    const booking=record(id(2),"consultas",{status:"Agendada",data:"2026-12-02",hora:"09:00"},{paciente_id:patient.id});
    const plan=record(id(3),"planos",{status:"Ativo",version_no:2},{paciente_id:patient.id});
    const pending=record(id(4),"manual_pending_actions",{kind:"reassess_after_consultation"},{paciente_id:patient.id});
    const records=[patient,booking,plan,pending];
    const store={
        patient:()=>patient,
        list:entity=>records.filter(row=>row.entity===entity),
        related:(entity,pid)=>records.filter(row=>row.entity===entity && row.payload.refs.paciente_id===pid),
    };
    const input={paciente_id:patient.id,data:"2026-12-02",hora:"09:00",tipo:"Consulta",anamnese:"Ficha fictícia",
        plano_id:plan.id,entregue:true,reavaliar:true,atualizar_plano:true,retorno:true,retorno_data:"2026-12-09",
        retorno_hora:"10:30"};
    const batch=guidedConsultation(store,input,"2026-12-02T09:30:00Z");
    assert.deepEqual(batch.map(row=>row.entity),["consultas","anamneses_paciente","timeline_events",
        "manual_pending_actions","manual_pending_actions","consultas"]);
    assert.equal(batch[0].id,booking.id);
    assert.equal(batch[0].base,1);
    assert.equal(batch[0].payload.values.plano_versao_enviada,2);
    assert.equal(batch[2].payload.refs.entity_id,batch[1].id);
    assert.equal(batch.at(-1).payload.refs.retorno_de_id,booking.id);
    assert.throws(()=>guidedConsultation(store,{...input,plano_id:id(10)}),/plano já entregue/);
    const [assessment,revision,timeline,resolution]=assessmentBatch(store,patient.id,{peso:70,data:input.data});
    assert.equal(timeline.payload.refs.entity_id,assessment.id);
    assert.equal(revision.payload.refs.avaliacao_id,assessment.id);
    assert.equal(resolution.id,pending.id);
    const current=record(assessment.id,"avaliacoes",{peso:70,data:input.data},{paciente_id:patient.id});
    const [,before,audit]=assessmentBatch(store,patient.id,{peso:71},{existing:current,motive:"Correção"});
    assert.equal(JSON.parse(before.payload.values.snapshot_json).peso,70);
    assert.equal(audit.payload.refs.entity_id,assessment.id);
});

test("atomic sync commits a whole series, rejects stale or foreign references and replays receipts",async ()=>{
    const db=new DatabaseSync(":memory:");
    try {
        db.exec(`
            CREATE TABLE workspaces(id TEXT PRIMARY KEY,source_device TEXT);
            CREATE TABLE sync_heads(workspace TEXT,record_id TEXT,entity TEXT,version INTEGER,sequence INTEGER,deleted INTEGER,
                PRIMARY KEY(workspace,record_id));
            CREATE TABLE sync_operations(sequence INTEGER PRIMARY KEY AUTOINCREMENT,workspace TEXT,operation_id TEXT,record_id TEXT,
                entity TEXT,version INTEGER,fingerprint TEXT,deleted INTEGER,payload TEXT, UNIQUE(workspace,operation_id));
            CREATE TRIGGER sync_head AFTER INSERT ON sync_operations BEGIN
                INSERT INTO sync_heads VALUES(new.workspace,new.record_id,new.entity,new.version,new.sequence,new.deleted)
                ON CONFLICT(workspace,record_id) DO UPDATE SET version=new.version,sequence=new.sequence,deleted=new.deleted;
            END;`);
        const headCount=()=>db.prepare("SELECT COUNT(*) AS count FROM sync_heads").get().count;
        const seed=db.prepare("INSERT INTO sync_operations(workspace,operation_id,record_id,entity,version,deleted) VALUES(?,?,?, 'pacientes',1,0)");
        db.prepare("INSERT INTO workspaces VALUES (?,'desktop'),(?,'desktop'),(?,NULL)").run(id(1),id(2),id(3));
        seed.run(id(1),id(20),id(10));seed.run(id(2),id(21),id(11));
        const DB={
            prepare(sql) {
                const statement=db.prepare(sql);
                return {bind:(...bindings)=>({
                    first:()=>statement.get(...bindings),
                    execute:()=>({results:statement.columns().length?statement.all(...bindings):(statement.run(...bindings),[])}),
                })};
            },
            batch(statements) {
                db.exec("BEGIN IMMEDIATE");
                try {const result=statements.map(statement=>statement.execute());db.exec("COMMIT");return result;}
                catch(error){db.exec("ROLLBACK");throw error;}
            },
        };
        const worker=withAtomicSync({fetch:request=>{
            const workspace=request.headers.get("authorization")?.slice(7);
            return workspace?Response.json({workspace}):new Response(null,{status:401});
        }});
        const send=(workspace,body)=>worker.fetch(new Request("https://nutridesk.test/api/v1/sync/push-atomic",{
            ...(workspace && {headers:{authorization:"Bearer "+workspace}}),
            ...(body && {method:"POST",body:JSON.stringify(body)}),
        }),{DB});
        assert.equal((await send(null)).status,401);
        assert.deepEqual(await (await send(id(3))).json(),{protocol:1,linked:false});
        const start=operation("consultas",{hora:"09:00",data:"2026-12-01",status:"Agendada"},{paciente_id:id(10)});
        const changes=scheduleSeries(start,"Semanal","2026-12-15");
        const input={changes,expected_cursor:1};
        const foreign=structuredClone(input);
        foreign.changes[0].payload.refs.paciente_id=id(11);
        assert.equal((await send(id(1),foreign)).status,409);
        assert.equal(headCount(),2);
        assert.equal((await send(id(1),{...input,expected_cursor:0})).status,409);
        assert.equal(headCount(),2);
        const first=await send(id(1),input);
        assert.equal(first.status,200);
        assert.equal(headCount(),6);
        assert.deepEqual(await (await send(id(1),input)).json(),await first.json());
        assert.equal(headCount(),6);
        assert.equal((await send(id(1),foreign)).status,409);
        assert.equal(headCount(),6);
    } finally {db.close();}
});

test("plan revision keeps the previous plan and remaps substitutions to the copied items",()=>{
    const patient=id(1), old=record(id(2),"planos",{status:"Ativo",version_no:1},{paciente_id:patient});
    const food=record(id(3),"plano_itens",{quantidade_g:100},{plano_id:old.id,alimento_id:id(10)});
    const substitution=record(id(4),"plano_substituicoes",{quantidade_g:120},
        {plano_id:old.id,plano_item_id:food.id,alternative_food_id:id(11)});
    const rows=[old,food,substitution];
    const store={
        list:entity=>rows.filter(row=>row.entity===entity),
        related:(entity,pid)=>rows.filter(row=>row.entity===entity && row.payload.refs.paciente_id===pid),
    };
    const [plan,historical,item,copied,timeline]=planBatch(store,patient,{nome:"Plano QA",data:"2026-12-03"},old);
    assert.equal(historical.id,old.id);
    assert.equal(historical.payload.values.status,"Histórico");
    assert.equal(plan.payload.values.version_no,2);
    assert.equal(plan.payload.refs.parent_plan_id,old.id);
    assert.equal(copied.payload.refs.plano_item_id,item.id);
    assert.notEqual(item.id,food.id);
    assert.equal(item.payload.refs.plano_id,plan.id);
    assert.equal(timeline.payload.refs.entity_id,plan.id);
});
