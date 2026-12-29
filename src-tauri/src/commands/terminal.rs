use crate::audit;
use crate::commands::servers::decrypt_server_credential;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct TerminalOutputEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TerminalExitEvent {
    pub session_id: String,
    pub code: Option<u32>,
    pub message: String,
}

pub struct ActiveSession {
    pub server_id: Option<String>,
    pub label: String,
    pub writer: Option<Box<dyn Write + Send>>,
    pub master: Box<dyn MasterPty + Send>,
    pub child: Box<dyn portable_pty::Child + Send + Sync>,
    pub askpass_path: Option<PathBuf>,
}

#[derive(Default)]
pub struct TerminalManager {
    pub sessions: Mutex<HashMap<String, ActiveSession>>,
}

#[derive(Debug, Deserialize)]
pub struct StartSessionInput {
    pub server_id: Option<String>,
    pub session_id: String,
    pub mode: String, // "ssh" | "local"
    pub cols: Option<u16>,
    pub rows: Option<u16>,
}

#[derive(Debug, Serialize)]
pub struct StartSessionResult {
    pub session_id: String,
    pub label: String,
    pub host_label: String,
    pub environment_kind: String,
}

/// Zero-overwrites and deletes a temporary credential file (askpass script or private key).
pub fn secure_delete_file(path: &std::path::Path) {
    if let Ok(meta) = std::fs::metadata(path) {
        let len = meta.len() as usize;
        if len > 0 && len <= 1024 * 1024 {
            let zeros = vec![0u8; len];
            let _ = std::fs::write(path, zeros);
        }
    }
    let _ = std::fs::remove_file(path);
}

/// Removes stale askpass/key temp files left behind after an abrupt exit or crash.
pub fn cleanup_stale_temp_files() {
    let dir = std::env::temp_dir().join("devvault-askpass");
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                secure_delete_file(&path);
            }
        }
    }
}

fn create_askpass_helper(session_id: &str) -> AppResult<PathBuf> {
    let dir = std::env::temp_dir().join("devvault-askpass");
    std::fs::create_dir_all(&dir)
        .map_err(|e| AppError::Validation(format!("Failed to prepare askpass dir: {}", e)))?;

    #[cfg(windows)]
    let (path, content) = (
        dir.join(format!("{}.cmd", session_id)),
        "@echo off\r\necho %DEVVAULT_SSH_PASS%\r\n",
    );
    #[cfg(not(windows))]
    let (path, content) = (
        dir.join(format!("{}.sh", session_id)),
        "#!/bin/sh\nprintf '%s\\n' \"$DEVVAULT_SSH_PASS\"\n",
    );

    std::fs::write(&path, content)
        .map_err(|e| AppError::Validation(format!("Failed to write askpass helper: {}", e)))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700));
    }
    Ok(path)
}

fn create_temp_key_file(session_id: &str, key_material: &str) -> AppResult<PathBuf> {
    let dir = std::env::temp_dir().join("devvault-askpass");
    std::fs::create_dir_all(&dir)
        .map_err(|e| AppError::Validation(format!("Failed to prepare temp key dir: {}", e)))?;
    let path = dir.join(format!("{}.key", session_id));
    let content = if key_material.ends_with('\n') {
        key_material.to_string()
    } else {
        format!("{}\n", key_material)
    };
    std::fs::write(&path, content)
        .map_err(|e| AppError::Validation(format!("Failed to write temp key file: {}", e)))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(path)
}

fn build_local_shell() -> CommandBuilder {
    #[cfg(windows)]
    {
        let mut cmd = CommandBuilder::new("powershell.exe");
        cmd.arg("-NoLogo");
        cmd
    }
    #[cfg(not(windows))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string());
        let mut cmd = CommandBuilder::new(shell);
        cmd.arg("-l");
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd
    }
}

