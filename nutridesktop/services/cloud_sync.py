"""SQLite synchronization for the NutriDesk P1 HTTP protocol."""
from __future__ import annotations

from dataclasses import dataclass
from hashlib import pbkdf2_hmac, sha256
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from nutridesktop.data.database import Database

SYNC_URL = "https://nutridesk-sync-p1.nutricionistaalmeidavh.workers.dev"
RECORD_ID = re.compile(r"[0-9a-f]{32}")
DIGEST = re.compile(r"[0-9a-f]{64}")
SUFFIX = re.compile(r"(?:\.[a-z0-9]{1,10})?")
MAX_FILE = 10 * 1024 * 1024
TABLES = (
    "pacientes", "alimentos", "receitas", "planos", "avaliacoes", "anamneses_paciente",
    "consultas", "planos_modelo", "document_templates", "clinical_protocols",
    "anamneses_modelo", "diretrizes", "configuracoes", "growth_measurements",
    "documentos_paciente", "fotos_paciente", "lab_panels", "clinical_pack_records",
    "patient_clinical_packs", "manual_pending_actions", "plano_itens", "plano_metas",
    "refeicao_metas", "plano_versoes", "avaliacao_revisoes", "plano_substituicoes",
    "receita_ingredientes", "planos_modelo_itens", "consulta_recorrencias", "consulta_links",
    "lab_results", "timeline_events", "audit_log", "import_history",
)
REFERENCE_TYPES = {
    "paciente": "pacientes", "consulta": "consultas", "avaliacao": "avaliacoes",
    "plano": "planos", "anamnese": "anamneses_paciente", "documento": "documentos_paciente",
    "foto": "fotos_paciente", "laboratorio": "lab_panels", "crescimento": "growth_measurements",
    "pack_clinico": "clinical_pack_records",
}
VIRTUAL_REFS = {"planos": {"parent_plan_id": "planos"}, "plano_itens": {"receita_id": "receitas"},
                "consultas": {"retorno_de_id": "consultas"}}
CLINIC_SETTINGS = frozenset({
    "clinica_nome", "clinica_identidade", "clinica_endereco", "profissional_nome",
    "profissional_crn", "profissional_telefone", "profissional_email",
})
FILE_TABLES = {"documentos_paciente", "fotos_paciente"}
ROWS_PER_PUSH = 10


class SyncProblem(RuntimeError):
    pass


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(data):
    return sha256(data).hexdigest()


@dataclass(frozen=True)
class Session:
    workspace: str
    token: str
    username: str


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class CloudClient:
    def __init__(self, url=SYNC_URL):
        self.url = url.rstrip("/")
        self.opener = build_opener(NoRedirects())

    def request(self, path, body=None, session=None, method=None, binary=False, *, prefix="/api/v1/sync"):
        data = body if isinstance(body, bytes) else canonical(body).encode() if body is not None else None
        headers = {"User-Agent": "NutriDesk/6.5.6"}
        if data is not None:
            headers["Content-Type"] = "application/octet-stream" if isinstance(body, bytes) else "application/json"
        if session:
            headers["Authorization"] = "Bearer " + session.token
        req = Request(self.url + prefix + path, data=data, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=12) as response:
                raw = response.read(MAX_FILE + 1 if binary else 8 * MAX_FILE)
                if binary and len(raw) > MAX_FILE:
                    raise SyncProblem("O anexo excede 10 MiB.")
                return raw if binary else json.loads(raw)
        except HTTPError as error:
            if error.code == 401:
                raise SyncProblem("Usuário, senha ou sessão inválidos. Entre novamente.") from error
            if error.code == 409:
                raise SyncProblem("A conta já está vinculada a outro banco local ou o usuário já existe.") from error
            raise SyncProblem(f"O servidor de sincronização respondeu HTTP {error.code}.") from error
        except (URLError, TimeoutError) as error:
            raise SyncProblem("Sem conexão com o servidor. As alterações continuam no SQLite.") from error

    def portal(self, patient_id, session):
        if not RECORD_ID.fullmatch(patient_id):raise SyncProblem("Paciente inválido.")
        return self.request("/clinic/"+patient_id+"/entries",session=session,prefix="/api/v1/portal")

    def authenticate(self, username, password, register=False):
        username = username.strip().lower()
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,31}", username):
            raise SyncProblem("Use entre 3 e 32 caracteres no usuário, sem espaços.")
        if not password or (register and len(password) < 12):
            raise SyncProblem("Informe a senha. No cadastro, use pelo menos 12 caracteres.")
        salt = uuid4().hex + uuid4().hex if register else self.request("/account/challenge", {"username": username})["salt"]
        if not DIGEST.fullmatch(salt):
            raise SyncProblem("O servidor retornou uma credencial inválida.")
        credential = pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000).hex()
        fields = dict(username=username, credential=credential)
        if register:
            fields["client_salt"] = salt
        payload = self.request("/account/register" if register else "/account/login", fields)
        if not RECORD_ID.fullmatch(payload["workspace"]) or not DIGEST.fullmatch(payload["token"]):
            raise SyncProblem("O servidor retornou uma sessão inválida.")
        return Session(payload["workspace"], payload["token"], username)


