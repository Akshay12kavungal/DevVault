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
pub struct DashboardSummary {
    pub project_count: i64,
    pub secret_count: i64,
    pub environment_count: i64,
    pub expiring_count: i64,
    pub recent_activity: Vec<RecentActivityItem>,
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
    let is_unlocked = *state.is_unlocked.lock().map_err(|_| AppError::Lock)?;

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
        "SELECT id, action, entity_type, result, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 10",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(RecentActivityItem {
            id: r.get(0)?,
            action: r.get(1)?,
            entity_type: r.get(2)?,
            result: r.get(3)?,
            detail: r.get(4)?,
            created_at: r.get(5)?,
        })
    })?;

    let mut recent_activity = Vec::new();
    for row in rows {
        recent_activity.push(row?);
    }

    Ok(DashboardSummary {
        project_count,
        secret_count,
        environment_count,
        expiring_count,
        recent_activity,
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