#[tauri::command]
pub fn start_terminal_session(
    app: AppHandle,
    state: State<'_, AppState>,
    terminals: State<'_, Arc<TerminalManager>>,
    input: StartSessionInput,
) -> AppResult<StartSessionResult> {
    let session_id = input.session_id.trim().to_string();
    if session_id.is_empty() {
        return Err(AppError::Validation("Session ID is required.".into()));
    }

    let cols = input.cols.unwrap_or(100).max(20);
    let rows = input.rows.unwrap_or(30).max(8);

    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| AppError::Validation(format!("Failed to allocate PTY: {}", e)))?;

    let mut askpass_path: Option<PathBuf> = None;

    let (cmd, label, host_label, env_kind, server_id_opt) = if input.mode == "ssh" {
        let server_id = input
            .server_id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| AppError::Validation("Select a server to start an SSH session.".into()))?;

        let (name, host, port, username, env_kind, auth_method, credential_id) = {
            let conn = state.db.lock().map_err(|_| AppError::Lock)?;
            conn.query_row(
                "SELECT name, host, port, username, environment_kind, auth_method, credential_id
                 FROM servers WHERE id = ?1 AND deleted_at IS NULL",
                [&server_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, Option<String>>(6)?,
                    ))
                },
            )
            .map_err(|_| AppError::NotFound("Server not found.".into()))?
        };

        let mut ssh_cmd = CommandBuilder::new("ssh");
        ssh_cmd.arg("-o");
        ssh_cmd.arg("StrictHostKeyChecking=yes");
        ssh_cmd.arg("-o");
        ssh_cmd.arg("ConnectTimeout=10");
        ssh_cmd.arg("-p");
        ssh_cmd.arg(port.to_string());
        ssh_cmd.env("TERM", "xterm-256color");
        ssh_cmd.env("COLORTERM", "truecolor");

        if auth_method == "password" {
            let cred_id = credential_id.ok_or_else(|| {
                AppError::Validation(
                    "No password saved for this server. Edit the server in Server Manager and enter its SSH password.".into(),
                )
            })?;
            let password = decrypt_server_credential(&state, &cred_id)?;
            let helper = create_askpass_helper(&session_id)?;
            ssh_cmd.arg("-o");
            ssh_cmd.arg("PreferredAuthentications=password,keyboard-interactive");
            ssh_cmd.arg("-o");
            ssh_cmd.arg("PubkeyAuthentication=no");
            ssh_cmd.env("SSH_ASKPASS", helper.to_string_lossy().to_string());
            ssh_cmd.env("SSH_ASKPASS_REQUIRE", "force");
            ssh_cmd.env(
                "DISPLAY",
                std::env::var("DISPLAY").unwrap_or_else(|_| ":0".to_string()),
            );
            ssh_cmd.env("DEVVAULT_SSH_PASS", password.as_str());
            askpass_path = Some(helper);
        } else if (auth_method == "ssh_key" || auth_method == "ssh_key_passphrase")
            && credential_id.is_some()
        {
            let cred_id = credential_id.unwrap();
            let private_key = decrypt_server_credential(&state, &cred_id)?;
            let key_path = create_temp_key_file(&session_id, private_key.as_str())?;
            ssh_cmd.arg("-i");
            ssh_cmd.arg(key_path.to_string_lossy().to_string());
            ssh_cmd.arg("-o");
            ssh_cmd.arg("IdentitiesOnly=yes");
            askpass_path = Some(key_path);
        }

        ssh_cmd.arg("--");
        ssh_cmd.arg(format!("{}@{}", username, host));

        (
            ssh_cmd,
            name,
            format!("{}@{}:{}", username, host, port),
            env_kind,
            Some(server_id),
        )
    } else {
        (
            build_local_shell(),
            "Local Shell".to_string(),
            std::env::consts::OS.to_string(),
            "development".to_string(),
            None,
        )
    };

    let child = pair.slave.spawn_command(cmd).map_err(|e| {
        if let Some(ref p) = askpass_path {
            secure_delete_file(p);
        }
        AppError::Validation(format!(
            "Failed to launch session ({}): {}. Ensure OpenSSH (`ssh`) is installed and on PATH.",
            host_label, e
        ))
    })?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| AppError::Validation(format!("Failed to clone PTY reader: {}", e)))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| AppError::Validation(format!("Failed to take PTY writer: {}", e)))?;

    let app_for_reader = app.clone();
    let sid_for_reader = session_id.clone();
    let terminals_arc = terminals.inner().clone();
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let data = String::from_utf8_lossy(&buf[..n]).to_string();
                    let _ = app_for_reader.emit(
                        "terminal-output",
                        TerminalOutputEvent {
                            session_id: sid_for_reader.clone(),
                            data,
                        },
                    );
                }
                Err(_) => break,
            }
        }

        // Clean up when the PTY closes on its own (e.g., user ran `exit` or auth failed).
        let removed = terminals_arc
            .sessions
            .lock()
            .ok()
            .and_then(|mut map| map.remove(&sid_for_reader));
        let mut exit_code = None;
        if let Some(mut sess) = removed {
            exit_code = sess.child.wait().ok().map(|s| s.exit_code());
            if let Some(p) = sess.askpass_path {
                secure_delete_file(&p);
            }
        }
        let _ = app_for_reader.emit(
            "terminal-exit",
            TerminalExitEvent {
                session_id: sid_for_reader,
                code: exit_code,
                message: "Session closed.".to_string(),
            },
        );
    });

    let now = chrono::Utc::now().to_rfc3339();
    if let Some(ref sid) = server_id_opt {
        if let Ok(conn) = state.db.lock() {
            let _ = conn.execute(
                "UPDATE servers SET last_status = 'connected', last_connected_at = ?1, updated_at = ?1 WHERE id = ?2",
                (&now, sid),
            );
            let hist_id = Uuid::new_v4().to_string();
            let _ = conn.execute(
                "INSERT INTO connection_history (id, server_id, started_at, status, exit_reason, client_os)
                 VALUES (?1, ?2, ?3, 'connected', 'PTY terminal session started', ?4)",
                (&hist_id, sid, &now, std::env::consts::OS),
            );
            audit::record(
                &conn,
                "terminal.open",
                "server",
                Some(sid),
                None,
                None,
                "success",
                &format!("Opened PTY terminal session for '{}'", label),
            );
        }
    }

    let mut map = terminals.sessions.lock().map_err(|_| AppError::Lock)?;
    map.insert(
        session_id.clone(),
        ActiveSession {
            server_id: server_id_opt,
            label: label.clone(),
            writer: Some(writer),
            master: pair.master,
            child,
            askpass_path,
        },
    );

    Ok(StartSessionResult {
        session_id,
        label,
        host_label,
        environment_kind: env_kind,
    })
}

