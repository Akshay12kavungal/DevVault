use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct ProjectItem {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub repo_url: String,
    pub is_archived: bool,
    pub environment_count: i64,
    pub secret_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct EnvironmentItem {
    pub id: String,
    pub project_id: String,
    pub project_name: String,
    pub name: String,
    pub kind: String,
    pub is_protected: bool,
    pub secret_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectInput {
    pub name: String,
    pub description: Option<String>,
    pub repo_url: Option<String>,
    pub create_default_envs: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProjectInput {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub repo_url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateEnvironmentInput {
    pub project_id: String,
    pub name: String,
    pub kind: String,
    pub is_protected: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateEnvironmentInput {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub is_protected: bool,
}

fn slugify(name: &str) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in name.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        format!("project-{}", &Uuid::new_v4().to_string()[..8])
    } else {
        trimmed
    }
}

fn validate_env_kind(kind: &str) -> AppResult<&str> {
    match kind {
        "development" | "testing" | "staging" | "production" | "custom" => Ok(kind),
        _ => Err(AppError::Validation(format!(
            "Invalid environment kind: {}",
            kind
        ))),
    }
}

#[tauri::command]
pub fn list_projects(
    state: State<'_, AppState>,
    include_archived: Option<bool>,
) -> AppResult<Vec<ProjectItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let show_archived = include_archived.unwrap_or(true);

    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.slug, p.description, p.repo_url, p.is_archived,
                (SELECT COUNT(*) FROM environments e WHERE e.project_id = p.id AND e.deleted_at IS NULL),
                (SELECT COUNT(*) FROM secrets s WHERE s.project_id = p.id AND s.deleted_at IS NULL),
                p.created_at, p.updated_at
         FROM projects p
         WHERE p.deleted_at IS NULL
           AND (?1 OR p.is_archived = 0)
         ORDER BY p.is_archived ASC, p.updated_at DESC",
    )?;

    let rows = stmt.query_map([show_archived], |r| {
        Ok(ProjectItem {
            id: r.get(0)?,
            name: r.get(1)?,
            slug: r.get(2)?,
            description: r.get(3)?,
            repo_url: r.get(4)?,
            is_archived: r.get::<_, i64>(5)? != 0,
            environment_count: r.get(6)?,
            secret_count: r.get(7)?,
            created_at: r.get(8)?,
            updated_at: r.get(9)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn create_project(
    state: State<'_, AppState>,
    input: CreateProjectInput,
) -> AppResult<ProjectItem> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Project name is required.".to_string()));
    }
    let description = input.description.unwrap_or_default().trim().to_string();
    let repo_url = input.repo_url.unwrap_or_default().trim().to_string();
    let project_id = Uuid::new_v4().to_string();
    let base_slug = slugify(&name);
    let now = chrono::Utc::now().to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let slug_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM projects WHERE slug = ?1",
            [&base_slug],
            |r| r.get(0),
        )
        .optional()?;
    let slug = if slug_exists.is_some() {
        format!("{}-{}", base_slug, &Uuid::new_v4().simple().to_string()[..6])
    } else {
        base_slug
    };

    conn.execute(
        "INSERT INTO projects (id, name, slug, description, repo_url, is_archived, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)",
        (&project_id, &name, &slug, &description, &repo_url, &now),
    )?;

    let mut env_count = 0_i64;
    if input.create_default_envs.unwrap_or(true) {
        for (env_name, kind, is_protected) in [
            ("Development", "development", 0_i64),
            ("Staging", "staging", 0_i64),
            ("Production", "production", 1_i64),
        ] {
            let env_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO environments (id, project_id, name, kind, is_protected, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
                (&env_id, &project_id, env_name, kind, is_protected, &now),
            )?;
            env_count += 1;
        }
    }

    audit::record(
        &conn,
        "project.create",
        "project",
        Some(&project_id),
        Some(&project_id),
        None,
        "success",
        &format!("Created project '{}'", name),
    );

    Ok(ProjectItem {
        id: project_id,
        name,
        slug,
        description,
        repo_url,
        is_archived: false,
        environment_count: env_count,
        secret_count: 0,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn update_project(state: State<'_, AppState>, input: UpdateProjectInput) -> AppResult<()> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Project name is required.".to_string()));
    }
    let description = input.description.unwrap_or_default().trim().to_string();
    let repo_url = input.repo_url.unwrap_or_default().trim().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let changed = conn.execute(
        "UPDATE projects SET name = ?1, description = ?2, repo_url = ?3, updated_at = ?4
         WHERE id = ?5 AND deleted_at IS NULL",
        (&name, &description, &repo_url, &now, &input.id),
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("Project not found.".to_string()));
    }

    audit::record(
        &conn,
        "project.update",
        "project",
        Some(&input.id),
        Some(&input.id),
        None,
        "success",
        &format!("Updated project '{}'", name),
    );
    Ok(())
}

#[tauri::command]
pub fn toggle_archive_project(state: State<'_, AppState>, id: String) -> AppResult<bool> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, i64)> = conn
        .query_row(
            "SELECT name, is_archived FROM projects WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((name, is_archived)) = row else {
        return Err(AppError::NotFound("Project not found.".to_string()));
    };

    let next_archived = is_archived == 0;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE projects SET is_archived = ?1, updated_at = ?2 WHERE id = ?3",
        (if next_archived { 1_i64 } else { 0_i64 }, &now, &id),
    )?;

    audit::record(
        &conn,
        if next_archived {
            "project.archive"
        } else {
            "project.unarchive"
        },
        "project",
        Some(&id),
        Some(&id),
        None,
        "success",
        &format!(
            "{} project '{}'",
            if next_archived { "Archived" } else { "Restored" },
            name
        ),
    );
    Ok(next_archived)
}

#[tauri::command]
pub fn delete_project(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT name, slug FROM projects WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((name, slug)) = row else {
        return Err(AppError::NotFound("Project not found.".to_string()));
    };

    let now = chrono::Utc::now().to_rfc3339();
    let archived_slug = format!("{}__deleted_{}", slug, &Uuid::new_v4().simple().to_string()[..8]);
    conn.execute(
        "UPDATE projects SET slug = ?1, deleted_at = ?2, updated_at = ?2 WHERE id = ?3",
        (&archived_slug, &now, &id),
    )?;
    conn.execute(
        "UPDATE environments SET deleted_at = ?1, updated_at = ?1 WHERE project_id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;
    conn.execute(
        "UPDATE secrets SET deleted_at = ?1, updated_at = ?1 WHERE project_id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;

    audit::record(
        &conn,
        "project.delete",
        "project",
        Some(&id),
        Some(&id),
        None,
        "success",
        &format!("Deleted project '{}'", name),
    );
    Ok(())
}

#[tauri::command]
pub fn list_environments(
    state: State<'_, AppState>,
    project_id: Option<String>,
) -> AppResult<Vec<EnvironmentItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT e.id, e.project_id, p.name, e.name, e.kind, e.is_protected,
                (SELECT COUNT(*) FROM secrets s WHERE s.environment_id = e.id AND s.deleted_at IS NULL),
                e.created_at, e.updated_at
         FROM environments e
         JOIN projects p ON p.id = e.project_id
         WHERE e.deleted_at IS NULL
           AND p.deleted_at IS NULL
           AND (?1 IS NULL OR e.project_id = ?1)
         ORDER BY p.name ASC, e.created_at ASC",
    )?;

    let rows = stmt.query_map([project_id], |r| {
        Ok(EnvironmentItem {
            id: r.get(0)?,
            project_id: r.get(1)?,
            project_name: r.get(2)?,
            name: r.get(3)?,
            kind: r.get(4)?,
            is_protected: r.get::<_, i64>(5)? != 0,
            secret_count: r.get(6)?,
            created_at: r.get(7)?,
            updated_at: r.get(8)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn create_environment(
    state: State<'_, AppState>,
    input: CreateEnvironmentInput,
) -> AppResult<EnvironmentItem> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Environment name is required.".to_string()));
    }
    let kind = validate_env_kind(&input.kind)?.to_string();
    let is_protected = input.is_protected.unwrap_or(kind == "production");
    let env_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let project_name: String = conn
        .query_row(
            "SELECT name FROM projects WHERE id = ?1 AND deleted_at IS NULL",
            [&input.project_id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound("Project not found.".to_string()))?;

    conn.execute(
        "INSERT INTO environments (id, project_id, name, kind, is_protected, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        (
            &env_id,
            &input.project_id,
            &name,
            &kind,
            if is_protected { 1_i64 } else { 0_i64 },
            &now,
        ),
    )?;

    audit::record(
        &conn,
        "environment.create",
        "environment",
        Some(&env_id),
        Some(&input.project_id),
        Some(&env_id),
        "success",
        &format!("Created environment '{}' in '{}'", name, project_name),
    );

    Ok(EnvironmentItem {
        id: env_id,
        project_id: input.project_id,
        project_name,
        name,
        kind,
        is_protected,
        secret_count: 0,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn update_environment(
    state: State<'_, AppState>,
    input: UpdateEnvironmentInput,
) -> AppResult<()> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Environment name is required.".to_string()));
    }
    let kind = validate_env_kind(&input.kind)?;
    let now = chrono::Utc::now().to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let changed = conn.execute(
        "UPDATE environments SET name = ?1, kind = ?2, is_protected = ?3, updated_at = ?4
         WHERE id = ?5 AND deleted_at IS NULL",
        (
            &name,
            kind,
            if input.is_protected { 1_i64 } else { 0_i64 },
            &now,
            &input.id,
        ),
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("Environment not found.".to_string()));
    }

    audit::record(
        &conn,
        "environment.update",
        "environment",
        Some(&input.id),
        None,
        Some(&input.id),
        "success",
        &format!("Updated environment '{}'", name),
    );
    Ok(())
}

#[tauri::command]
pub fn delete_environment(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT name, project_id FROM environments WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((name, project_id)) = row else {
        return Err(AppError::NotFound("Environment not found.".to_string()));
    };

    let now = chrono::Utc::now().to_rfc3339();
    let archived_name = format!("{}__deleted_{}", name, &Uuid::new_v4().simple().to_string()[..8]);
    conn.execute(
        "UPDATE environments SET name = ?1, deleted_at = ?2, updated_at = ?2 WHERE id = ?3",
        (&archived_name, &now, &id),
    )?;
    conn.execute(
        "UPDATE secrets SET deleted_at = ?1, updated_at = ?1 WHERE environment_id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;

    audit::record(
        &conn,
        "environment.delete",
        "environment",
        Some(&id),
        Some(&project_id),
        Some(&id),
        "success",
        &format!("Deleted environment '{}'", name),
    );
    Ok(())
}