def initialize(c):
    c.execute("""CREATE TABLE IF NOT EXISTS nd_sync_scope(
        id INTEGER PRIMARY KEY CHECK(id=1),device TEXT NOT NULL,workspace TEXT,cursor INTEGER NOT NULL DEFAULT 0)""")
    c.execute("INSERT OR IGNORE INTO nd_sync_scope(id,device) VALUES(1,?)", (uuid4().hex,))
    c.execute("""CREATE TABLE IF NOT EXISTS nd_sync_rows(
        entity TEXT NOT NULL,local_key TEXT NOT NULL,record_id TEXT UNIQUE NOT NULL,
        version INTEGER NOT NULL DEFAULT 0,digest TEXT,deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(entity,local_key))""")
    c.execute("""CREATE TABLE IF NOT EXISTS nd_sync_outbox(
        operation_id TEXT PRIMARY KEY,entity TEXT NOT NULL,local_key TEXT NOT NULL,
        wire TEXT NOT NULL,digest TEXT,file_path TEXT,UNIQUE(entity,local_key))""")


@dataclass(frozen=True)
class Table:
    columns: frozenset[str]
    foreign: dict[str, str]
    key: str


def schema(c):
    result = {}
    for entity in TABLES:
        cols = c.execute(f"PRAGMA table_info({entity})").fetchall()
        if not cols:
            continue
        foreign = {r["from"]: r["table"] for r in c.execute(f"PRAGMA foreign_key_list({entity})")
                   if r["table"] in TABLES}
        foreign.update(VIRTUAL_REFS.get(entity, {}))
        result[entity] = Table(frozenset(r["name"] for r in cols), foreign,
                               "chave" if entity == "configuracoes" else "id")
    return result


def references(entity, table, values, explicit=None, entity_ids=None):
    result = dict(table.foreign)
    discriminator = {"timeline_events": "event_type", "audit_log": "entity_type", "consulta_links": "tipo"}.get(entity)
    if discriminator:
        target = REFERENCE_TYPES.get(values.get(discriminator))
        if target:
            result["entity_id"] = target
        elif explicit and "entity_id" in explicit:
            result["entity_id"] = entity_ids.get(explicit["entity_id"], (None, None))[0]
        else:
            result["entity_id"] = None
    return result


def selected_rows(c, entity):
    rows = c.execute(f"SELECT * FROM {entity}")
    return [dict(row) for row in rows if entity != "configuracoes" or row["chave"] in CLINIC_SETTINGS]


def local_path(db, entity, value):
    folder = "pacientes_arquivos" if entity == "documentos_paciente" else "fotos_pacientes"
    root = (db.path.parent / folder).resolve()
    path = Path(value).resolve() if value else None
    return path if path and path.is_relative_to(root) and path.is_file() else None


def encode(db, entity, table, row, ids, c=None):
    values = dict(row)
    if table.key == "id":
        values.pop("id", None)
    links = {}
    for key, target in references(entity, table, values).items():
        local_key = values.pop(key, None)
        linked = ids.get((target, str(local_key)))
        if linked:
            links[key] = linked
    if entity == "alimentos" and c is not None:
        source = c.execute("SELECT source,source_id,edition,payload_sha256,imported_at FROM food_source_records WHERE food_id=?",(row["id"],)).fetchone()
        if source:values["nd_source_json"]=canonical(dict(source))
    payload = {"values": values, "refs": links}
    path = None
    if entity in FILE_TABLES:
        path = local_path(db, entity, values.pop("caminho", None))
        if path and 0 < path.stat().st_size <= MAX_FILE:
            suffix = path.suffix.lower()
            payload["file"] = {"hash": digest(path.read_bytes()),
                               "suffix": suffix if SUFFIX.fullmatch(suffix) else ""}
        else:
            path = None
    if entity == "avaliacao_revisoes":
        try:
            saved = json.loads(values.get("snapshot_json"))
            for key, target in (("id", "avaliacoes"), ("paciente_id", "pacientes")):
                val = saved.get(key)
                if type(val) is int:
                    saved[key] = {"sync_id": ids.get((target, str(val))), "historical_id": val}
            values["snapshot_json"] = canonical(saved)
        except (ValueError, TypeError, AttributeError):
            pass
    return payload, path


