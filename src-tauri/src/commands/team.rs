use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct OrganizationItem {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub member_count: i64,
    pub pending_invites: i64,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
pub struct MemberItem {
    pub id: String,
    pub organization_id: String,
    pub full_name: String,
    pub email: String,
    pub role: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct InvitationItem {
    pub id: String,
    pub organization_id: String,
    pub email: String,
    pub role: String,
    pub status: String,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateOrgInput {
    pub name: String,
    pub description: Option<String>,
    pub owner_name: Option<String>,
    pub owner_email: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct InviteMemberInput {
    pub organization_id: String,
    pub email: String,
    pub role: String,
}

fn validate_role(role: &str) -> AppResult<&str> {
    match role {
        "owner" | "admin" | "developer" | "viewer" => Ok(role),
        _ => Err(AppError::Validation(format!("Invalid role: {}", role))),
    }
}

fn slugify(name: &str) -> String {
    let mut s = String::new();
    let mut dash = false;
    for ch in name.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            s.push(ch);
            dash = false;
        } else if !dash && !s.is_empty() {
            s.push('-');
            dash = true;
        }
    }
    let trimmed = s.trim_matches('-').to_string();
    if trimmed.is_empty() {
        format!("org-{}", &Uuid::new_v4().simple().to_string()[..6])
    } else {
        trimmed
    }
}

#[tauri::command]
pub fn list_organizations(state: State<'_, AppState>) -> AppResult<Vec<OrganizationItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT o.id, o.name, o.slug, o.description,
                (SELECT COUNT(*) FROM organization_members m WHERE m.organization_id = o.id AND m.status = 'active'),
                (SELECT COUNT(*) FROM invitations i WHERE i.organization_id = o.id AND i.status = 'pending'),
                o.created_at
         FROM organizations o
         ORDER BY o.created_at ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(OrganizationItem {
            id: r.get(0)?,
            name: r.get(1)?,
            slug: r.get(2)?,
            description: r.get(3)?,
            member_count: r.get(4)?,
            pending_invites: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn create_organization(
    state: State<'_, AppState>,
    input: CreateOrgInput,
) -> AppResult<OrganizationItem> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Organization name is required.".to_string()));
    }
    let description = input.description.unwrap_or_default().trim().to_string();
    let owner_name = input
        .owner_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Local Owner".to_string());
    let owner_email = input
        .owner_email
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "owner@local.devvault".to_string())
        .to_lowercase();

    let org_id = Uuid::new_v4().to_string();
    let base_slug = slugify(&name);
    let now = chrono::Utc::now().to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let slug_exists: Option<String> = conn
        .query_row("SELECT id FROM organizations WHERE slug = ?1", [&base_slug], |r| r.get(0))
        .optional()?;
    let slug = if slug_exists.is_some() {
        format!("{}-{}", base_slug, &Uuid::new_v4().simple().to_string()[..6])
    } else {
        base_slug
    };

    conn.execute(
        "INSERT INTO organizations (id, name, slug, description, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        (&org_id, &name, &slug, &description, &now),
    )?;

    let member_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO organization_members (id, organization_id, full_name, email, role, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'owner', 'active', ?5, ?5)",
        (&member_id, &org_id, &owner_name, &owner_email, &now),
    )?;

    audit::record(
        &conn,
        "org.create",
        "organization",
        Some(&org_id),
        None,
        None,
        "success",
        &format!("Created organization '{}'", name),
    );

    Ok(OrganizationItem {
        id: org_id,
        name,
        slug,
        description,
        member_count: 1,
        pending_invites: 0,
        created_at: now,
    })
}

#[tauri::command]
pub fn list_team_members(
    state: State<'_, AppState>,
    organization_id: String,
) -> AppResult<Vec<MemberItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, organization_id, full_name, email, role, status, created_at, updated_at
         FROM organization_members
         WHERE organization_id = ?1
         ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'developer' THEN 2 ELSE 3 END, email ASC",
    )?;
    let rows = stmt.query_map([&organization_id], |r| {
        Ok(MemberItem {
            id: r.get(0)?,
            organization_id: r.get(1)?,
            full_name: r.get(2)?,
            email: r.get(3)?,
            role: r.get(4)?,
            status: r.get(5)?,
            created_at: r.get(6)?,
            updated_at: r.get(7)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn list_invitations(
    state: State<'_, AppState>,
    organization_id: String,
) -> AppResult<Vec<InvitationItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, organization_id, email, role, status, created_at, expires_at
         FROM invitations
         WHERE organization_id = ?1
         ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([&organization_id], |r| {
        Ok(InvitationItem {
            id: r.get(0)?,
            organization_id: r.get(1)?,
            email: r.get(2)?,
            role: r.get(3)?,
            status: r.get(4)?,
            created_at: r.get(5)?,
            expires_at: r.get(6)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn invite_member(
    state: State<'_, AppState>,
    input: InviteMemberInput,
) -> AppResult<InvitationItem> {
    let email = input.email.trim().to_lowercase();
    if email.is_empty() || !email.contains('@') {
        return Err(AppError::Validation("Please enter a valid email address.".to_string()));
    }
    let role = validate_role(&input.role)?.to_string();
    let invite_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now();
    let created_at = now.to_rfc3339();
    let expires_at = (now + chrono::Duration::days(7)).to_rfc3339();

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM organization_members WHERE organization_id = ?1 AND email = ?2",
            (&input.organization_id, &email),
            |r| r.get(0),
        )
        .optional()?;
    if existing.is_some() {
        return Err(AppError::Validation(format!(
            "'{}' is already a member of this organization.",
            email
        )));
    }

    conn.execute(
        "INSERT INTO invitations (id, organization_id, email, role, status, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6)",
        (&invite_id, &input.organization_id, &email, &role, &created_at, &expires_at),
    )?;

    audit::record(
        &conn,
        "team.invite",
        "invitation",
        Some(&invite_id),
        None,
        None,
        "success",
        &format!("Invited '{}' as {}", email, role),
    );

    Ok(InvitationItem {
        id: invite_id,
        organization_id: input.organization_id,
        email,
        role,
        status: "pending".to_string(),
        created_at,
        expires_at,
    })
}

#[tauri::command]
pub fn accept_invitation(state: State<'_, AppState>, invitation_id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, String, String, String)> = conn
        .query_row(
            "SELECT organization_id, email, role, status FROM invitations WHERE id = ?1",
            [&invitation_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    let Some((org_id, email, role, status)) = row else {
        return Err(AppError::NotFound("Invitation not found.".to_string()));
    };
    if status != "pending" {
        return Err(AppError::Validation("Invitation is no longer pending.".to_string()));
    }

    let now = chrono::Utc::now().to_rfc3339();
    let display_name = email.split('@').next().unwrap_or("Member").to_string();
    let member_id = Uuid::new_v4().to_string();

    conn.execute(
        "UPDATE invitations SET status = 'accepted' WHERE id = ?1",
        [&invitation_id],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO organization_members (id, organization_id, full_name, email, role, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?6)",
        (&member_id, &org_id, &display_name, &email, &role, &now),
    )?;

    audit::record(
        &conn,
        "team.invite_accept",
        "invitation",
        Some(&invitation_id),
        None,
        None,
        "success",
        &format!("Accepted invitation for '{}' ({})", email, role),
    );
    Ok(())
}

#[tauri::command]
pub fn revoke_invitation(state: State<'_, AppState>, invitation_id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let changed = conn.execute(
        "UPDATE invitations SET status = 'revoked' WHERE id = ?1 AND status = 'pending'",
        [&invitation_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("Pending invitation not found.".to_string()));
    }
    audit::record(
        &conn,
        "team.invite_revoke",
        "invitation",
        Some(&invitation_id),
        None,
        None,
        "success",
        "Revoked pending team invitation",
    );
    Ok(())
}

#[tauri::command]
pub fn update_member_role(
    state: State<'_, AppState>,
    member_id: String,
    role: String,
) -> AppResult<()> {
    let role = validate_role(&role)?;
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let email: Option<String> = conn
        .query_row(
            "SELECT email FROM organization_members WHERE id = ?1",
            [&member_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(email) = email else {
        return Err(AppError::NotFound("Member not found.".to_string()));
    };

    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE organization_members SET role = ?1, updated_at = ?2 WHERE id = ?3",
        (role, &now, &member_id),
    )?;

    audit::record(
        &conn,
        "team.role_update",
        "member",
        Some(&member_id),
        None,
        None,
        "success",
        &format!("Changed role for '{}' to {}", email, role),
    );
    Ok(())
}

#[tauri::command]
pub fn toggle_member_status(state: State<'_, AppState>, member_id: String) -> AppResult<String> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT email, status FROM organization_members WHERE id = ?1",
            [&member_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((email, status)) = row else {
        return Err(AppError::NotFound("Member not found.".to_string()));
    };

    let next_status = if status == "active" { "revoked" } else { "active" };
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE organization_members SET status = ?1, updated_at = ?2 WHERE id = ?3",
        (next_status, &now, &member_id),
    )?;

    audit::record(
        &conn,
        if next_status == "revoked" {
            "team.member_revoke"
        } else {
            "team.member_restore"
        },
        "member",
        Some(&member_id),
        None,
        None,
        "success",
        &format!(
            "{} member '{}'",
            if next_status == "revoked" { "Revoked" } else { "Restored" },
            email
        ),
    );
    Ok(next_status.to_string())
}

#[tauri::command]
pub fn delete_organization(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let name: Option<String> = conn
        .query_row("SELECT name FROM organizations WHERE id = ?1", [&id], |r| r.get(0))
        .optional()?;
    let Some(name) = name else {
        return Err(AppError::NotFound("Organization not found.".to_string()));
    };

    conn.execute("DELETE FROM organizations WHERE id = ?1", [&id])?;
    audit::record(
        &conn,
        "org.delete",
        "organization",
        Some(&id),
        None,
        None,
        "success",
        &format!("Deleted organization '{}'", name),
    );
    Ok(())
}
