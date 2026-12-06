CREATE TABLE IF NOT EXISTS portal_grants (
 workspace TEXT NOT NULL, patient_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, plan_json TEXT,
 PRIMARY KEY(workspace,patient_id)
);
CREATE TABLE IF NOT EXISTS portal_entries (
 workspace TEXT NOT NULL, patient_id TEXT NOT NULL, id TEXT NOT NULL,
 day TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,patient_id,id)
);
CREATE INDEX IF NOT EXISTS portal_entries_day ON portal_entries(workspace,patient_id,day,id);
CREATE TABLE IF NOT EXISTS portal_publications (
 workspace TEXT NOT NULL, patient_id TEXT NOT NULL, publication_id TEXT NOT NULL, plan_json TEXT NOT NULL,
 PRIMARY KEY(workspace,patient_id,publication_id)
);
