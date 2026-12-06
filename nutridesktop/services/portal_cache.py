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
    # Query only patients with an existing portal cache or explicitly published portal.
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