def read_row(c, entity, table, key):
    row = c.execute(f"SELECT * FROM {entity} WHERE {table.key}=?", (key,)).fetchone()
    return dict(row) if row else None


def snapshot(c, db, tables):
    all_rows = {}
    for entity, table in tables.items():
        rows = selected_rows(c, entity)
        all_rows[entity] = rows
        c.executemany("INSERT OR IGNORE INTO nd_sync_rows(entity,local_key,record_id) VALUES(?,?,?)",
                      [(entity, str(row[table.key]), uuid4().hex) for row in rows])
    known = {(r["entity"], r["local_key"]): dict(r) for r in c.execute("SELECT * FROM nd_sync_rows")}
    ids = {key: meta["record_id"] for key, meta in known.items()}
    pending = {(r["entity"], r["local_key"]) for r in c.execute("SELECT entity,local_key FROM nd_sync_outbox")}
    seen = set()
    for entity, rows in all_rows.items():
        for row in rows:
            key = (entity, str(row[tables[entity].key]))
            seen.add(key)
            if key in pending:
                continue
            payload, path = encode(db, entity, tables[entity], row, ids, c)
            hashed = digest(canonical(payload).encode())
            if hashed != known[key]["digest"]:
                queue(c, known[key], payload, hashed, path)
    for key, meta in known.items():
        if key not in seen and key not in pending and meta["version"] and not meta["deleted"]:
            queue(c, meta, None, None, None)


def queue(c, meta, payload, hashed, path):
    operation_id = uuid4().hex
    wire = dict(id=meta["record_id"], operation_id=operation_id, entity=meta["entity"],
                base=meta["version"], deleted=payload is None, payload=payload)
    c.execute("INSERT INTO nd_sync_outbox VALUES(?,?,?,?,?,?)",
              (operation_id, meta["entity"], meta["local_key"], canonical(wire), hashed, str(path) if path else None))


