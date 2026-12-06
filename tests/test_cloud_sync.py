from pathlib import Path
from uuid import uuid4
import json

import pytest

from nutridesktop.data.database import Database
from nutridesktop.services.cloud_sync import DesktopSync, Session, SyncProblem


class InMemoryTransport:
    def __init__(self):
        self.online = True
        self.records = {}
        self.receipts = {}

    def request(self, path, body=None, session=None, **kwargs):
        if not self.online:
            raise SyncProblem("offline")
        if path == "/link":
            return {"workspace": session.workspace}
        if path == "/push":
            results = []
            for change in body["changes"]:
                operation = change["operation_id"]
                if operation not in self.receipts:
                    current = self.records.get(change["id"])
                    version = current["version"] if current else 0
                    if version != change["base"]:
                        results.append({"operation_id": operation, "status": "conflict", "version": version})
                        continue
                    record = dict(change, version=version + 1, sequence=len(self.receipts) + 1)
                    self.records[change["id"]] = record
                    self.receipts[operation] = {"operation_id": operation, "status": "accepted", "version": record["version"]}
                results.append(self.receipts[operation])
            return {"results": results}
        cursor = int(path.rsplit("=", 1)[1])
        changes = sorted((row for row in self.records.values() if row["sequence"] > cursor), key=lambda row: row["sequence"])
        return {"changes": changes, "cursor": changes[-1]["sequence"] if changes else cursor, "more": False}


def test_offline_queue_and_sqlite_roundtrip(tmp_path: Path):
    db = Database(tmp_path / "nutridesktop.db")
    db.initialize()
    client = InMemoryTransport()
    workspace = Session(uuid4().hex, "a" * 64, "qa")
    service = DesktopSync(db, client)
    service.link(workspace)
    client.online = False
    with db.transaction() as c:
        c.execute("INSERT INTO pacientes(nome,sexo,telefone) VALUES('Paciente fictício','F','0100')")
    with pytest.raises(SyncProblem, match="offline"):
        service.sync(workspace)
    with db.transaction() as c:
        staged = json.loads(c.execute("SELECT wire FROM nd_sync_outbox").fetchone()[0])
        assert staged["payload"]["values"]["telefone"] == "0100"
    client.online = True
    assert service.sync(workspace)[0] == 1
    seen = client.records[staged["id"]]
    web = dict(staged, operation_id=uuid4().hex, base=seen["version"],
               payload={"values": dict(staged["payload"]["values"], telefone="0101"), "refs": {}})
    assert client.request("/push", {"changes": [web]})["results"][0]["status"] == "accepted"
    assert service.sync(workspace) == (0, 1)
    with db.transaction() as c:
        assert c.execute("SELECT telefone FROM pacientes").fetchone()[0] == "0101"
        assert c.execute("SELECT COUNT(*) FROM nd_sync_outbox").fetchone()[0] == 0
    with pytest.raises(SyncProblem, match="outra conta"):
        service.link(Session(uuid4().hex, "b" * 64, "outra"))


def test_local_changes_survive_a_version_conflict(tmp_path: Path):
    db = Database(tmp_path / "nutridesktop.db")
    db.initialize()
    client = InMemoryTransport()
    session = Session(uuid4().hex, "a" * 64, "qa")
    service = DesktopSync(db, client)
    service.link(session)
    with db.transaction() as c:
        c.execute("INSERT INTO pacientes(nome,sexo) VALUES('Original fictício','F')")
    service.sync(session)
    original = next(iter(client.records.values()))
    changed = dict(original, operation_id=uuid4().hex, base=original["version"],
                   payload={"values": dict(original["payload"]["values"], nome="Alteração na web"), "refs": {}})
    client.request("/push", {"changes": [changed]})
    with db.transaction() as c:
        c.execute("UPDATE pacientes SET nome='Alteração no desktop'")
    with pytest.raises(SyncProblem, match="preservadas"):
        service.sync(session)
    with db.transaction() as c:
        assert c.execute("SELECT nome FROM pacientes").fetchone()[0] == "Alteração no desktop"
        assert c.execute("SELECT COUNT(*) FROM nd_sync_outbox").fetchone()[0] == 1

def test_extended_food_and_provenance_roundtrip(tmp_path):
    from nutridesktop.services.food_sources import import_records
    db=Database(tmp_path/'source.db');db.initialize()
    client=InMemoryTransport();session=Session(uuid4().hex,"a"*64,"qa")
    service=DesktopSync(db,client);service.link(session)
    import_records(db,"USDA","QA",[{"source_id":"123","descricao":"Alimento QA","vitamina_b12":1.25,"lisina":500}])
    service.sync(session)
    remote=next(r for r in client.records.values() if r["entity"]=="alimentos")
    assert remote["payload"]["values"]["vitamina_b12"]==1.25
    assert json.loads(remote["payload"]["values"]["nd_source_json"])["source_id"]=="123"
    # Restore an equivalent remote record into a fresh local mirror, not a second linked source.
    other=Database(tmp_path/'mirror.db');other.initialize()
    with other.transaction() as c:
        from nutridesktop.services.cloud_sync import initialize
        initialize(c)
        c.execute("UPDATE nd_sync_scope SET workspace=?",(session.workspace,))
    DesktopSync(other,client).apply([remote],remote["sequence"],session)
    with other.connect() as c:
        assert c.execute("SELECT vitamina_b12 FROM alimentos").fetchone()[0]==1.25
        assert c.execute("SELECT source_id FROM food_source_records").fetchone()[0]=="123"
