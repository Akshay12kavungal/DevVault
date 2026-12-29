use crate::audit;
use crate::commands::servers::decrypt_server_credential;
use crate::crypto::{encrypt_with_aad, random_key, secret_aad, wrap_key};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::net::{TcpStream, ToSocketAddrs};
use std::process::Command;
use std::time::{Duration, Instant};
use tauri::State;
use uuid::Uuid;

const VALID_ENGINES: &[&str] = &["postgresql", "mysql", "redis"];

const WRITE_KEYWORDS: &[&str] = &[
    "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "TRUNCATE", "CREATE", "GRANT", "REVOKE",
    "REPLACE", "FLUSHALL", "FLUSHDB", "DEL", "SET ",
];

#[derive(Debug, Serialize)]
pub struct DatabaseConnectionRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub environment_id: Option<String>,
    pub name: String,
    pub engine: String,
    pub host: String,
    pub port: i64,
    pub database_name: String,
    pub username: String,
    pub credential_id: Option<String>,
    pub credential_name: Option<String>,
    pub ssl_mode: String,
    pub read_only: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateDatabaseConnectionInput {
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub name: String,
    pub engine: String,
    pub host: String,
    pub port: i64,
    #[serde(default)]
    pub database_name: String,
    #[serde(default)]
    pub username: String,
    pub credential_id: Option<String>,
    pub inline_password: Option<String>,
    #[serde(default = "default_ssl_mode")]
    pub ssl_mode: String,
    #[serde(default = "default_read_only")]
    pub read_only: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpdateDatabaseConnectionInput {
    pub id: String,
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub name: String,
    pub engine: String,
    pub host: String,
    pub port: i64,
    #[serde(default)]
    pub database_name: String,
    #[serde(default)]
    pub username: String,
    pub credential_id: Option<String>,
    pub inline_password: Option<String>,
    #[serde(default = "default_ssl_mode")]
    pub ssl_mode: String,
    pub read_only: bool,
}

#[derive(Debug, Serialize)]
pub struct DbTestResult {
    pub id: String,
    pub reachable: bool,
    pub latency_ms: Option<u128>,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct DbQueryResult {
    pub output: String,
    pub is_error: bool,
    pub duration_ms: u128,
}

fn default_ssl_mode() -> String {
    "prefer".to_string()
}

fn default_read_only() -> bool {
    true
}

fn normalize_opt(value: Option<String>) -> Option<String> {
    value.and_then(|v| {
        let t = v.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    })
}

fn validate_db_fields(name: &str, engine: &str, host: &str, port: i64) -> AppResult<()> {
    if name.trim().is_empty() {
        return Err(AppError::Validation("Connection name is required.".into()));
    }
    if !VALID_ENGINES.contains(&engine) {
        return Err(AppError::Validation(format!(
            "Unsupported database engine: {}",
            engine
        )));
    }
    if host.trim().is_empty() {
        return Err(AppError::Validation("Host or IP address is required.".into()));
    }
    if !(1..=65535).contains(&port) {
        return Err(AppError::Validation("Port must be between 1 and 65535.".into()));
    }
    Ok(())
}

fn ensure_db_project_and_env(
    conn: &rusqlite::Connection,
    project_id: Option<&str>,
) -> AppResult<(String, String)> {
    let now = chrono::Utc::now().to_rfc3339();
    let pid = if let Some(p) = project_id {
        p.to_string()
    } else {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM projects WHERE slug = 'databases-vault' AND deleted_at IS NULL LIMIT 1",
                [],
                |r| r.get(0),
            )
            .ok();
        if let Some(id) = existing {
            id
        } else {
            let new_pid = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO projects (id, name, slug, description, repo_url, is_archived, created_at, updated_at)
                 VALUES (?1, 'Databases', 'databases-vault', 'Auto-created container for inline database credentials', '', 0, ?2, ?2)",
                (&new_pid, &now),
            )?;
            new_pid
        }
    };

    let existing_env: Option<String> = conn
        .query_row(
            "SELECT id FROM environments WHERE project_id = ?1 AND deleted_at IS NULL LIMIT 1",
            [&pid],
            |r| r.get(0),
        )
        .ok();
    let eid = if let Some(id) = existing_env {
        id
    } else {
        let new_eid = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO environments (id, project_id, name, kind, is_protected, created_at, updated_at)
             VALUES (?1, ?2, 'Development', 'development', 0, ?3, ?3)",
            (&new_eid, &pid, &now),
        )?;
        new_eid
    };
    Ok((pid, eid))
}

