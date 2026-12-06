from nutridesktop.data.database import Database
from nutridesktop.data.repositories import PatientRepository
from nutridesktop.services.cloud_sync import initialize,Session
from nutridesktop.services.portal_cache import refresh_cache,cached_followup

def test_portal_cache_preserves_patient_boundary_and_offline_access(tmp_path):
    db=Database(tmp_path/'cache.db');db.initialize()
    patient=PatientRepository(db).create('Paciente','F')
    other=PatientRepository(db).create('Outro','M')
    assert cached_followup(db,patient) is None
    session=Session('a'*32,'b'*64,'qa')
    with db.transaction() as c:
        initialize(c);c.execute("UPDATE nd_sync_scope SET workspace=?",(session.workspace,))
        c.execute("INSERT INTO nd_sync_rows(entity,local_key,record_id,version) VALUES('pacientes',?,?,1)",(str(patient),'c'*32))
    class Transport:
        def portal(self,pid,auth):
            assert pid=='c'*32 and auth.workspace==session.workspace
            return {'entries':[{'id':'d'*32,'kind':'water','ml':250,'day':'2026-12-06'}],'active':True}
    assert refresh_cache(db,Transport(),session)==1
    assert cached_followup(db,patient)['entries'][0]['ml']==250
    assert cached_followup(db,other) is None
    with db.transaction() as c:c.execute("UPDATE nd_sync_scope SET workspace=?",('e'*32,))
    assert cached_followup(db,patient) is None
