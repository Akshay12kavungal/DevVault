use crate::audit;
use crate::crypto::{decrypt_with_aad, encrypt_with_aad, random_key, secret_aad, unwrap_key, wrap_key};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct EnvironmentOption {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub kind: String,
    pub is_protected: bool,
}

#[derive(Debug, Serialize)]
pub struct ProjectOption {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub environments: Vec<EnvironmentOption>,
}

#[derive(Debug, Serialize)]
pub struct SecretMetadata {
    pub id: String,
    pub project_id: String,
    pub project_name: String,
    pub environment_id: String,
    pub environment_name: String,
    pub environment_kind: String,
    pub name: String,
    pub secret_type: String,
    pub description: String,
    pub version: i64,
    pub expires_at: Option<String>,
    pub owner_label: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct SecretVersionItem {
    pub id: String,
    pub version: i64,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
pub struct AuditLogItem {
    pub id: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub result: String,
    pub detail: String,
    pub device_id: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateSecretInput {
    pub project_id: String,
    pub environment_id: String,
    pub name: String,
    pub value: String,
    pub secret_type: String,
    pub description: Option<String>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSecretInput {
    pub id: String,
    pub name: String,
    pub value: Option<String>,
    pub secret_type: String,
    pub description: Option<String>,
    pub expires_at: Option<String>,
}

#[tauri::command]
pub fn list_projects_and_envs(state: State<'_, AppState>) -> AppResult<Vec<ProjectOption>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut proj_stmt = conn.prepare(
        "SELECT id, name, slug, description FROM projects WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY created_at ASC",
    )?;
    let projects = proj_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut env_stmt = conn.prepare(
        "SELECT id, project_id, name, kind, is_protected FROM environments WHERE deleted_at IS NULL ORDER BY created_at ASC",
    )?;
    let envs = env_stmt
        .query_map([], |r| {
            Ok(EnvironmentOption {
                id: r.get(0)?,
                project_id: r.get(1)?,
                name: r.get(2)?,
                kind: r.get(3)?,
                is_protected: r.get::<_, i64>(4)? != 0,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let result = projects
        .into_iter()
        .map(|(id, name, slug, description)| {
            let environments = envs
                .iter()
                .filter(|e| e.project_id == id)
                .map(|e| EnvironmentOption {
                    id: e.id.clone(),
                    project_id: e.project_id.clone(),
                    name: e.name.clone(),
                    kind: e.kind.clone(),
                    is_protected: e.is_protected,
                })
                .collect();
            ProjectOption {
                id,
                name,
                slug,
                description,
                environments,
            }
        })
        .collect();

    Ok(result)
}

#[tauri::command]
pub fn list_secrets(
    state: State<'_, AppState>,
    environment_id: Option<String>,
) -> AppResult<Vec<SecretMetadata>> {
    if !state.is_unlocked() {
        return Err(AppError::VaultLocked);
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let sql = "SELECT s.id, s.project_id, p.name, s.environment_id, e.name, e.kind,
                      s.name, s.secret_type, s.description, s.version, s.expires_at,
                      s.owner_label, s.created_at, s.updated_at
               FROM secrets s
               JOIN projects p ON p.id = s.project_id
               JOIN environments e ON e.id = s.environment_id
               WHERE s.deleted_at IS NULL
                 AND (?1 IS NULL OR s.environment_id = ?1)
               ORDER BY s.updated_at DESC";

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([environment_id], |r| {
        Ok(SecretMetadata {
            id: r.get(0)?,
            project_id: r.get(1)?,
            project_name: r.get(2)?,
            environment_id: r.get(3)?,
            environment_name: r.get(4)?,
            environment_kind: r.get(5)?,
            name: r.get(6)?,
            secret_type: r.get(7)?,
            description: r.get(8)?,
            version: r.get(9)?,
            expires_at: r.get(10)?,
            owner_label: r.get(11)?,
            created_at: r.get(12)?,
            updated_at: r.get(13)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn create_secret(
    state: State<'_, AppState>,
    input: CreateSecretInput,
) -> AppResult<SecretMetadata> {
    let vmk = state.require_vmk()?;
    let trimmed_name = input.name.trim().to_string();
    if trimmed_name.is_empty() {
        return Err(AppError::Validation("Secret name is required.".to_string()));
    }
    if input.value.is_empty() {
        return Err(AppError::Validation("Secret value is required.".to_string()));
    }

    let secret_id = Uuid::new_v4().to_string();
    let version = 1_i64;
    let dek = random_key();
    let aad = secret_aad(&secret_id, &input.environment_id, version);
    let wrapped_dek = wrap_key(&vmk, &dek, &aad)?;
    let encrypted_value = encrypt_with_aad(&dek, input.value.as_bytes(), &aad)?;
    let now = chrono::Utc::now().to_rfc3339();
    let desc = input.description.unwrap_or_default().trim().to_string();
    let expires_at = input.expires_at.filter(|s| !s.trim().is_empty());

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    conn.execute(
        "INSERT INTO secrets (
            id, project_id, environment_id, name, secret_type, description,
            encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce,
            version, expires_at, owner_label, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'local', ?13, ?13)",
        (
            &secret_id,
            &input.project_id,
            &input.environment_id,
            &trimmed_name,
            &input.secret_type,
            &desc,
            encrypted_value.ciphertext.as_slice(),
            encrypted_value.nonce.as_slice(),
            wrapped_dek.ciphertext.as_slice(),
            wrapped_dek.nonce.as_slice(),
            version,
            &expires_at,
            &now,
        ),
    )?;

    let version_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO secret_versions (
            id, secret_id, version, encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        (
            &version_id,
            &secret_id,
            version,
            encrypted_value.ciphertext.as_slice(),
            encrypted_value.nonce.as_slice(),
            wrapped_dek.ciphertext.as_slice(),
            wrapped_dek.nonce.as_slice(),
            &now,
        ),
    )?;

    audit::record(
        &conn,
        "secret.create",
        "secret",
        Some(&secret_id),
        Some(&input.project_id),
        Some(&input.environment_id),
        "success",
        &format!("Created secret '{}'", trimmed_name),
    );

    let meta = conn.query_row(
        "SELECT s.id, s.project_id, p.name, s.environment_id, e.name, e.kind,
                s.name, s.secret_type, s.description, s.version, s.expires_at,
                s.owner_label, s.created_at, s.updated_at
         FROM secrets s
         JOIN projects p ON p.id = s.project_id
         JOIN environments e ON e.id = s.environment_id
         WHERE s.id = ?1",
        [&secret_id],
        |r| {
            Ok(SecretMetadata {
                id: r.get(0)?,
                project_id: r.get(1)?,
                project_name: r.get(2)?,
                environment_id: r.get(3)?,
                environment_name: r.get(4)?,
                environment_kind: r.get(5)?,
                name: r.get(6)?,
                secret_type: r.get(7)?,
                description: r.get(8)?,
                version: r.get(9)?,
                expires_at: r.get(10)?,
                owner_label: r.get(11)?,
                created_at: r.get(12)?,
                updated_at: r.get(13)?,
            })
        },
    )?;

    Ok(meta)
}

#[tauri::command]
pub fn update_secret(state: State<'_, AppState>, input: UpdateSecretInput) -> AppResult<()> {
    let vmk = state.require_vmk()?;
    let trimmed_name = input.name.trim().to_string();
    if trimmed_name.is_empty() {
        return Err(AppError::Validation("Secret name is required.".to_string()));
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let existing: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT project_id, environment_id, version FROM secrets WHERE id = ?1 AND deleted_at IS NULL",
            [&input.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    let Some((project_id, environment_id, current_version)) = existing else {
        return Err(AppError::NotFound("Secret not found.".to_string()));
    };

    let now = chrono::Utc::now().to_rfc3339();
    let desc = input.description.unwrap_or_default().trim().to_string();
    let expires_at = input.expires_at.filter(|s| !s.trim().is_empty());

    if let Some(new_val) = input.value.filter(|v| !v.is_empty()) {
        let next_version = current_version + 1;
        let dek = random_key();
        let aad = secret_aad(&input.id, &environment_id, next_version);
        let wrapped_dek = wrap_key(&vmk, &dek, &aad)?;
        let enc = encrypt_with_aad(&dek, new_val.as_bytes(), &aad)?;

        conn.execute(
            "UPDATE secrets
             SET name = ?1, secret_type = ?2, description = ?3, expires_at = ?4,
                 encrypted_value = ?5, nonce = ?6, wrapped_dek = ?7, wrapped_dek_nonce = ?8,
                 version = ?9, updated_at = ?10
             WHERE id = ?11",
            (
                &trimmed_name,
                &input.secret_type,
                &desc,
                &expires_at,
                enc.ciphertext.as_slice(),
                enc.nonce.as_slice(),
                wrapped_dek.ciphertext.as_slice(),
                wrapped_dek.nonce.as_slice(),
                next_version,
                &now,
                &input.id,
            ),
        )?;

        let version_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO secret_versions (
                id, secret_id, version, encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            (
                &version_id,
                &input.id,
                next_version,
                enc.ciphertext.as_slice(),
                enc.nonce.as_slice(),
                wrapped_dek.ciphertext.as_slice(),
                wrapped_dek.nonce.as_slice(),
                &now,
            ),
        )?;

        audit::record(
            &conn,
            "secret.update",
            "secret",
            Some(&input.id),
            Some(&project_id),
            Some(&environment_id),
            "success",
            &format!("Rotated '{}' to v{}", trimmed_name, next_version),
        );
    } else {
        conn.execute(
            "UPDATE secrets
             SET name = ?1, secret_type = ?2, description = ?3, expires_at = ?4, updated_at = ?5
             WHERE id = ?6",
            (
                &trimmed_name,
                &input.secret_type,
                &desc,
                &expires_at,
                &now,
                &input.id,
            ),
        )?;

        audit::record(
            &conn,
            "secret.update",
            "secret",
            Some(&input.id),
            Some(&project_id),
            Some(&environment_id),
            "success",
            &format!("Updated metadata for '{}'", trimmed_name),
        );
    }

    Ok(())
}

fn decrypt_secret_internal(
    state: &State<'_, AppState>,
    secret_id: &str,
    audit_action: &str,
    audit_detail: &str,
) -> AppResult<String> {
    let vmk = state.require_vmk()?;
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;

    let row: Option<(String, String, String, i64, Vec<u8>, Vec<u8>, Vec<u8>, Vec<u8>)> = conn
        .query_row(
            "SELECT name, project_id, environment_id, version, encrypted_value, nonce, wrapped_dek, wrapped_dek_nonce
             FROM secrets WHERE id = ?1 AND deleted_at IS NULL",
            [secret_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                ))
            },
        )
        .optional()?;

    let Some((name, project_id, environment_id, version, ct, nonce, wrapped_dek, dek_nonce)) = row
    else {
        return Err(AppError::NotFound("Secret not found.".to_string()));
    };

    let aad = secret_aad(secret_id, &environment_id, version);
    let dek = unwrap_key(&vmk, &wrapped_dek, &dek_nonce, &aad)?;
    let plaintext = decrypt_with_aad(&dek, &ct, &nonce, &aad)?;
    let value = String::from_utf8(plaintext.to_vec())
        .map_err(|_| AppError::Crypto("Secret payload is not valid UTF-8".to_string()))?;

    audit::record(
        &conn,
        audit_action,
        "secret",
        Some(secret_id),
        Some(&project_id),
        Some(&environment_id),
        "success",
        &format!("{} '{}'", audit_detail, name),
    );

    Ok(value)
}

#[tauri::command]
pub fn reveal_secret(state: State<'_, AppState>, id: String) -> AppResult<String> {
    decrypt_secret_internal(&state, &id, "secret.reveal", "Revealed secret")
}

#[tauri::command]
pub fn copy_secret(
    _app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    clear_after_seconds: Option<u64>,
) -> AppResult<u64> {
    let value = decrypt_secret_internal(&state, &id, "secret.copy", "Copied secret")?;

    let mut clipboard =
        arboard::Clipboard::new().map_err(|e| AppError::Clipboard(e.to_string()))?;
    clipboard
        .set_text(value.clone())
        .map_err(|e| AppError::Clipboard(e.to_string()))?;

    let hash = Sha256::digest(value.as_bytes()).to_vec();
    *state
        .last_copied_hash
        .lock()
        .map_err(|_| AppError::Lock)? = Some(hash.clone());

    let seconds = clear_after_seconds.unwrap_or_else(|| {
        state
            .db
            .lock()
            .ok()
            .and_then(|conn| {
                conn.query_row(
                    "SELECT value FROM app_settings WHERE key = 'clipboard_clear_seconds'",
                    [],
                    |r| r.get::<_, String>(0),
                )
                .ok()
            })
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(30)
    });

    std::thread::spawn(move || {
        // Keep `clipboard` alive inside this thread so X11/Wayland retains the copied value
        // until the auto-clear timeout expires.
        let mut cb = clipboard;
        std::thread::sleep(std::time::Duration::from_secs(seconds));
        if let Ok(current) = cb.get_text() {
            let current_hash = Sha256::digest(current.as_bytes()).to_vec();
            if current_hash == hash {
                let _ = cb.set_text(String::new());
            }
        }
    });

    Ok(seconds)
}

#[tauri::command]
pub fn delete_secret(state: State<'_, AppState>, id: String) -> AppResult<()> {
    if !state.is_unlocked() {
        return Err(AppError::VaultLocked);
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT name, project_id, environment_id FROM secrets WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    let Some((name, project_id, environment_id)) = row else {
        return Err(AppError::NotFound("Secret not found.".to_string()));
    };

    let now = chrono::Utc::now().to_rfc3339();
    // Append a deleted suffix so the same secret name can be recreated later in this environment
    // despite the existing UNIQUE(environment_id, name) constraint on `secrets`.
    let archived_name = format!("{}__deleted_{}", name, Uuid::new_v4().simple());
    conn.execute(
        "UPDATE secrets SET name = ?1, deleted_at = ?2, updated_at = ?2 WHERE id = ?3",
        (&archived_name, &now, &id),
    )?;

    audit::record(
        &conn,
        "secret.delete",
        "secret",
        Some(&id),
        Some(&project_id),
        Some(&environment_id),
        "success",
        &format!("Deleted secret '{}'", name),
    );
    Ok(())
}

#[tauri::command]
pub fn get_secret_versions(
    state: State<'_, AppState>,
    secret_id: String,
) -> AppResult<Vec<SecretVersionItem>> {
    if !state.is_unlocked() {
        return Err(AppError::VaultLocked);
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, version, created_at FROM secret_versions WHERE secret_id = ?1 ORDER BY version DESC",
    )?;
    let rows = stmt.query_map([&secret_id], |r| {
        Ok(SecretVersionItem {
            id: r.get(0)?,
            version: r.get(1)?,
            created_at: r.get(2)?,
        })
    })?;

    let mut versions = Vec::new();
    for row in rows {
        versions.push(row?);
    }
    Ok(versions)
}

#[tauri::command]
pub fn list_audit_logs(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> AppResult<Vec<AuditLogItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let cap = limit.unwrap_or(100).clamp(1, 500);
    let mut stmt = conn.prepare(
        "SELECT id, action, entity_type, entity_id, project_id, environment_id, result, detail, device_id, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], |r| {
        Ok(AuditLogItem {
            id: r.get(0)?,
            action: r.get(1)?,
            entity_type: r.get(2)?,
            entity_id: r.get(3)?,
            project_id: r.get(4)?,
            environment_id: r.get(5)?,
            result: r.get(6)?,
            detail: r.get(7)?,
            device_id: r.get(8)?,
            created_at: r.get(9)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}