fn store_inline_db_password(
    state: &AppState,
    conn: &rusqlite::Connection,
    conn_name: &str,
    engine: &str,
    project_id: Option<&str>,
    password: &str,
) -> AppResult<String> {
    let vmk = state.require_vmk()?;
    let (pid, eid) = ensure_db_project_and_env(conn, project_id)?;
    let secret_id = Uuid::new_v4().to_string();
    let version = 1i64;
    let aad = secret_aad(&secret_id, &eid, version);
    let dek = random_key();
    let enc_value = encrypt_with_aad(&dek, password.as_bytes(), &aad)?;
    let wrapped_dek = wrap_key(&vmk, &dek, &aad)?;
    let now = chrono::Utc::now().to_rfc3339();

    let secret_name = format!(
        "DB_{}_{}_{}",
        engine.to_ascii_uppercase(),
        conn_name
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' })
            .collect::<String>(),
        &secret_id[..6].to_ascii_uppercase()
    );

    conn.execute(
        "INSERT INTO secrets (
            id, project_id, environment_id, name, secret_type, description,
            encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce,
            version, owner_label, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, 'db_password', ?5, ?6, ?7, ?8, ?9, ?10, 'local', ?11, ?11)",
        rusqlite::params![
            secret_id,
            pid,
            eid,
            secret_name,
            format!("Database password for '{}'", conn_name),
            enc_value.ciphertext,
            enc_value.nonce.as_slice(),
            wrapped_dek.ciphertext,
            wrapped_dek.nonce.as_slice(),
            version,
            now,
        ],
    )?;

    let ver_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO secret_versions (
            id, secret_id, version, encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        rusqlite::params![
            ver_id,
            secret_id,
            version,
            enc_value.ciphertext,
            enc_value.nonce.as_slice(),
            wrapped_dek.ciphertext,
            wrapped_dek.nonce.as_slice(),
            now,
        ],
    )?;
    Ok(secret_id)
}

fn is_likely_write_query(query: &str) -> bool {
    let upper = query.trim().to_ascii_uppercase();
    WRITE_KEYWORDS.iter().any(|kw| {
        if kw.ends_with(' ') {
            upper.starts_with(kw) || upper.contains(&format!("; {}", kw))
        } else {
            upper.starts_with(&format!("{} ", kw))
                || upper.starts_with(&format!("{}\n", kw))
                || upper == *kw
        }
    })
}

fn exec_query_internal(
    state: &AppState,
    id: &str,
    query: &str,
) -> AppResult<DbQueryResult> {
    let (engine, host, port, db_name, username, cred_id, ssl_mode, read_only) = {
        let conn = state.db.lock().map_err(|_| AppError::Lock)?;
        conn.query_row(
            "SELECT engine, host, port, database_name, username, credential_id, ssl_mode, read_only
             FROM database_connections WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)? != 0,
                ))
            },
        )
        .map_err(|_| AppError::NotFound("Database connection not found.".into()))?
    };

    if read_only && is_likely_write_query(query) {
        return Err(AppError::Validation(
            "Blocked: this connection is set to Read-Only mode. Edit the connection to allow write queries.".into(),
        ));
    }

    let password = match cred_id {
        Some(ref cid) => Some(decrypt_server_credential(state, cid)?),
        None => None,
    };

    let start = Instant::now();
    let mut cmd = match engine.as_str() {
        "postgresql" => {
            let mut c = Command::new("psql");
            c.arg("-h").arg(&host).arg("-p").arg(port.to_string());
            if !username.is_empty() {
                c.arg("-U").arg(&username);
            }
            if !db_name.is_empty() {
                c.arg("-d").arg(&db_name);
            }
            c.arg("-P").arg("pager=off").arg("-c").arg(query);
            c.env("PGCONNECT_TIMEOUT", "6");
            c.env("PGSSLMODE", &ssl_mode);
            if read_only {
                c.env("PGOPTIONS", "-c default_transaction_read_only=on");
            }
            if let Some(ref pw) = password {
                c.env("PGPASSWORD", pw.as_str());
            }
            c
        }
        "mysql" => {
            let mut c = Command::new("mysql");
            c.arg("-h").arg(&host).arg("-P").arg(port.to_string());
            if !username.is_empty() {
                c.arg("-u").arg(&username);
            }
            if !db_name.is_empty() {
                c.arg(&db_name);
            }
            c.arg("--connect-timeout=6").arg("-t").arg("-e").arg(query);
            if let Some(ref pw) = password {
                c.env("MYSQL_PWD", pw.as_str());
            }
            c
        }
        "redis" => {
            let mut c = Command::new("redis-cli");
            c.arg("-h").arg(&host).arg("-p").arg(port.to_string());
            if let Some(ref pw) = password {
                c.env("REDISCLI_AUTH", pw.as_str());
            }
            for part in query.split_whitespace() {
                c.arg(part);
            }
            c
        }
        other => return Err(AppError::Validation(format!("Unsupported engine: {}", other))),
    };

    let output = cmd.output().map_err(|e| {
        let tool = match engine.as_str() {
            "postgresql" => "psql (postgresql-client)",
            "mysql" => "mysql (mysql-client)",
            _ => "redis-cli (redis-tools)",
        };
        AppError::Validation(format!(
            "Failed to run {} ({}). Install it on your system to run queries and browse data.",
            tool, e
        ))
    })?;

    let elapsed = start.elapsed().as_millis();
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let is_error = !output.status.success();
    let combined = if is_error && !stderr.trim().is_empty() {
        stderr
    } else if !stdout.is_empty() {
        stdout
    } else if !stderr.is_empty() {
        stderr
    } else {
        "(0 rows / empty response)".to_string()
    };

    Ok(DbQueryResult {
        output: combined,
        is_error,
        duration_ms: elapsed,
    })
}

