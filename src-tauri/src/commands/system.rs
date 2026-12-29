use crate::db::CURRENT_SCHEMA_VERSION;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::Serialize;
use std::collections::HashMap;
use tauri::State;

#[derive(Debug, Serialize)]
pub struct SystemInfo {
    pub app_name: String,
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub db_path: String,
    pub schema_version: i64,
    pub phase: String,
}

#[derive(Debug, Serialize)]
pub struct VaultStatus {
    pub is_initialized: bool,
    pub is_unlocked: bool,
    pub kdf_algorithm: String,
    pub encryption_algorithm: String,
    pub last_unlocked_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RecentActivityItem {
    pub id: String,
    pub action: String,
    pub entity_type: String,
    pub result: String,
    pub detail: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
pub struct RecentConnectionItem {
    pub id: String,
    pub server_id: String,
    pub server_name: String,
    pub host: String,
    pub status: String,
    pub started_at: String,
}

#[derive(Debug, Serialize)]
pub struct RecentProjectItem {
    pub id: String,
    pub name: String,
    pub repo_url: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct RecentCredentialItem {
    pub id: String,
    pub name: String,
    pub secret_type: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct DashboardSummary {
    pub project_count: i64,
    pub server_count: i64,
    pub connected_server_count: i64,
    pub disconnected_server_count: i64,
    pub database_count: i64,
    pub secret_count: i64,
    pub environment_count: i64,
    pub expiring_count: i64,
    pub recent_activity: Vec<RecentActivityItem>,
    pub recent_connections: Vec<RecentConnectionItem>,
    pub recent_projects: Vec<RecentProjectItem>,
    pub recent_credentials: Vec<RecentCredentialItem>,
}

#[tauri::command]
pub fn get_system_info(state: State<'_, AppState>) -> AppResult<SystemInfo> {
    Ok(SystemInfo {
        app_name: "DevVault".to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        db_path: state.db_path.to_string_lossy().to_string(),
        schema_version: CURRENT_SCHEMA_VERSION,
        phase: "Phase 1 – Desktop Foundation".to_string(),
    })
}

#[tauri::command]
pub fn get_vault_status(state: State<'_, AppState>) -> AppResult<VaultStatus> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let is_unlocked = state.is_unlocked();

    let row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT kdf_algorithm, last_unlocked_at FROM vault_meta WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();

    Ok(VaultStatus {
        is_initialized: row.is_some(),
        is_unlocked,
        kdf_algorithm: row
            .as_ref()
            .map(|r| r.0.clone())
            .unwrap_or_else(|| "argon2id".to_string()),
        encryption_algorithm: "aes-256-gcm".to_string(),
        last_unlocked_at: row.and_then(|r| r.1),
    })
}

#[tauri::command]
pub fn get_dashboard_summary(state: State<'_, AppState>) -> AppResult<DashboardSummary> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;

    let project_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL AND is_archived = 0",
        [],
        |r| r.get(0),
    )?;
    let server_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM servers WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let connected_server_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM servers WHERE deleted_at IS NULL AND last_status = 'connected'",
        [],
        |r| r.get(0),
    )?;
    let disconnected_server_count: i64 = (server_count - connected_server_count).max(0);
    let database_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM database_connections WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let secret_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM secrets WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let environment_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM environments WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let expiring_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM secrets WHERE deleted_at IS NULL AND expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now', '+30 days')",
        [],
        |r| r.get(0),
    )?;

    let mut stmt = conn.prepare(
        "SELECT id, action, entity_type, result, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 8",
    )?;
    let recent_activity = stmt
        .query_map([], |r| {
            Ok(RecentActivityItem {
                id: r.get(0)?,
                action: r.get(1)?,
                entity_type: r.get(2)?,
                result: r.get(3)?,
                detail: r.get(4)?,
                created_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut conn_stmt = conn.prepare(
        "SELECT h.id, h.server_id, s.name, s.host, h.status, h.started_at
         FROM connection_history h
         INNER JOIN servers s ON s.id = h.server_id
         ORDER BY h.started_at DESC
         LIMIT 5",
    )?;
    let recent_connections = conn_stmt
        .query_map([], |r| {
            Ok(RecentConnectionItem {
                id: r.get(0)?,
                server_id: r.get(1)?,
                server_name: r.get(2)?,
                host: r.get(3)?,
                status: r.get(4)?,
                started_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut proj_stmt = conn.prepare(
        "SELECT id, name, repo_url, updated_at
         FROM projects
         WHERE deleted_at IS NULL AND is_archived = 0
         ORDER BY updated_at DESC
         LIMIT 5",
    )?;
    let recent_projects = proj_stmt
        .query_map([], |r| {
            Ok(RecentProjectItem {
                id: r.get(0)?,
                name: r.get(1)?,
                repo_url: r.get(2)?,
                updated_at: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut cred_stmt = conn.prepare(
        "SELECT id, name, secret_type, updated_at
         FROM secrets
         WHERE deleted_at IS NULL
         ORDER BY updated_at DESC
         LIMIT 5",
    )?;
    let recent_credentials = cred_stmt
        .query_map([], |r| {
            Ok(RecentCredentialItem {
                id: r.get(0)?,
                name: r.get(1)?,
                secret_type: r.get(2)?,
                updated_at: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(DashboardSummary {
        project_count,
        server_count,
        connected_server_count,
        disconnected_server_count,
        database_count,
        secret_count,
        environment_count,
        expiring_count,
        recent_activity,
        recent_connections,
        recent_projects,
        recent_credentials,
    })
}

#[tauri::command]
pub fn get_app_settings(state: State<'_, AppState>) -> AppResult<HashMap<String, String>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare("SELECT key, value FROM app_settings")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;

    let mut settings = HashMap::new();
    for row in rows {
        let (k, v) = row?;
        settings.insert(k, v);
    }
    Ok(settings)
}

#[tauri::command]
pub fn set_app_setting(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> AppResult<()> {
    let allowed_keys = ["theme", "auto_lock_minutes", "clipboard_clear_seconds"];
    if !allowed_keys.contains(&key.as_str()) {
        return Err(AppError::Validation(format!(
            "Unsupported setting key: {}",
            key
        )));
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        (&key, &value, &now),
    )?;
    Ok(())
}
