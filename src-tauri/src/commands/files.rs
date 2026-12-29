use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::State;

#[derive(Debug, Serialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<String>,
    pub permissions: String,
}

#[derive(Debug, Serialize)]
pub struct DirListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<FileEntry>,
}

fn default_home_dir() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

#[tauri::command]
pub fn list_local_dir(path: Option<String>) -> AppResult<DirListing> {
    let target = match path.as_deref().map(str::trim) {
        Some(p) if !p.is_empty() => PathBuf::from(p),
        _ => default_home_dir(),
    };

    let canonical = fs::canonicalize(&target).unwrap_or(target.clone());
    let read_dir = fs::read_dir(&canonical)
        .map_err(|e| AppError::Validation(format!("Cannot read '{}': {}", canonical.display(), e)))?;

    let mut entries = Vec::new();
    for entry in read_dir.flatten() {
        let p = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();
        let size = if is_dir { 0 } else { meta.len() };
        let modified = meta
            .modified()
            .ok()
            .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339());

        #[cfg(unix)]
        let permissions = {
            use std::os::unix::fs::PermissionsExt;
            format!("{:o}", meta.permissions().mode() & 0o777)
        };
        #[cfg(not(unix))]
        let permissions = if meta.permissions().readonly() {
            "ro".to_string()
        } else {
            "rw".to_string()
        };

        entries.push(FileEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            path: p.to_string_lossy().to_string(),
            is_dir,
            size,
            modified,
            permissions,
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(DirListing {
        current_path: canonical.to_string_lossy().to_string(),
        parent_path: canonical.parent().map(|p| p.to_string_lossy().to_string()),
        entries,
    })
}

#[tauri::command]
pub fn create_local_dir(path: String) -> AppResult<()> {
    fs::create_dir_all(path.trim())
        .map_err(|e| AppError::Validation(format!("Failed to create folder: {}", e)))
}

#[tauri::command]
pub fn rename_local_entry(old_path: String, new_path: String) -> AppResult<()> {
    fs::rename(old_path.trim(), new_path.trim())
        .map_err(|e| AppError::Validation(format!("Failed to rename: {}", e)))
}

#[tauri::command]
pub fn delete_local_entry(path: String) -> AppResult<()> {
    let p = PathBuf::from(path.trim());
    if p.is_dir() {
        fs::remove_dir_all(&p)
    } else {
        fs::remove_file(&p)
    }
    .map_err(|e| AppError::Validation(format!("Failed to delete: {}", e)))
}

#[tauri::command]
pub fn read_local_text_file(path: String) -> AppResult<String> {
    let meta = fs::metadata(path.trim())
        .map_err(|e| AppError::Validation(format!("Cannot stat file: {}", e)))?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err(AppError::Validation("File exceeds 2 MiB editor limit.".into()));
    }
    fs::read_to_string(path.trim())
        .map_err(|e| AppError::Validation(format!("Cannot read file as UTF-8 text: {}", e)))
}

#[tauri::command]
pub fn write_local_text_file(path: String, content: String) -> AppResult<()> {
    fs::write(path.trim(), content)
        .map_err(|e| AppError::Validation(format!("Failed to save file: {}", e)))
}

fn parse_ls_la_output(output: &str, base_path: &str) -> Vec<FileEntry> {
    let mut entries = Vec::new();
    let trimmed_base = base_path.trim_end_matches('/');

    for line in output.lines() {
        let l = line.trim();
        if l.is_empty() || l.starts_with("total ") {
            continue;
        }
        let parts: Vec<&str> = l.split_whitespace().collect();
        if parts.len() < 9 {
            continue;
        }
        let perms = parts[0];
        let size = parts[4].parse::<u64>().unwrap_or(0);
        let modified = format!("{} {} {}", parts[5], parts[6], parts[7]);
        let name = parts[8..].join(" ");
        if name == "." || name == ".." {
            continue;
        }
        let is_dir = perms.starts_with('d');
        let full_path = if trimmed_base.is_empty() {
            format!("/{}", name)
        } else {
            format!("{}/{}", trimmed_base, name)
        };
        entries.push(FileEntry {
            name,
            path: full_path,
            is_dir,
            size,
            modified: Some(modified),
            permissions: perms.to_string(),
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    entries
}

fn get_server_conn(state: &State<'_, AppState>, server_id: &str) -> AppResult<(String, i64, String)> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    conn.query_row(
        "SELECT host, port, username FROM servers WHERE id = ?1 AND deleted_at IS NULL",
        [server_id],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?)),
    )
    .map_err(|_| AppError::NotFound("Server not found.".into()))
}

#[tauri::command]
pub fn list_remote_dir(
    state: State<'_, AppState>,
    server_id: String,
    path: String,
) -> AppResult<DirListing> {
    let (host, port, username) = get_server_conn(&state, &server_id)?;
    let target_path = if path.trim().is_empty() {
        ".".to_string()
    } else {
        path.trim().to_string()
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
        .arg(format!("ls -la -- '{}'", target_path.replace('\'', "'\\''")))
        .output()
        .map_err(|e| AppError::Validation(format!("Failed to launch ssh: {}", e)))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError::Validation(if stderr.is_empty() {
            "Remote directory listing failed (check SSH keys & known_hosts).".into()
        } else {
            stderr
        }));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let entries = parse_ls_la_output(&stdout, &target_path);
    let parent_path = if target_path == "/" || target_path == "." {
        None
    } else {
        let p = PathBuf::from(&target_path);
        p.parent().map(|pp| {
            let s = pp.to_string_lossy().to_string();
            if s.is_empty() { "/".to_string() } else { s }
        })
    };

    Ok(DirListing {
        current_path: target_path,
        parent_path,
        entries,
    })
}

#[tauri::command]
pub fn upload_file_scp(
    state: State<'_, AppState>,
    server_id: String,
    local_path: String,
    remote_dir: String,
) -> AppResult<String> {
    let (host, port, username) = get_server_conn(&state, &server_id)?;
    let dest = format!("{}@{}:{}", username, host, remote_dir.trim());

    let output = Command::new("scp")
        .arg("-o")
        .arg("BatchMode=yes")
        .arg("-o")
        .arg("StrictHostKeyChecking=yes")
        .arg("-P")
        .arg(port.to_string())
        .arg(local_path.trim())
        .arg(&dest)
        .output()
        .map_err(|e| AppError::Validation(format!("Failed to launch scp: {}", e)))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError::Validation(format!("Upload failed: {}", err)));
    }
    Ok(format!("Uploaded to {}", dest))
}

#[tauri::command]
pub fn download_file_scp(
    state: State<'_, AppState>,
    server_id: String,
    remote_path: String,
    local_dir: String,
) -> AppResult<String> {
    let (host, port, username) = get_server_conn(&state, &server_id)?;
    let src = format!("{}@{}:{}", username, host, remote_path.trim());

    let output = Command::new("scp")
        .arg("-o")
        .arg("BatchMode=yes")
        .arg("-o")
        .arg("StrictHostKeyChecking=yes")
        .arg("-P")
        .arg(port.to_string())
        .arg(&src)
        .arg(local_dir.trim())
        .output()
        .map_err(|e| AppError::Validation(format!("Failed to launch scp: {}", e)))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError::Validation(format!("Download failed: {}", err)));
    }
    Ok(format!("Downloaded to {}", local_dir.trim()))
}
