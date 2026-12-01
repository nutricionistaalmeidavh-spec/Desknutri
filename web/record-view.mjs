export function createRecordView(client){
 let records=new Map(),cursor=0,scope=null,epoch=0,loading=false;
 const clone=v=>JSON.parse(JSON.stringify(v)),current=()=>client.session()?.workspace??null;
 function clear(){epoch++;records=new Map();cursor=0;scope=null;loading=false;}
 function check(){if(scope!==current())clear();}
 function list(entity){check();return [...records.values()].filter(r=>!r.deleted&&r.entity===entity).map(clone);}
 async function refresh(){check();const workspace=current();if(!workspace)throw Error("session_required");if(loading)throw Error("refresh_in_progress");loading=true;scope=workspace;const generation=epoch;let staged=new Map(records),next=cursor;try{let more=true,pages=0;while(more){if(++pages>10000)throw Error("page_limit");const page=await client.pull(next);if(generation!==epoch||current()!==workspace)throw Error("session_changed");for(const row of page.changes){const previous=staged.get(row.id);if(previous&&(previous.entity!==row.entity||row.version<=previous.version))throw Error("invalid_record_version");staged.set(row.id,clone(row));}next=page.cursor;more=page.more;}if(generation!==epoch||current()!==workspace)throw Error("session_changed");records=staged;cursor=next;return {cursor,count:[...records.values()].filter(r=>!r.deleted).length};}finally{if(generation===epoch)loading=false;}}
 return Object.freeze({clear,refresh,list,get(id){check();const row=records.get(id);return row&&!row.deleted?clone(row):null;},related:(entity,id)=>list(entity).filter(r=>r.payload?.refs?.paciente_id===id),patient:id=>list("pacientes").find(r=>r.id===id)??null,cursor(){check();return cursor;}});
}
