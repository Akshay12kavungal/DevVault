use crate::audit;
use crate::crypto::{
    derive_kek, random_key, random_salt, unwrap_key, vmk_aad, wrap_key, KDF_ITERATIONS,
    KDF_MEMORY_KIB, KDF_PARALLELISM,
};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use rusqlite::OptionalExtension;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn create_vault(state: State<'_, AppState>, master_password: String) -> AppResult<()> {
    if master_password.len() < 8 {
        return Err(AppError::Validation(
            "Master password must be at least 8 characters long.".to_string(),
        ));
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let exists: Option<i64> = conn
        .query_row("SELECT id FROM vault_meta WHERE id = 1", [], |r| r.get(0))
        .optional()?;
    if exists.is_some() {
        return Err(AppError::VaultAlreadyInitialized);
    }

    let vault_id = Uuid::new_v4().to_string();
    let salt = random_salt();
    let kek = derive_kek(
        &master_password,
        &salt,
        KDF_MEMORY_KIB,
        KDF_ITERATIONS,
        KDF_PARALLELISM,
    )?;
    let vmk = random_key();
    let aad = vmk_aad(&vault_id);
    let wrapped = wrap_key(&kek, &vmk, &aad)?;
    let now = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO vault_meta (
            id, vault_id, schema_version, kdf_algorithm, kdf_salt,
            kdf_memory_kib, kdf_iterations, kdf_parallelism,
            wrapped_vmk, wrapped_vmk_nonce, created_at, updated_at, last_unlocked_at
         ) VALUES (1, ?1, 1, 'argon2id', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)",
        (
            &vault_id,
            salt.as_slice(),
            KDF_MEMORY_KIB as i64,
            KDF_ITERATIONS as i64,
            KDF_PARALLELISM as i64,
            wrapped.ciphertext.as_slice(),
            wrapped.nonce.as_slice(),
            &now,
        ),
    )?;

    // Seed a starter project with standard environments so users can store secrets immediately.
    let project_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO projects (id, name, slug, description, repo_url, is_archived, created_at, updated_at)
         VALUES (?1, 'My First Project', 'my-first-project', 'Default local project created with your vault', '', 0, ?2, ?2)",
        (&project_id, &now),
    )?;

    for (name, kind, is_protected) in [
        ("Development", "development", 0_i64),
        ("Staging", "staging", 0_i64),
        ("Production", "production", 1_i64),
    ] {
        let env_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO environments (id, project_id, name, kind, is_protected, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            (&env_id, &project_id, name, kind, is_protected, &now),
        )?;
    }

    audit::record(
        &conn,
        "vault.create",
        "vault",
        Some(&vault_id),
        None,
        None,
        "success",
        "Created local encrypted vault (Argon2id + AES-256-GCM)",
    );

    drop(conn);
    *state.vmk.lock().map_err(|_| AppError::Lock)? = Some(vmk);
    Ok(())
}

#[tauri::command]
pub fn unlock_vault(state: State<'_, AppState>, master_password: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let meta: Option<(String, Vec<u8>, i64, i64, i64, Vec<u8>, Vec<u8>)> = conn
        .query_row(
            "SELECT vault_id, kdf_salt, kdf_memory_kib, kdf_iterations, kdf_parallelism, wrapped_vmk, wrapped_vmk_nonce
             FROM vault_meta WHERE id = 1",
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()?;

    let Some((vault_id, salt, mem, iters, par, wrapped_vmk, nonce)) = meta else {
        return Err(AppError::VaultNotInitialized);
    };

    let kek = derive_kek(
        &master_password,
        &salt,
        mem as u32,
        iters as u32,
        par as u32,
    )?;
    let aad = vmk_aad(&vault_id);

    match unwrap_key(&kek, &wrapped_vmk, &nonce, &aad) {
        Ok(vmk) => {
            let now = chrono::Utc::now().to_rfc3339();
            conn.execute(
                "UPDATE vault_meta SET last_unlocked_at = ?1, updated_at = ?1 WHERE id = 1",
                [&now],
            )?;
            audit::record(
                &conn,
                "vault.unlock",
                "vault",
                Some(&vault_id),
                None,
                None,
                "success",
                "Vault unlocked",
            );
            drop(conn);
            *state.vmk.lock().map_err(|_| AppError::Lock)? = Some(vmk);
            Ok(())
        }
        Err(_) => {
            audit::record(
                &conn,
                "vault.unlock",
                "vault",
                Some(&vault_id),
                None,
                None,
                "denied",
                "Invalid master password attempt",
            );
            Err(AppError::AuthenticationFailed)
        }
    }
}

#[tauri::command]
pub fn lock_vault(state: State<'_, AppState>) -> AppResult<()> {
    {
        let mut guard = state.vmk.lock().map_err(|_| AppError::Lock)?;
        *guard = None; // Zeroizing drops and wipes key bytes
    }
    if let Ok(conn) = state.db.lock() {
        audit::record(
            &conn,
            "vault.lock",
            "vault",
            None,
            None,
            None,
            "success",
            "Vault locked and key material cleared",
        );
    }
    Ok(())
}

#[tauri::command]
pub fn change_master_password(
    state: State<'_, AppState>,
    current_password: String,
    new_password: String,
) -> AppResult<()> {
    if new_password.len() < 8 {
        return Err(AppError::Validation(
            "New master password must be at least 8 characters long.".to_string(),
        ));
    }

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let meta: Option<(String, Vec<u8>, i64, i64, i64, Vec<u8>, Vec<u8>)> = conn
        .query_row(
            "SELECT vault_id, kdf_salt, kdf_memory_kib, kdf_iterations, kdf_parallelism, wrapped_vmk, wrapped_vmk_nonce
             FROM vault_meta WHERE id = 1",
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()?;

    let Some((vault_id, salt, mem, iters, par, wrapped_vmk, nonce)) = meta else {
        return Err(AppError::VaultNotInitialized);
    };

    let current_kek = derive_kek(
        &current_password,
        &salt,
        mem as u32,
        iters as u32,
        par as u32,
    )?;
    let aad = vmk_aad(&vault_id);

    let vmk = match unwrap_key(&current_kek, &wrapped_vmk, &nonce, &aad) {
        Ok(k) => k,
        Err(_) => {
            audit::record(
                &conn,
                "vault.password_change",
                "vault",
                Some(&vault_id),
                None,
                None,
                "denied",
                "Incorrect current master password",
            );
            return Err(AppError::AuthenticationFailed);
        }
    };

    let new_salt = random_salt();
    let new_kek = derive_kek(
        &new_password,
        &new_salt,
        KDF_MEMORY_KIB,
        KDF_ITERATIONS,
        KDF_PARALLELISM,
    )?;
    let new_wrapped = wrap_key(&new_kek, &vmk, &aad)?;
    let now = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE vault_meta
         SET kdf_salt = ?1, kdf_memory_kib = ?2, kdf_iterations = ?3, kdf_parallelism = ?4,
             wrapped_vmk = ?5, wrapped_vmk_nonce = ?6, updated_at = ?7
         WHERE id = 1",
        (
            new_salt.as_slice(),
            KDF_MEMORY_KIB as i64,
            KDF_ITERATIONS as i64,
            KDF_PARALLELISM as i64,
            new_wrapped.ciphertext.as_slice(),
            new_wrapped.nonce.as_slice(),
            &now,
        ),
    )?;

    audit::record(
        &conn,
        "vault.password_change",
        "vault",
        Some(&vault_id),
        None,
        None,
        "success",
        "Master password changed and VMK re-wrapped",
    );

    Ok(())
}