#[tauri::command]
pub fn send_terminal_input(
    terminals: State<'_, Arc<TerminalManager>>,
    session_id: String,
    data: String,
) -> AppResult<()> {
    let mut map = terminals.sessions.lock().map_err(|_| AppError::Lock)?;
    let session = map
        .get_mut(&session_id)
        .ok_or_else(|| AppError::NotFound("Terminal session is not active.".into()))?;
    let writer = session
        .writer
        .as_mut()
        .ok_or_else(|| AppError::Validation("Session writer is closed.".into()))?;

    writer
        .write_all(data.as_bytes())
        .and_then(|_| writer.flush())
        .map_err(|e| AppError::Validation(format!("Failed to write to PTY: {}", e)))?;
    Ok(())
}

#[tauri::command]
pub fn resize_terminal_session(
    terminals: State<'_, Arc<TerminalManager>>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    let map = terminals.sessions.lock().map_err(|_| AppError::Lock)?;
    if let Some(session) = map.get(&session_id) {
        let _ = session.master.resize(PtySize {
            rows: rows.max(4),
            cols: cols.max(10),
            pixel_width: 0,
            pixel_height: 0,
        });
    }
    Ok(())
}

#[tauri::command]
pub fn close_terminal_session(
    app: AppHandle,
    state: State<'_, AppState>,
    terminals: State<'_, Arc<TerminalManager>>,
    session_id: String,
) -> AppResult<()> {
    let removed = {
        let mut map = terminals.sessions.lock().map_err(|_| AppError::Lock)?;
        map.remove(&session_id)
    };

    if let Some(mut session) = removed {
        let _ = session.writer.take();
        let _ = session.child.kill();
        let code = session.child.wait().ok().map(|s| s.exit_code());
        if let Some(path) = session.askpass_path {
            secure_delete_file(&path);
        }

        if let Some(ref sid) = session.server_id {
            let now = chrono::Utc::now().to_rfc3339();
            if let Ok(conn) = state.db.lock() {
                let _ = conn.execute(
                    "UPDATE servers SET last_status = 'disconnected', updated_at = ?1 WHERE id = ?2",
                    (&now, sid),
                );
            }
        }

        let _ = app.emit(
            "terminal-exit",
            TerminalExitEvent {
                session_id,
                code,
                message: "Session closed.".to_string(),
            },
        );
    }

    Ok(())
}

#[tauri::command]
pub fn run_ssh_command_once(
    state: State<'_, AppState>,
    server_id: String,
    command: String,
) -> AppResult<String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Command cannot be empty.".into()));
    }

    let (host, port, username) = {
        let conn = state.db.lock().map_err(|_| AppError::Lock)?;
        conn.query_row(
            "SELECT host, port, username FROM servers WHERE id = ?1 AND deleted_at IS NULL",
            [&server_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?)),
        )
        .map_err(|_| AppError::NotFound("Server not found.".into()))?
    };

    let output = Command::new("ssh")
        .arg("-o")
        .arg("BatchMode=yes")
        .arg("-o")
        .arg("StrictHostKeyChecking=yes")
        .arg("-o")
        .arg("ConnectTimeout=8")
        .arg("-p")
        .arg(port.to_string())
        .arg("--")
        .arg(format!("{}@{}", username, host))
        .arg(trimmed)
        .output()
        .map_err(|e| AppError::Validation(format!("Failed to execute ssh: {}", e)))?;

    let mut combined = String::new();
    if !output.stdout.is_empty() {
        combined.push_str(&String::from_utf8_lossy(&output.stdout));
    }
    if !output.stderr.is_empty() {
        if !combined.is_empty() {
            combined.push('\n');
        }
        combined.push_str(&String::from_utf8_lossy(&output.stderr));
    }
    if combined.is_empty() {
        combined = format!("(exit code {:?})", output.status.code());
    }
    Ok(combined)
}