class DesktopSync:
    def __init__(self, db: Database, client=None):
        self.db = db
        self.client = client or CloudClient()

    def link(self, session):
        with self.db.transaction() as c:
            initialize(c)
            scope = c.execute("SELECT * FROM nd_sync_scope").fetchone()
            if scope["workspace"] not in (None, session.workspace):
                raise SyncProblem("Este banco SQLite pertence a outra conta do NutriDesk.")
            device = scope["device"]
        reply = self.client.request("/link", {"device": device}, session)
        if reply.get("workspace") != session.workspace:
            raise SyncProblem("O servidor não confirmou o vínculo deste banco.")
        with self.db.transaction() as c:
            updated = c.execute("""UPDATE nd_sync_scope SET workspace=? WHERE id=1
                                  AND (workspace IS NULL OR workspace=?)""", (session.workspace, session.workspace))
            if not updated.rowcount:
                raise SyncProblem("Este banco SQLite pertence a outra conta do NutriDesk.")

    def push(self, session):
        sent = 0
        while True:
            with self.db.transaction() as c:
                batch = [dict(row) for row in c.execute(
                    "SELECT * FROM nd_sync_outbox ORDER BY rowid LIMIT ?", (ROWS_PER_PUSH,))]
            if not batch:
                return sent
            operations = [json.loads(row["wire"]) for row in batch]
            for row, operation in zip(batch, operations):
                file = (operation["payload"] or {}).get("file")
                if file:
                    with Path(row["file_path"]).open("rb") as handle:
                        data = handle.read(MAX_FILE + 1)
                    if digest(data) != file["hash"]:
                        raise SyncProblem("Um anexo mudou durante o envio. O arquivo original segue no SQLite.")
                    self.client.request("/files/" + file["hash"], data, session, method="PUT")
            receipts = self.client.request("/push", {"changes": operations}, session)["results"]
            if len(receipts) != len(batch):
                raise SyncProblem("O servidor retornou um recibo incompleto.")
            failed = False
            with self.db.transaction() as c:
                for row, operation, receipt in zip(batch, operations, receipts):
                    if receipt.get("operation_id") != row["operation_id"] or receipt.get("status") != "accepted":
                        failed = True
                        continue
                    c.execute("UPDATE nd_sync_rows SET version=?,digest=?,deleted=? WHERE entity=? AND local_key=?",
                              (receipt["version"], row["digest"], int(operation["deleted"]), row["entity"], row["local_key"]))
                    c.execute("DELETE FROM nd_sync_outbox WHERE operation_id=?", (row["operation_id"],))
                    sent += 1
            if failed:
                raise SyncProblem("Uma alteração foi feita em outro dispositivo. As edições locais foram preservadas.")

    def sync(self, session):
        with self.db.transaction() as c:
            initialize(c)
            scope = c.execute("SELECT * FROM nd_sync_scope").fetchone()
            if scope["workspace"] != session.workspace:
                raise SyncProblem("Vincule este banco ao consultório antes de sincronizar.")
            cursor = scope["cursor"]
            snapshot(c, self.db, schema(c))
        sent = self.push(session)
        remote = []
        next_cursor = cursor
        while True:
            page = self.client.request(f"/pull?after={next_cursor}", session=session)
            remote.extend(page["changes"])
            if not page["more"]:
                break
            if page["cursor"] <= next_cursor:
                raise SyncProblem("O servidor retornou um cursor inválido.")
            next_cursor = page["cursor"]
        downloaded = self.apply(remote, page["cursor"], session)
        with self.db.transaction() as c:
            snapshot(c, self.db, schema(c))
        sent += self.push(session)
        # Optional read-only cache; an unavailable portal must not break core sync.
        self.portal_cache_error = False
        if hasattr(self.client,"portal"):
            try:
                from nutridesktop.services.portal_cache import refresh_cache
                refresh_cache(self.db,self.client,session)
            except (SyncProblem,ValueError):
                self.portal_cache_error = True
        return sent, downloaded

    def apply(self, records, cursor, session):
        with self.db.transaction() as c:
            versions = {r["record_id"]: r["version"] for r in c.execute("SELECT record_id,version FROM nd_sync_rows")}
        active = [record for record in records if record["version"] > versions.get(record["id"], 0)]
        files = {}
        for record in active:
            encoded = (record["payload"] or {}).get("file")
            if not encoded or record["entity"] not in FILE_TABLES:
                continue
            sha, suffix = encoded["hash"], encoded["suffix"]
            if not DIGEST.fullmatch(sha) or not SUFFIX.fullmatch(suffix):
                raise SyncProblem("O servidor retornou um anexo inválido.")
            contents = self.client.request("/files/" + sha, session=session, binary=True)
            if digest(contents) != sha:
                raise SyncProblem("O arquivo recebido falhou na verificação de integridade.")
            files[record["id"]] = (sha, suffix, contents)
        with self.db.transaction() as c:
            result = apply_rows(c, self.db, active, files)
            c.execute("UPDATE nd_sync_scope SET cursor=? WHERE id=1", (cursor,))
        return result


