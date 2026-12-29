use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::State;
use uuid::Uuid;

const VALID_GROUP_TYPES: &[&str] = &["project", "environment", "client", "server_type"];
const VALID_AUTH_METHODS: &[&str] = &[
    "ssh_key",
    "ssh_key_passphrase",
    "password",
    "ssh_agent",
    "openssh_import",
];
const VALID_ENV_KINDS: &[&str] = &["development", "testing", "staging", "production", "custom"];

#[derive(Debug, Serialize)]
pub struct ServerGroupRecord {
    pub id: String,
    pub name: String,
    pub group_type: String,
    pub description: String,
    pub server_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateServerGroupInput {
    pub name: String,
    pub group_type: String,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Serialize)]
pub struct ServerRecord {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: i64,
    pub username: String,
    pub auth_method: String,
    pub credential_id: Option<String>,
    pub credential_name: Option<String>,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub environment_id: Option<String>,
    pub group_id: Option<String>,
    pub group_name: Option<String>,
    pub environment_kind: String,
    pub description: String,
    pub tags: String,
    pub last_connected_at: Option<String>,
    pub last_status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateServerInput {
    pub name: String,
    pub host: String,
    #[serde(default = "default_ssh_port")]
    pub port: i64,
    pub username: String,
    pub auth_method: String,
    pub credential_id: Option<String>,
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub group_id: Option<String>,
    #[serde(default = "default_env_kind")]
    pub environment_kind: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateServerInput {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: i64,
    pub username: String,
    pub auth_method: String,
    pub credential_id: Option<String>,
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub group_id: Option<String>,
    pub environment_kind: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: String,
}

#[derive(Debug, Serialize)]
pub struct ConnectionTestResult {
    pub server_id: String,
    pub reachable: bool,
    pub latency_ms: Option<u128>,
    pub ssh_banner: Option<String>,
    pub message: String,
    pub checked_at: String,
}

#[derive(Debug, Serialize)]
pub struct OpenSshEntry {
    pub host_alias: String,
    pub hostname: String,
    pub port: i64,
    pub username: String,
    pub identity_file: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct KnownHostRecord {
    pub id: String,
    pub host: String,
    pub port: i64,
    pub key_type: String,
    pub fingerprint_sha256: String,
    pub trusted_at: String,
    pub last_seen_at: String,
}

#[derive(Debug, Serialize)]
pub struct CredentialOption {
    pub id: String,
    pub name: String,
    pub secret_type: String,
}

fn default_ssh_port() -> i64 {
    22
}

fn default_env_kind() -> String {
    "development".to_string()
}

fn normalize_opt(value: Option<String>) -> Option<String> {
    value.and_then(|v| {
        let trimmed = v.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    })
}

fn validate_server_fields(
    name: &str,
    host: &str,
    port: i64,
    username: &str,
    auth_method: &str,
    env_kind: &str,
) -> AppResult<()> {
    if name.trim().is_empty() {
        return Err(AppError::Validation("Server name is required.".into()));
    }
    if host.trim().is_empty() {
        return Err(AppError::Validation("Host or IP address is required.".into()));
    }
    if !(1..=65535).contains(&port) {
        return Err(AppError::Validation(
            "SSH port must be between 1 and 65535.".into(),
        ));
    }
    if username.trim().is_empty() {
        return Err(AppError::Validation("SSH username is required.".into()));
    }
    if !VALID_AUTH_METHODS.contains(&auth_method) {
        return Err(AppError::Validation(format!(
            "Unsupported authentication method: {}",
            auth_method
        )));
    }
    if !VALID_ENV_KINDS.contains(&env_kind) {
        return Err(AppError::Validation(format!(
            "Unsupported environment kind: {}",
            env_kind
        )));
    }
    Ok(())
}

#[tauri::command]
pub fn list_server_groups(state: State<'_, AppState>) -> AppResult<Vec<ServerGroupRecord>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT g.id, g.name, g.group_type, g.description,
                COUNT(s.id) AS server_count, g.created_at, g.updated_at
         FROM server_groups g
         LEFT JOIN servers s ON s.group_id = g.id AND s.deleted_at IS NULL
         GROUP BY g.id
         ORDER BY g.name ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(ServerGroupRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                group_type: r.get(2)?,
                description: r.get(3)?,
                server_count: r.get(4)?,
                created_at: r.get(5)?,
                updated_at: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn create_server_group(
    state: State<'_, AppState>,
    input: CreateServerGroupInput,
) -> AppResult<ServerGroupRecord> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::Validation("Group name is required.".into()));
    }
    if !VALID_GROUP_TYPES.contains(&input.group_type.as_str()) {
        return Err(AppError::Validation(format!(
            "Unsupported group type: {}",
            input.group_type
        )));
    }

    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    conn.execute(
        "INSERT INTO server_groups (id, name, group_type, description, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        (&id, name, &input.group_type, input.description.trim(), &now, &now),
    )?;
    audit::record(
        &conn,
        "server_group.create",
        "server_group",
        Some(&id),
        None,
        None,
        "success",
        &format!("Created server group '{}'", name),
    );

    Ok(ServerGroupRecord {
        id,
        name: name.to_string(),
        group_type: input.group_type,
        description: input.description.trim().to_string(),
        server_count: 0,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn delete_server_group(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute("DELETE FROM server_groups WHERE id = ?1", [&id])?;
    if affected == 0 {
        return Err(AppError::NotFound("Server group not found.".into()));
    }
    audit::record(
        &conn,
        "server_group.delete",
        "server_group",
        Some(&id),
        None,
        None,
        "success",
        "Deleted server group",
    );
    Ok(())
}

#[tauri::command]
pub fn list_server_credential_options(
    state: State<'_, AppState>,
) -> AppResult<Vec<CredentialOption>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, name, secret_type FROM secrets WHERE deleted_at IS NULL ORDER BY name ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CredentialOption {
                id: r.get(0)?,
                name: r.get(1)?,
                secret_type: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn list_servers(state: State<'_, AppState>) -> AppResult<Vec<ServerRecord>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT s.id, s.name, s.host, s.port, s.username, s.auth_method,
                s.credential_id, sec.name, s.project_id, p.name, s.environment_id,
                s.group_id, g.name, s.environment_kind, s.description, s.tags,
                s.last_connected_at, s.last_status, s.created_at, s.updated_at
         FROM servers s
         LEFT JOIN secrets sec ON sec.id = s.credential_id
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN server_groups g ON g.id = s.group_id
         WHERE s.deleted_at IS NULL
         ORDER BY s.name ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(ServerRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                host: r.get(2)?,
                port: r.get(3)?,
                username: r.get(4)?,
                auth_method: r.get(5)?,
                credential_id: r.get(6)?,
                credential_name: r.get(7)?,
                project_id: r.get(8)?,
                project_name: r.get(9)?,
                environment_id: r.get(10)?,
                group_id: r.get(11)?,
                group_name: r.get(12)?,
                environment_kind: r.get(13)?,
                description: r.get(14)?,
                tags: r.get(15)?,
                last_connected_at: r.get(16)?,
                last_status: r.get(17)?,
                created_at: r.get(18)?,
                updated_at: r.get(19)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn create_server(state: State<'_, AppState>, input: CreateServerInput) -> AppResult<String> {
    validate_server_fields(
        &input.name,
        &input.host,
        input.port,
        &input.username,
        &input.auth_method,
        &input.environment_kind,
    )?;

    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let cred_id = normalize_opt(input.credential_id);
    let proj_id = normalize_opt(input.project_id);
    let env_id = normalize_opt(input.environment_id);
    let group_id = normalize_opt(input.group_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    conn.execute(
        "INSERT INTO servers (
            id, name, host, port, username, auth_method, credential_id,
            project_id, environment_id, group_id, environment_kind,
            description, tags, last_status, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'disconnected', ?14, ?15)",
        rusqlite::params![
            id,
            input.name.trim(),
            input.host.trim(),
            input.port,
            input.username.trim(),
            input.auth_method,
            cred_id,
            proj_id,
            env_id,
            group_id,
            input.environment_kind,
            input.description.trim(),
            input.tags.trim(),
            now,
            now,
        ],
    )?;

    audit::record(
        &conn,
        "server.create",
        "server",
        Some(&id),
        proj_id.as_deref(),
        env_id.as_deref(),
        "success",
        &format!("Added server '{}' ({}:{})", input.name.trim(), input.host.trim(), input.port),
    );

    Ok(id)
}

#[tauri::command]
pub fn update_server(state: State<'_, AppState>, input: UpdateServerInput) -> AppResult<()> {
    validate_server_fields(
        &input.name,
        &input.host,
        input.port,
        &input.username,
        &input.auth_method,
        &input.environment_kind,
    )?;

    let now = chrono::Utc::now().to_rfc3339();
    let cred_id = normalize_opt(input.credential_id);
    let proj_id = normalize_opt(input.project_id);
    let env_id = normalize_opt(input.environment_id);
    let group_id = normalize_opt(input.group_id);

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute(
        "UPDATE servers
         SET name = ?1, host = ?2, port = ?3, username = ?4, auth_method = ?5,
             credential_id = ?6, project_id = ?7, environment_id = ?8, group_id = ?9,
             environment_kind = ?10, description = ?11, tags = ?12, updated_at = ?13
         WHERE id = ?14 AND deleted_at IS NULL",
        rusqlite::params![
            input.name.trim(),
            input.host.trim(),
            input.port,
            input.username.trim(),
            input.auth_method,
            cred_id,
            proj_id,
            env_id,
            group_id,
            input.environment_kind,
            input.description.trim(),
            input.tags.trim(),
            now,
            input.id,
        ],
    )?;

    if affected == 0 {
        return Err(AppError::NotFound("Server not found.".into()));
    }

    audit::record(
        &conn,
        "server.update",
        "server",
        Some(&input.id),
        proj_id.as_deref(),
        env_id.as_deref(),
        "success",
        &format!("Updated server '{}'", input.name.trim()),
    );

    Ok(())
}

#[tauri::command]
pub fn delete_server(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let now = chrono::Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute(
        "UPDATE servers SET deleted_at = ?1, updated_at = ?1, last_status = 'disconnected'
         WHERE id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;
    if affected == 0 {
        return Err(AppError::NotFound("Server not found.".into()));
    }

    audit::record(
        &conn,
        "server.delete",
        "server",
        Some(&id),
        None,
        None,
        "success",
        "Removed server configuration",
    );
    Ok(())
}

#[tauri::command]
pub fn test_server_connection(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ConnectionTestResult> {
    let (name, host, port) = {
        let conn = state.db.lock().map_err(|_| AppError::Lock)?;
        conn.query_row(
            "SELECT name, host, port FROM servers WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
        )
        .map_err(|_| AppError::NotFound("Server not found.".into()))?
    };

    let target = format!("{}:{}", host, port);
    let checked_at = chrono::Utc::now().to_rfc3339();
    let start = Instant::now();

    let (reachable, latency_ms, ssh_banner, message, status_label) =
        match target.to_socket_addrs() {
            Ok(mut addrs) => match addrs.next() {
                Some(addr) => match TcpStream::connect_timeout(&addr, Duration::from_secs(4)) {
                    Ok(mut stream) => {
                        let elapsed = start.elapsed().as_millis();
                        let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                        let mut buf = [0u8; 256];
                        let banner = match stream.read(&mut buf) {
                            Ok(n) if n > 0 => {
                                let text = String::from_utf8_lossy(&buf[..n]);
                                let line = text.lines().next().unwrap_or("").trim().to_string();
                                if line.is_empty() { None } else { Some(line) }
                            }
                            _ => None,
                        };
                        let msg = if let Some(ref b) = banner {
                            format!("Reachable in {} ms ({})", elapsed, b)
                        } else {
                            format!("TCP port {} reachable in {} ms", port, elapsed)
                        };
                        (true, Some(elapsed), banner, msg, "connected")
                    }
                    Err(err) => (
                        false,
                        None,
                        None,
                        format!("Could not connect to {}: {}", target, err),
                        "error",
                    ),
                },
                None => (
                    false,
                    None,
                    None,
                    format!("Hostname '{}' did not resolve to any address.", host),
                    "error",
                ),
            },
            Err(err) => (
                false,
                None,
                None,
                format!("DNS resolution failed for '{}': {}", host, err),
                "error",
            ),
        };

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    if reachable {
        conn.execute(
            "UPDATE servers SET last_status = 'connected', last_connected_at = ?1, updated_at = ?1 WHERE id = ?2",
            (&checked_at, &id),
        )?;
    } else {
        conn.execute(
            "UPDATE servers SET last_status = 'error', updated_at = ?1 WHERE id = ?2",
            (&checked_at, &id),
        )?;
    }

    let hist_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO connection_history (id, server_id, started_at, ended_at, status, exit_reason, client_os)
         VALUES (?1, ?2, ?3, ?3, ?4, ?5, ?6)",
        (
            &hist_id,
            &id,
            &checked_at,
            if reachable { "connected" } else { "failed" },
            &message,
            std::env::consts::OS,
        ),
    )?;

    audit::record(
        &conn,
        "server.test_connection",
        "server",
        Some(&id),
        None,
        None,
        if reachable { "success" } else { "error" },
        &format!("Test '{}' ({}) -> {}", name, target, status_label),
    );

    Ok(ConnectionTestResult {
        server_id: id,
        reachable,
        latency_ms,
        ssh_banner,
        message,
        checked_at,
    })
}

#[tauri::command]
pub fn disconnect_server(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let now = chrono::Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute(
        "UPDATE servers SET last_status = 'disconnected', updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
        (&now, &id),
    )?;
    if affected == 0 {
        return Err(AppError::NotFound("Server not found.".into()));
    }
    let hist_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO connection_history (id, server_id, started_at, ended_at, status, exit_reason, client_os)
         VALUES (?1, ?2, ?3, ?3, 'disconnected', 'User marked disconnected', ?4)",
        (&hist_id, &id, &now, std::env::consts::OS),
    )?;
    Ok(())
}

fn parse_openssh_config_content(content: &str) -> Vec<OpenSshEntry> {
    let mut entries = Vec::new();
    let mut current: Option<OpenSshEntry> = None;

    let flush = |curr: &mut Option<OpenSshEntry>, out: &mut Vec<OpenSshEntry>| {
        if let Some(entry) = curr.take() {
            if !entry.host_alias.is_empty()
                && !entry.host_alias.contains('*')
                && !entry.host_alias.contains('?')
            {
                let mut e = entry;
                if e.hostname.is_empty() {
                    e.hostname = e.host_alias.clone();
                }
                if e.username.is_empty() {
                    e.username = "root".to_string();
                }
                out.push(e);
            }
        }
    };

    for raw in content.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, |c: char| c.is_whitespace() || c == '=');
        let key = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        let val = parts.next().unwrap_or("").trim().trim_matches('"').to_string();

        if key == "host" {
            flush(&mut current, &mut entries);
            let alias = val.split_whitespace().next().unwrap_or("").to_string();
            current = Some(OpenSshEntry {
                host_alias: alias,
                hostname: String::new(),
                port: 22,
                username: String::new(),
                identity_file: None,
            });
        } else if let Some(ref mut entry) = current {
            match key.as_str() {
                "hostname" => entry.hostname = val,
                "port" => {
                    if let Ok(p) = val.parse::<i64>() {
                        if (1..=65535).contains(&p) {
                            entry.port = p;
                        }
                    }
                }
                "user" => entry.username = val,
                "identityfile" => entry.identity_file = Some(val),
                _ => {}
            }
        }
    }
    flush(&mut current, &mut entries);
    entries
}

#[tauri::command]
pub fn preview_openssh_config() -> AppResult<Vec<OpenSshEntry>> {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map_err(|_| AppError::Validation("Could not determine user home directory.".into()))?;
    let config_path = PathBuf::from(home).join(".ssh").join("config");
    if !config_path.exists() {
        return Ok(Vec::new());
    }
    let file = std::fs::File::open(&config_path)
        .map_err(|e| AppError::Validation(format!("Failed to read ~/.ssh/config: {}", e)))?;
    let mut content = String::new();
    for line in BufReader::new(file).lines() {
        if let Ok(l) = line {
            content.push_str(&l);
            content.push('\n');
        }
    }
    Ok(parse_openssh_config_content(&content))
}

#[tauri::command]
pub fn list_known_hosts(state: State<'_, AppState>) -> AppResult<Vec<KnownHostRecord>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, host, port, key_type, fingerprint_sha256, trusted_at, last_seen_at
         FROM known_hosts
         ORDER BY host ASC, port ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(KnownHostRecord {
                id: r.get(0)?,
                host: r.get(1)?,
                port: r.get(2)?,
                key_type: r.get(3)?,
                fingerprint_sha256: r.get(4)?,
                trusted_at: r.get(5)?,
                last_seen_at: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn remove_known_host(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let affected = conn.execute("DELETE FROM known_hosts WHERE id = ?1", [&id])?;
    if affected == 0 {
        return Err(AppError::NotFound("Known host entry not found.".into()));
    }
    audit::record(
        &conn,
        "known_host.remove",
        "known_host",
        Some(&id),
        None,
        None,
        "success",
        "Removed trusted SSH host key",
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_openssh_config_and_skips_wildcards() {
        let cfg = r#"
            Host *
                ServerAliveInterval 60

            Host hrms-prod
                HostName 10.0.1.25
                Port 2222
                User deploy
                IdentityFile ~/.ssh/id_ed25519

            Host avls-dev
                HostName 192.168.1.40
                User ubuntu
        "#;
        let parsed = parse_openssh_config_content(cfg);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].host_alias, "hrms-prod");
        assert_eq!(parsed[0].hostname, "10.0.1.25");
        assert_eq!(parsed[0].port, 2222);
        assert_eq!(parsed[0].username, "deploy");
        assert_eq!(parsed[1].host_alias, "avls-dev");
        assert_eq!(parsed[1].port, 22);
        assert_eq!(parsed[1].username, "ubuntu");
    }
}
