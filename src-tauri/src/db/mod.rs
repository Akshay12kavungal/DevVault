use crate::error::AppResult;
use rusqlite::Connection;
use std::path::Path;

pub const CURRENT_SCHEMA_VERSION: i64 = 2;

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

        CREATE TABLE IF NOT EXISTS server_groups (
            id              TEXT PRIMARY KEY,
            name            TEXT NOT NULL UNIQUE,
            group_type      TEXT NOT NULL CHECK (group_type IN ('project', 'environment', 'client', 'server_type')),
            description     TEXT NOT NULL DEFAULT '',
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS servers (
            id                  TEXT PRIMARY KEY,
            name                TEXT NOT NULL,
            host                TEXT NOT NULL,
            port                INTEGER NOT NULL DEFAULT 22 CHECK (port BETWEEN 1 AND 65535),
            username            TEXT NOT NULL,
            auth_method         TEXT NOT NULL CHECK (auth_method IN ('ssh_key', 'ssh_key_passphrase', 'password', 'ssh_agent', 'openssh_import')),
            credential_id       TEXT,
            project_id          TEXT,
            environment_id      TEXT,
            group_id            TEXT,
            environment_kind    TEXT NOT NULL DEFAULT 'development' CHECK (environment_kind IN ('development', 'testing', 'staging', 'production', 'custom')),
            description         TEXT NOT NULL DEFAULT '',
            tags                TEXT NOT NULL DEFAULT '',
            last_connected_at   TEXT,
            last_status         TEXT NOT NULL DEFAULT 'disconnected' CHECK (last_status IN ('connected', 'disconnected', 'error')),
            created_at          TEXT NOT NULL,
            updated_at          TEXT NOT NULL,
            deleted_at          TEXT,
            FOREIGN KEY (credential_id) REFERENCES secrets(id) ON DELETE SET NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
            FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL,
            FOREIGN KEY (group_id) REFERENCES server_groups(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS known_hosts (
            id                  TEXT PRIMARY KEY,
            host                TEXT NOT NULL,
            port                INTEGER NOT NULL DEFAULT 22,
            key_type            TEXT NOT NULL,
            fingerprint_sha256  TEXT NOT NULL,
            public_key          TEXT NOT NULL,
            trusted_at          TEXT NOT NULL,
            last_seen_at        TEXT NOT NULL,
            UNIQUE (host, port, key_type)
        );

        CREATE TABLE IF NOT EXISTS connection_history (
            id              TEXT PRIMARY KEY,
            server_id       TEXT NOT NULL,
            started_at      TEXT NOT NULL,
            ended_at        TEXT,
            status          TEXT NOT NULL CHECK (status IN ('connected', 'disconnected', 'failed', 'host_key_rejected')),
            exit_reason     TEXT NOT NULL DEFAULT '',
            client_os       TEXT NOT NULL DEFAULT '',
            FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS database_connections (
            id              TEXT PRIMARY KEY,
            project_id      TEXT,
            environment_id  TEXT,
            name            TEXT NOT NULL,
            engine          TEXT NOT NULL CHECK (engine IN ('postgresql', 'mysql', 'redis')),
            host            TEXT NOT NULL,
            port            INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
            database_name   TEXT NOT NULL DEFAULT '',
            username        TEXT NOT NULL DEFAULT '',
            credential_id   TEXT,
            ssl_mode        TEXT NOT NULL DEFAULT 'prefer',
            read_only       INTEGER NOT NULL DEFAULT 1,
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL,
            deleted_at      TEXT,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
            FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL,
            FOREIGN KEY (credential_id) REFERENCES secrets(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS env_variables (
            id                  TEXT PRIMARY KEY,
            project_id          TEXT NOT NULL,
            environment_id      TEXT NOT NULL,
            key                 TEXT NOT NULL,
            encrypted_value     BLOB NOT NULL,
            nonce               BLOB NOT NULL,
            wrapped_dek         BLOB NOT NULL,
            wrapped_dek_nonce   BLOB NOT NULL,
            is_secret           INTEGER NOT NULL DEFAULT 1,
            description         TEXT NOT NULL DEFAULT '',
            updated_at          TEXT NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE,
            UNIQUE (environment_id, key)
        );

        CREATE INDEX IF NOT EXISTS idx_environments_project ON environments(project_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_project ON secrets(project_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_env ON secrets(environment_id);
        CREATE INDEX IF NOT EXISTS idx_secrets_expires ON secrets(expires_at);
        CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_members_org ON organization_members(organization_id);
        CREATE INDEX IF NOT EXISTS idx_invitations_org ON invitations(organization_id);
        CREATE INDEX IF NOT EXISTS idx_findings_status ON security_findings(status);
        CREATE INDEX IF NOT EXISTS idx_servers_project ON servers(project_id);
        CREATE INDEX IF NOT EXISTS idx_servers_group ON servers(group_id);
        CREATE INDEX IF NOT EXISTS idx_servers_status ON servers(last_status);
        CREATE INDEX IF NOT EXISTS idx_known_hosts_lookup ON known_hosts(host, port);
        CREATE INDEX IF NOT EXISTS idx_conn_history_server ON connection_history(server_id, started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_db_conn_project ON database_connections(project_id);
        CREATE INDEX IF NOT EXISTS idx_env_vars_env ON env_variables(environment_id);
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
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('vault_meta','projects','environments','secrets','secret_versions','audit_logs','app_settings','organizations','organization_members','invitations','security_findings','server_groups','servers','known_hosts','connection_history','database_connections','env_variables')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 17);
    }
}