def apply_rows(c, db, records, files):
    c.execute("PRAGMA defer_foreign_keys=ON")
    tables = schema(c)
    local = {r["record_id"]: dict(r) for r in c.execute("SELECT * FROM nd_sync_rows")}
    ids = {(r["entity"], r["local_key"]): r["record_id"] for r in local.values()}
    known_records = []
    for change in records:
        entity, record_id = change["entity"], change["id"]
        if entity not in tables or not RECORD_ID.fullmatch(record_id):
            raise SyncProblem("A atualização recebida exige uma versão compatível do NutriDesk.")
        previous = local.get(record_id)
        if previous and previous["entity"] != entity:
            raise SyncProblem("O servidor retornou um tipo de registro divergente.")
        if previous:
            row = read_row(c, entity, tables[entity], previous["local_key"])
            current = digest(canonical(encode(db, entity, tables[entity], row, ids, c)[0]).encode()) if row else None
            if current != previous["digest"]:
                raise SyncProblem("O mesmo registro recebeu alterações no desktop e na web. Os dados locais foram preservados.")
        known_records.append((change, previous))

    targets = {id: (value["entity"], value["local_key"]) for id, value in local.items()}
    last = {}
    for change, previous in known_records:
        entity, rid = change["entity"], change["id"]
        if change["deleted"] or previous:
            continue
        table = tables[entity]
        if entity == "configuracoes":
            key = change["payload"]["values"].get("chave")
            if key not in CLINIC_SETTINGS:
                continue
        else:
            if entity not in last:
                sequence = c.execute("SELECT seq FROM sqlite_sequence WHERE name=?", (entity,)).fetchone()
                high = c.execute(f"SELECT COALESCE(MAX({table.key}),0) FROM {entity}").fetchone()[0]
                last[entity] = max(sequence[0] if sequence else 0, high)
            last[entity] += 1
            key = str(last[entity])
        targets[rid] = (entity, key)
        ids[(entity, key)] = rid

    # Applying historic status before inserts avoids the SQLite unique active-plan index.
    ordered = sorted(known_records, key=lambda pair: (not pair[0]["deleted"], pair[1] is None))
    applied = []
    for change, previous in ordered:
        entity, rid = change["entity"], change["id"]
        if rid not in targets:
            continue
        _, local_key = targets[rid]
        table = tables[entity]
        if change["deleted"]:
            c.execute(f"DELETE FROM {entity} WHERE {table.key}=?", (local_key,))
        else:
            write_row(c, db, change, table, local_key, targets, files.get(rid), previous)
        applied.append((change, entity, rid, local_key, table))

    for change, entity, rid, key, table in applied:
        row = read_row(c, entity, table, key)
        hashed = digest(canonical(encode(db, entity, table, row, ids, c)[0]).encode()) if row else None
        c.execute("""INSERT INTO nd_sync_rows(entity,local_key,record_id,version,digest,deleted)
                     VALUES(?,?,?,?,?,?) ON CONFLICT(entity,local_key) DO UPDATE SET
                     version=excluded.version,digest=excluded.digest,deleted=excluded.deleted,record_id=excluded.record_id""",
                  (entity, key, rid, change["version"], hashed, int(change["deleted"])))
    return len(applied)


def write_row(c, db, change, table, key, targets, file, previous):
    entity, payload = change["entity"], change["payload"]
    linked = references(entity, table, payload["values"], payload["refs"], targets)
    values = {name: value for name, value in payload["values"].items()
              if name in table.columns and name not in linked and name not in (table.key, "caminho")}
    for name, target in linked.items():
        if name not in table.columns:
            continue
        ref = payload["refs"].get(name)
        if ref and (ref not in targets or targets[ref][0] != target):
            raise SyncProblem("A atualização contém uma referência clínica ausente ou incompatível.")
        values[name] = int(targets[ref][1]) if ref else None
    if entity in FILE_TABLES:
        if file:
            sha, suffix, contents = file
            folder = "pacientes_arquivos" if entity == "documentos_paciente" else "fotos_pacientes"
            target = db.path.parent / folder / str(values["paciente_id"]) / (sha + suffix)
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.is_file() or digest(target.read_bytes()) != sha:
                temp = target.with_suffix(target.suffix + "." + uuid4().hex + ".tmp")
                temp.write_bytes(contents)
                temp.replace(target)
            values["caminho"] = str(target)
            if entity == "documentos_paciente":
                values.update(sha256=sha, managed=1)
        elif not previous:
            if entity == "fotos_paciente":
                raise SyncProblem("A foto recebida ainda não tem um arquivo disponível no servidor.")
            values["caminho"] = ""
    if entity == "avaliacao_revisoes":
        try:
            data = json.loads(values.get("snapshot_json"))
            for name in ("id", "paciente_id"):
                if isinstance(data.get(name), dict):
                    ref = data[name].get("sync_id")
                    data[name] = int(targets[ref][1]) if ref in targets else data[name].get("historical_id")
            values["snapshot_json"] = canonical(data)
        except (ValueError, TypeError, AttributeError):
            pass
    values[table.key] = key
    columns = list(values)
    placeholders = ",".join("?" for _ in columns)
    update = ",".join(f"{name}=excluded.{name}" for name in columns if name != table.key)
    conflict = f"DO UPDATE SET {update}" if update else "DO NOTHING"
    c.execute(f"INSERT INTO {entity}({','.join(columns)}) VALUES({placeholders}) "
              f"ON CONFLICT({table.key}) {conflict}", list(values.values()))
    if entity=="alimentos" and "nd_source_json" in payload["values"]:
        from nutridesktop.services.food_sources import restore_source_provenance
        restore_source_provenance(c,int(key),payload["values"]["nd_source_json"])
