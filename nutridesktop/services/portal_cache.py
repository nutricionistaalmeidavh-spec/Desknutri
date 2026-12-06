"""Local read-only mirror of patient-entered data, separated from clinical records."""
from datetime import datetime, timezone
import json
from nutridesktop.services.cloud_sync import RECORD_ID

def refresh_cache(db, client, session):
    with db.connect() as c:
        scope=c.execute("SELECT workspace FROM nd_sync_scope WHERE id=1").fetchone()
        if not scope or scope[0]!=session.workspace:raise ValueError("Conta de sincronização incompatível.")
        patients=c.execute("""SELECT p.id,m.record_id FROM pacientes p JOIN nd_sync_rows m
            ON m.entity='pacientes' AND m.local_key=CAST(p.id AS TEXT)
            WHERE m.version>0 AND m.deleted=0 AND p.arquivado_em IS NULL""").fetchall()
    # Server responses contain no photos, access codes or credentials.
    # Bound each pass to a batch; rotate using least-recently-refreshed rows.
    with db.connect() as c:
        cached={r['paciente_id']:r['refreshed_at'] for r in c.execute("SELECT paciente_id,refreshed_at FROM portal_patient_cache WHERE workspace=?",(session.workspace,))}
    patients=sorted(patients,key=lambda r:cached.get(r['id'],""))[:20]
    for patient in patients:
        remote=patient['record_id'];pid=patient['id']
        data=client.portal(remote,session)
        if not isinstance(data,dict) or not isinstance(data.get('entries'),list) or len(data['entries'])>500:raise ValueError("Resposta do portal inválida.")
        entries=data['entries']
        if any(not isinstance(e,dict) or not RECORD_ID.fullmatch(str(e.get('id',''))) for e in entries):raise ValueError("Registro de acompanhamento inválido.")
        payload={k:data.get(k) for k in ('plan','publications','entries','active','truncated')}
        with db.transaction() as c:
            linked=c.execute("""SELECT 1 FROM nd_sync_scope s JOIN nd_sync_rows m
                ON m.entity='pacientes' AND m.local_key=? AND m.record_id=? AND m.deleted=0
                JOIN pacientes p ON p.id=CAST(m.local_key AS INTEGER)
                WHERE s.id=1 AND s.workspace=? AND p.arquivado_em IS NULL""",(str(pid),remote,session.workspace)).fetchone()
            if not linked:continue
            c.execute("""INSERT INTO portal_patient_cache VALUES(?,?,?,?,?)
                ON CONFLICT(paciente_id) DO UPDATE SET workspace=excluded.workspace,remote_patient_id=excluded.remote_patient_id,
                payload_json=excluded.payload_json,refreshed_at=excluded.refreshed_at""",
                (pid,session.workspace,remote,json.dumps(payload,ensure_ascii=False,allow_nan=False),datetime.now(timezone.utc).isoformat()))
    return len(patients)

def cached_followup(db,pid):
    with db.connect() as c:
        # Old/offline clients have no linked account; never initialize a session on read.
        if not c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nd_sync_scope'").fetchone():return None
        row=c.execute("""SELECT pc.payload_json,pc.refreshed_at FROM portal_patient_cache pc
            JOIN nd_sync_scope s ON s.id=1 AND s.workspace=pc.workspace
            JOIN nd_sync_rows m ON m.entity='pacientes' AND m.local_key=CAST(pc.paciente_id AS TEXT)
             AND m.record_id=pc.remote_patient_id AND m.deleted=0 WHERE pc.paciente_id=?""",(pid,)).fetchone()
        if not row:return None
        return {**json.loads(row[0]),'refreshed_at':row[1]}

def followup_summary(data):
    """Mirror the web rules for the last synced patient diary; never infer missing intake."""
    from collections import defaultdict
    from math import isfinite
    keys=("kcal","proteina","carboidrato","lipideos")
    def known(v):return type(v) in (int,float) and isfinite(v) and v>=0
    def totals(items):
        return {k:sum(x["nutrients"][k] for x in items) if items and all(known((x.get("nutrients") or {}).get(k)) for x in items) else None for k in keys}
    versions={x["publication_id"]:x for x in data.get("publications") or [] if x.get("publication_id")}
    plan=data.get("plan")
    if plan and plan.get("publication_id"):
        versions[plan["publication_id"]]={**plan,"prescribed":totals(plan.get("items",[]))}
    groups=defaultdict(list)
    for row in data.get("entries") or []:groups[row.get("day","")].append(row)
    days=[]
    for day,rows in sorted(groups.items()):
        meals=[e for e in rows if e.get("kind")=="meal"]
        reviews=[e for e in rows if e.get("kind")=="review"]
        review=reviews[-1] if reviews else {}
        publication=meals[0].get("publication_id") if meals else None
        version=versions.get(publication)
        matched=[e for e in meals if e.get("publication_id")==publication and e.get("nutrients")]
        comparable=bool(version and review.get("coverage")=="complete" and meals and len(matched)==len(meals))
        consumed=totals(matched);prescribed=(version or {}).get("prescribed",{})
        percent={k:100*consumed[k]/prescribed[k] if comparable and consumed[k] is not None and known(prescribed.get(k)) and prescribed[k]>0 else None for k in keys}
        days.append({"day":day,"version":(version or {}).get("version"),"coverage":review.get("coverage","unreported"),
            "mealCount":len(meals),"matched":len(matched),"comparable":comparable,"percent":percent,
            "water":sum(e["ml"] for e in rows if e.get("kind")=="water" and known(e.get("ml"))),
            "difficulties":[e["difficulty"] for e in reviews if e.get("difficulty")],
            "symptoms":[e for e in rows if e.get("kind")=="symptom"]})
    return days
