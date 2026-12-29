use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};
use tauri::State;
use uuid::Uuid;

const VALID_ENGINES: &[&str] = &["postgresql", "mysql", "redis"];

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
    let cred_id = normalize_opt(input.credential_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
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
    let cred_id = normalize_opt(input.credential_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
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
    let (reachable, latency_ms, message) = match target.to_socket_addrs() {
        Ok(mut addrs) => match addrs.next() {
            Some(addr) => match TcpStream::connect_timeout(&addr, Duration::from_secs(4)) {
                Ok(_) => {
                    let elapsed = start.elapsed().as_millis();
                    (
                        true,
                        Some(elapsed),
                        format!("{} port {} reachable in {} ms", engine, port, elapsed),
                    )
                }
                Err(err) => (
                    false,
                    None,
                    format!("Could not connect to {}: {}", target, err),
                ),
            },
            None => (
                false,
                None,
                format!("Hostname '{}' did not resolve.", host),
            ),
        },
        Err(err) => (
            false,
            None,
            format!("DNS resolution failed for '{}': {}", host, err),
        ),
    };

    Ok(DbTestResult {
        id,
        reachable,
        latency_ms,
        message,
    })
}