#[tauri::command]
pub fn list_database_connections(
    state: State<'_, AppState>,
) -> AppResult<Vec<DatabaseConnectionRecord>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT d.id, d.project_id, p.name, d.environment_id, d.name, d.engine,
                d.host, d.port, d.database_name, d.username, d.credential_id,
                sec.name, d.ssl_mode, d.read_only, d.created_at, d.updated_at
         FROM database_connections d
         LEFT JOIN projects p ON p.id = d.project_id
         LEFT JOIN secrets sec ON sec.id = d.credential_id
         WHERE d.deleted_at IS NULL
         ORDER BY d.name ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(DatabaseConnectionRecord {
                id: r.get(0)?,
                project_id: r.get(1)?,
                project_name: r.get(2)?,
                environment_id: r.get(3)?,
                name: r.get(4)?,
                engine: r.get(5)?,
                host: r.get(6)?,
                port: r.get(7)?,
                database_name: r.get(8)?,
                username: r.get(9)?,
                credential_id: r.get(10)?,
                credential_name: r.get(11)?,
                ssl_mode: r.get(12)?,
                read_only: r.get::<_, i64>(13)? != 0,
                created_at: r.get(14)?,
                updated_at: r.get(15)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn create_database_connection(
    state: State<'_, AppState>,
    input: CreateDatabaseConnectionInput,
) -> AppResult<String> {
    validate_db_fields(&input.name, &input.engine, &input.host, input.port)?;

    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let proj_id = normalize_opt(input.project_id);
    let env_id = normalize_opt(input.environment_id);
    let mut cred_id = normalize_opt(input.credential_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    if let Some(pw) = normalize_opt(input.inline_password) {
        let new_cid = store_inline_db_password(
            &state,
            &conn,
            input.name.trim(),
            &input.engine,
            proj_id.as_deref(),
            &pw,
        )?;
        cred_id = Some(new_cid);
    }

    conn.execute(
        "INSERT INTO database_connections (
            id, project_id, environment_id, name, engine, host, port,
            database_name, username, credential_id, ssl_mode, read_only, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        rusqlite::params![
            id,
            proj_id,
            env_id,
            input.name.trim(),
            input.engine,
            input.host.trim(),
            input.port,
            input.database_name.trim(),
            input.username.trim(),
            cred_id,
            input.ssl_mode.trim(),
            if input.read_only { 1 } else { 0 },
            now,
            now,
        ],
    )?;

    audit::record(
        &conn,
        "database.create",
        "database_connection",
        Some(&id),
        proj_id.as_deref(),
        env_id.as_deref(),
        "success",
        &format!("Added {} connection '{}'", input.engine, input.name.trim()),
    );
    Ok(id)
}

#[tauri::command]
pub fn update_database_connection(
    state: State<'_, AppState>,
    input: UpdateDatabaseConnectionInput,
) -> AppResult<()> {
    validate_db_fields(&input.name, &input.engine, &input.host, input.port)?;

    let now = chrono::Utc::now().to_rfc3339();
    let proj_id = normalize_opt(input.project_id);
    let env_id = normalize_opt(input.environment_id);
    let mut cred_id = normalize_opt(input.credential_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    if let Some(pw) = normalize_opt(input.inline_password) {
        let new_cid = store_inline_db_password(
            &state,
            &conn,
            input.name.trim(),
            &input.engine,
            proj_id.as_deref(),
            &pw,
        )?;
        cred_id = Some(new_cid);
    }

    let affected = conn.execute(
        "UPDATE database_connections
         SET project_id = ?1, environment_id = ?2, name = ?3, engine = ?4,
             host = ?5, port = ?6, database_name = ?7, username = ?8,
             credential_id = ?9, ssl_mode = ?10, read_only = ?11, updated_at = ?12
         WHERE id = ?13 AND deleted_at IS NULL",
        rusqlite::params![
            proj_id,
            env_id,
            input.name.trim(),
            input.engine,
            input.host.trim(),
            input.port,
            input.database_name.trim(),
            input.username.trim(),
            cred_id,
            input.ssl_mode.trim(),
            if input.read_only { 1 } else { 0 },
            now,
            input.id,
        ],
    )?;
    if affected == 0 {
        return Err(AppError::NotFound("Database connection not found.".into()));
    }
    audit::record(
        &conn,
        "database.update",
        "database_connection",
        Some(&input.id),
        proj_id.as_deref(),
        env_id.as_deref(),
        "success",
        &format!("Updated database connection '{}'", input.name.trim()),
    );
    Ok(())
}

#[tauri::command]
pub fn delete_database_connection(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let now = chrono::Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute(
        "UPDATE database_connections SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;
    if affected == 0 {
        return Err(AppError::NotFound("Database connection not found.".into()));
    }
    audit::record(
        &conn,
        "database.delete",
        "database_connection",
        Some(&id),
        None,
        None,
        "success",
        "Removed database connection",
    );
    Ok(())
}

#[tauri::command]
pub fn test_database_connection(state: State<'_, AppState>, id: String) -> AppResult<DbTestResult> {
    let (engine, host, port) = {
        let conn = state.db.lock().map_err(|_| AppError::Lock)?;
        conn.query_row(
            "SELECT engine, host, port FROM database_connections WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
        )
        .map_err(|_| AppError::NotFound("Database connection not found.".into()))?
    };

    let target = format!("{}:{}", host, port);
    let start = Instant::now();
    let tcp_ok = match target.to_socket_addrs() {
        Ok(mut addrs) => match addrs.next() {
            Some(addr) => TcpStream::connect_timeout(&addr, Duration::from_secs(4))
                .map(|_| true)
                .map_err(|e| format!("Could not connect to {}: {}", target, e)),
            None => Err(format!("Hostname '{}' did not resolve.", host)),
        },
        Err(e) => Err(format!("DNS resolution failed for '{}': {}", host, e)),
    };

    if let Err(msg) = tcp_ok {
        return Ok(DbTestResult {
            id,
            reachable: false,
            latency_ms: None,
            message: msg,
        });
    }

    let ping_query = if engine == "redis" { "PING" } else { "SELECT 1;" };
    match exec_query_internal(&state, &id, ping_query) {
        Ok(res) if !res.is_error => Ok(DbTestResult {
            id,
            reachable: true,
            latency_ms: Some(res.duration_ms),
            message: format!("Authenticated to {} in {} ms", engine, res.duration_ms),
        }),
        Ok(res) => Ok(DbTestResult {
            id,
            reachable: false,
            latency_ms: Some(res.duration_ms),
            message: format!("Port open, but auth/query failed: {}", res.output.trim()),
        }),
        Err(e) => {
            let elapsed = start.elapsed().as_millis();
            Ok(DbTestResult {
                id,
                reachable: true,
                latency_ms: Some(elapsed),
                message: format!("TCP port {} reachable ({} ms). {}", port, elapsed, e),
            })
        }
    }
}

#[tauri::command]
pub fn list_database_tables(state: State<'_, AppState>, id: String) -> AppResult<Vec<String>> {
    let engine: String = {
        let conn = state.db.lock().map_err(|_| AppError::Lock)?;
        conn.query_row(
            "SELECT engine FROM database_connections WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| r.get(0),
        )
        .map_err(|_| AppError::NotFound("Database connection not found.".into()))?
    };

    let query = match engine.as_str() {
        "postgresql" => "SELECT schemaname || '.' || tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1;",
        "mysql" => "SHOW TABLES;",
        "redis" => "SCAN 0 COUNT 100",
        _ => return Ok(Vec::new()),
    };

    let res = exec_query_internal(&state, &id, query)?;
    if res.is_error {
        return Err(AppError::Validation(res.output));
    }
    let items = res
        .output
        .lines()
        .map(|l| l.trim().trim_matches('|').trim().to_string())
        .filter(|l| {
            !l.is_empty()
                && !l.starts_with("+-")
                && !l.starts_with("--")
                && !l.starts_with('(')
                && !l.starts_with("?column?")
                && !l.starts_with("Tables_in_")
        })
        .collect();
    Ok(items)
}

#[tauri::command]
pub fn run_database_query(
    state: State<'_, AppState>,
    id: String,
    query: String,
) -> AppResult<DbQueryResult> {
    if query.trim().is_empty() {
        return Err(AppError::Validation("Query cannot be empty.".into()));
    }
    exec_query_internal(&state, &id, query.trim())
}
