// Optional P2 route for an existing P1 Worker. Every other path is delegated.
const route = "/api/v1/sync/push-atomic";
const uuid = /^[0-9a-f]{32}$/;
const encoder = new TextEncoder();
const maxBytes = 1024 * 1024;
const maxBatchBytes = 2_000_000;
const entities = new Set([
    "consultas", "consulta_recorrencias", "anamneses_paciente", "timeline_events",
    "manual_pending_actions", "avaliacoes", "avaliacao_revisoes", "audit_log",
    "planos", "plano_itens", "plano_substituicoes", "plano_metas", "refeicao_metas",
    "pacientes", "lab_panels", "lab_results", "import_history", "alimentos",
    "growth_measurements", "patient_clinical_packs", "clinical_pack_records", "clinical_protocols", "document_templates",
]);
const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const json = (data, status = 200) => Response.json(data, {
    status, headers: {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"},
});
const tooLarge = () => Object.assign(new Error("body_too_large"),{status:413});

// The candidate set and its preconditions are evaluated inside the same write
// statement. Either all operations pass at this cursor, or nothing is inserted.
const insert = `
WITH candidates AS MATERIALIZED (
    SELECT json_extract(value,'$.id') AS id,
           json_extract(value,'$.op') AS op,
           json_extract(value,'$.entity') AS entity,
           json_extract(value,'$.base') AS base,
           json_extract(value,'$.fingerprint') AS fingerprint,
           json_extract(value,'$.payload') AS payload
    FROM json_each(?3)
),
ready AS MATERIALIZED (
    SELECT 1 WHERE
      EXISTS (SELECT 1 FROM workspaces WHERE id=?1 AND source_device IS NOT NULL)
      AND COALESCE((SELECT MAX(sequence) FROM sync_heads WHERE workspace=?1),0)=?2
      AND NOT EXISTS (
          SELECT 1 FROM candidates c
          LEFT JOIN sync_heads h ON h.workspace=?1 AND h.record_id=c.id
          LEFT JOIN sync_operations o ON o.workspace=?1 AND o.operation_id=c.op
          WHERE COALESCE(h.version,0)<>c.base OR o.operation_id IS NOT NULL
              OR (h.record_id IS NOT NULL AND (h.entity<>c.entity OR h.deleted<>0))
      )
      AND NOT EXISTS (
          SELECT 1 FROM candidates c, json_each(c.payload,'$.refs') ref
          WHERE NOT EXISTS (SELECT 1 FROM candidates p WHERE p.id=ref.value)
            AND NOT EXISTS (SELECT 1 FROM sync_heads h WHERE h.workspace=?1
                AND h.record_id=ref.value AND h.deleted=0)
      )
)
INSERT INTO sync_operations(workspace,operation_id,record_id,entity,version,fingerprint,deleted,payload)
SELECT ?1,c.op,c.id,c.entity,c.base+1,c.fingerprint,0,c.payload FROM candidates c
WHERE EXISTS(SELECT 1 FROM ready)
`;
const receipts = `
SELECT o.operation_id,o.version,o.fingerprint
FROM sync_operations o JOIN json_each(?2) candidate
  ON o.operation_id=json_extract(candidate.value,'$.op')
WHERE o.workspace=?1
`;

function valid(change) {
    return object(change) && typeof change.id === "string" && uuid.test(change.id) &&
        typeof change.operation_id === "string" && uuid.test(change.operation_id) && entities.has(change.entity) &&
        Number.isSafeInteger(change.base) && change.base >= 0 && change.base < Number.MAX_SAFE_INTEGER &&
        change.deleted === false && object(change.payload?.values) && object(change.payload?.refs) &&
        Object.keys(change.payload).every(key=>key==="values" || key==="refs") &&
        Object.values(change.payload.values).every(value=>value===null ||
            ["string","boolean"].includes(typeof value) || Number.isFinite(value)) &&
        Object.values(change.payload.refs).every(value=>typeof value==="string" && uuid.test(value));
}

async function read(request) {
    if (!request.body) return null;
    if (Number(request.headers.get("content-length"))>maxBytes) throw tooLarge();
    const reader=request.body.getReader(), decoder=new TextDecoder();
    let bytes=0, text="";
    try {
        for (;;) {
            const {value,done}=await reader.read();
            if (done) break;
            bytes+=value.byteLength;
            if (bytes>maxBytes) {
                await reader.cancel();
                throw tooLarge();
            }
            text+=decoder.decode(value,{stream:true});
        }
        return JSON.parse(text+decoder.decode());
    } catch(error) {
        if (error.status===413) throw error;
        return null;
    } finally {reader.releaseLock();}
}

async function prepare(changes) {
    const candidates=[];
    for (const change of changes) {
        const payload=JSON.stringify(change.payload);
        if (encoder.encode(payload).length>200_000) return null;
        const bytes=encoder.encode(JSON.stringify([change.id,change.entity,change.base,false,payload]));
        const digest=await crypto.subtle.digest("SHA-256",bytes);
        const fingerprint=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
        candidates.push({id:change.id,op:change.operation_id,entity:change.entity,base:change.base,fingerprint,payload});
    }
    return candidates;
}

export function withAtomicSync(p1) {
    return {
        async fetch(request, env, ctx) {
            const url=new URL(request.url);
            if (url.pathname!==route) return p1.fetch(request,env,ctx);
            if (!["GET","POST"].includes(request.method)) return json({error:"method_not_allowed"},405);
            try {
                const identity=await p1.fetch(new Request(new URL("/api/v1/sync/session",url),{
                    headers:{Authorization:request.headers.get("authorization")||""},
                }),env,ctx);
                if (!identity.ok) return identity;
                const {workspace}=await identity.json();
                if (typeof workspace!=="string" || !uuid.test(workspace)) return json({error:"invalid_workspace"},401);
                if (request.method==="GET") {
                    const linked=await env.DB.prepare("SELECT 1 AS linked FROM workspaces WHERE id=? AND source_device IS NOT NULL")
                        .bind(workspace).first();
                    return json({protocol:1,linked:Boolean(linked)});
                }
                const input=await read(request);
                const changes=input?.changes, expectedCursor=input?.expected_cursor;
                if (!Number.isSafeInteger(expectedCursor) || expectedCursor<0 || !Array.isArray(changes) ||
                    changes.length<1 || changes.length>64 || !changes.every(valid) ||
                    new Set(changes.map(row=>row.id)).size!==changes.length ||
                    new Set(changes.map(row=>row.operation_id)).size!==changes.length) return json({error:"invalid_atomic_batch"},400);
                const candidates=await prepare(changes);
                if (!candidates) return json({error:"record_too_large"},413);
                const batch=JSON.stringify(candidates);
                if (encoder.encode(batch).length>maxBatchBytes) throw tooLarge();
                const [,saved]=await env.DB.batch([
                    env.DB.prepare(insert).bind(workspace,expectedCursor,batch),
                    env.DB.prepare(receipts).bind(workspace,batch),
                ]);
                const seen=new Map(saved.results.map(row=>[row.operation_id,row]));
                if (!candidates.every(item=>seen.get(item.op)?.fingerprint===item.fingerprint)) {
                    return json({error:"atomic_conflict"},409);
                }
                return json({results:candidates.map(item=>({
                    operation_id:item.op,status:"accepted",version:seen.get(item.op).version,
                }))});
            } catch(error) {
                if (error.status===413) return json({error:"body_too_large"},413);
                return json({error:"atomic_sync_failed"},500);
            }
        },
    };
}
