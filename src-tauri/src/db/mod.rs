use crate::error::AppResult;
use rusqlite::Connection;
use std::path::Path;

pub const CURRENT_SCHEMA_VERSION: i64 = 1;

pub fn initialize(db_path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(db_path)?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA synchronous = NORMAL;
        ",
    )?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(db_path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = std::fs::set_permissions(db_path, perms);
        }
    }

    run_migrations(&conn)?;
    Ok(conn)
}

fn run_migrations(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS vault_meta (
            id                  INTEGER PRIMARY KEY CHECK (id = 1),
            vault_id            TEXT NOT NULL,
            schema_version      INTEGER NOT NULL DEFAULT 1,
            kdf_algorithm       TEXT NOT NULL DEFAULT 'argon2id',
            kdf_salt            BLOB,
            kdf_memory_kib      INTEGER NOT NULL DEFAULT 65536,
            kdf_iterations      INTEGER NOT NULL DEFAULT 3,
            kdf_parallelism     INTEGER NOT NULL DEFAULT 4,
            wrapped_vmk         BLOB,
            wrapped_vmk_nonce   BLOB,
            created_at          TEXT NOT NULL,
            updated_at          TEXT NOT NULL,
            last_unlocked_at    TEXT
        );

        CREATE TABLE IF NOT EXISTS projects (
            id              TEXT PRIMARY KEY,
            name            TEXT NOT NULL,
            slug            TEXT NOT NULL UNIQUE,
            description     TEXT NOT NULL DEFAULT '',
            repo_url        TEXT NOT NULL DEFAULT '',
            is_archived     INTEGER NOT NULL DEFAULT 0,
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL,
            deleted_at      TEXT
        );

        CREATE TABLE IF NOT EXISTS environments (
            id              TEXT PRIMARY KEY,
            project_id      TEXT NOT NULL,
            name            TEXT NOT NULL,
            kind            TEXT NOT NULL CHECK (kind IN ('development', 'testing', 'staging', 'production', 'custom')),
            is_protected    INTEGER NOT NULL DEFAULT 0,
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL,
            deleted_at      TEXT,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            UNIQUE (project_id, name)
        );

        CREATE TABLE IF NOT EXISTS secrets (
            id                  TEXT PRIMARY KEY,
            project_id          TEXT NOT NULL,
            environment_id      TEXT NOT NULL,
            name                TEXT NOT NULL,
            secret_type         TEXT NOT NULL,
            description         TEXT NOT NULL DEFAULT '',
            encrypted_value     BLOB NOT NULL,
            nonce               BLOB NOT NULL,
            wrapped_dek         BLOB NOT NULL,
            wrapped_dek_nonce   BLOB NOT NULL,
            version             INTEGER NOT NULL DEFAULT 1,
            expires_at          TEXT,
            owner_label         TEXT NOT NULL DEFAULT 'local',
            created_at          TEXT NOT NULL,
            updated_at          TEXT NOT NULL,
            deleted_at          TEXT,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE,
            UNIQUE (environment_id, name)
        );

        CREATE TABLE IF NOT EXISTS secret_versions (
            id                  TEXT PRIMARY KEY,
            secret_id           TEXT NOT NULL,
            version             INTEGER NOT NULL,
            encrypted_value     BLOB NOT NULL,
            nonce               BLOB NOT NULL,
            wrapped_dek         BLOB NOT NULL,
            wrapped_dek_nonce   BLOB NOT NULL,
            created_at          TEXT NOT NULL,
            FOREIGN KEY (secret_id) REFERENCES secrets(id) ON DELETE CASCADE,
            UNIQUE (secret_id, version)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id              TEXT PRIMARY KEY,
            action          TEXT NOT NULL,
            entity_type     TEXT NOT NULL DEFAULT 'system',
            entity_id       TEXT,
            project_id      TEXT,
            environment_id  TEXT,
            result          TEXT NOT NULL CHECK (result IN ('success', 'denied', 'error')),
            detail          TEXT NOT NULL DEFAULT '',
            device_id       TEXT NOT NULL DEFAULT 'local-device',
            created_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key         TEXT PRIMARY KEY,
            value       TEXT NOT NULL,
            updated_at  TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS organizations (
            id              TEXT PRIMARY KEY,
            name            TEXT NOT NULL,
            slug            TEXT NOT NULL UNIQUE,
            description     TEXT NOT NULL DEFAULT '',
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS organization_members (
            id              TEXT PRIMARY KEY,
            organization_id TEXT NOT NULL,
            full_name       TEXT NOT NULL,
            email           TEXT NOT NULL,
            role            TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'developer', 'viewer')),
            status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL,
            FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
            UNIQUE (organization_id, email)
        );

        CREATE TABLE IF NOT EXISTS invitations (
            id              TEXT PRIMARY KEY,
            organization_id TEXT NOT NULL,
            email           TEXT NOT NULL,
            role            TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'developer', 'viewer')),
            status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
            created_at      TEXT NOT NULL,
            expires_at      TEXT NOT NULL,
            FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS security_findings (
            id              TEXT PRIMARY KEY,
            source_label    TEXT NOT NULL,
            file_path       TEXT NOT NULL,
            line_number     INTEGER NOT NULL,
            rule_id         TEXT NOT NULL,
            severity        TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
            match_preview   TEXT NOT NULL,
            status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'false_positive')),
            detected_at     TEXT NOT NULL,
            resolved_at     TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_environments_project ON environments(project_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_project ON secrets(project_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_env ON secrets(environment_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_expires ON secrets(expires_at);
        CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_members_org ON organization_members(organization_id);
        CREATE INDEX IF NOT EXISTS idx_invitations_org ON invitations(organization_id);
        CREATE INDEX IF NOT EXISTS idx_findings_status ON security_findings(status);
        ",
    )?;

    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)",
        ("theme", "dark", &now),
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)",
        ("auto_lock_minutes", "15", &now),
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)",
        ("clipboard_clear_seconds", "30", &now),
    )?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_schema_in_memory() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        run_migrations(&conn).expect("migrations should succeed");

        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('vault_meta','projects','environments','secrets','secret_versions','audit_logs','app_settings','organizations','organization_members','invitations','security_findings')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 11);
    }
}
