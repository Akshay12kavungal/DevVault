use rusqlite::Connection;
use uuid::Uuid;

pub fn record(
    conn: &Connection,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    project_id: Option<&str>,
    environment_id: Option<&str>,
    result: &str,
    detail: &str,
) {
    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, action, entity_type, entity_id, project_id, environment_id, result, detail, device_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'local-device', ?9)",
        (
            id,
            action,
            entity_type,
            entity_id,
            project_id,
            environment_id,
            result,
            detail,
            now,
        ),
    );
}
