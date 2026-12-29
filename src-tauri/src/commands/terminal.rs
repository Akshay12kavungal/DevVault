use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct TerminalOutputEvent {
    pub session_id: String,
    pub stream: String, // "stdout" | "stderr" | "system"
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TerminalExitEvent {
    pub session_id: String,
    pub code: Option<i32>,
    pub message: String,
}

pub struct ActiveSession {
    pub server_id: Option<String>,
    pub label: String,
    pub stdin: Option<ChildStdin>,
    pub child: Child,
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
}

#[derive(Debug, Serialize)]
pub struct StartSessionResult {
    pub session_id: String,
    pub label: String,
    pub host_label: String,
    pub environment_kind: String,
}

fn build_local_shell_command() -> Command {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoLogo", "-NoProfile"]);
        cmd
    }
    #[cfg(not(windows))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string());
        let mut cmd = Command::new(shell);
        cmd.arg("-i");
        cmd
    }
}

fn spawn_output_reader<R: std::io::Read + Send + 'static>(
    reader: R,
    app: AppHandle,
    session_id: String,
    stream: &'static str,
) {
    thread::spawn(move || {
        let mut buf_reader = BufReader::new(reader);
        let mut line = String::new();
        loop {
            line.clear();
            match buf_reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    let _ = app.emit(
                        "terminal-output",
                        TerminalOutputEvent {
                            session_id: session_id.clone(),
                            stream: stream.to_string(),
                            data: line.clone(),
                        },
                    );
                }
                Err(_) => break,
            }
        }
    });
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

    let (mut cmd, label, host_label, env_kind, server_id_opt) = if input.mode == "ssh" {
        let server_id = input
            .server_id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| AppError::Validation("Select a server to start an SSH session.".into()))?;

        let (name, host, port, username, env_kind) = {
            let conn = state.db.lock().map_err(|_| AppError::Lock)?;
            conn.query_row(
                "SELECT name, host, port, username, environment_kind
                 FROM servers WHERE id = ?1 AND deleted_at IS NULL",
                [&server_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                    ))
                },
            )
            .map_err(|_| AppError::NotFound("Server not found.".into()))?
        };

        // Never disable host key verification; rely on OpenSSH StrictHostKeyChecking=yes.
        let mut ssh_cmd = Command::new("ssh");
        ssh_cmd
            .arg("-tt")
            .arg("-o")
            .arg("StrictHostKeyChecking=yes")
            .arg("-o")
            .arg("ConnectTimeout=10")
            .arg("-p")
            .arg(port.to_string())
            .arg(format!("{}@{}", username, host));

        (
            ssh_cmd,
            name.clone(),
            format!("{}@{}:{}", username, host, port),
            env_kind,
            Some(server_id),
        )
    } else {
        (
            build_local_shell_command(),
            "Local Shell".to_string(),
            std::env::consts::OS.to_string(),
            "development".to_string(),
            None,
        )
    };

    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| {
        AppError::Validation(format!(
            "Failed to launch session process ({}): {}. Ensure OpenSSH (`ssh`) is installed and available on PATH.",
            host_label, e
        ))
    })?;

    let stdin = child.stdin.take();
    if let Some(stdout) = child.stdout.take() {
        spawn_output_reader(stdout, app.clone(), session_id.clone(), "stdout");
    }
    if let Some(stderr) = child.stderr.take() {
        spawn_output_reader(stderr, app.clone(), session_id.clone(), "stderr");
    }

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
                 VALUES (?1, ?2, ?3, 'connected', 'Terminal session started', ?4)",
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
                &format!("Opened SSH terminal session for '{}'", label),
            );
        }
    }

    let _ = app.emit(
        "terminal-output",
        TerminalOutputEvent {
            session_id: session_id.clone(),
            stream: "system".to_string(),
            data: format!("[DevVault] Started session: {} ({})\n", label, host_label),
        },
    );

    let mut map = terminals.sessions.lock().map_err(|_| AppError::Lock)?;
    map.insert(
        session_id.clone(),
        ActiveSession {
            server_id: server_id_opt,
            label: label.clone(),
            stdin,
            child,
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

    let stdin = session
        .stdin
        .as_mut()
        .ok_or_else(|| AppError::Validation("Session stdin is closed.".into()))?;

    stdin
        .write_all(data.as_bytes())
        .and_then(|_| stdin.flush())
        .map_err(|e| AppError::Validation(format!("Failed to write to session: {}", e)))?;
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
        let _ = session.stdin.take();
        let _ = session.child.kill();
        let code = session.child.wait().ok().and_then(|s| s.code());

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
