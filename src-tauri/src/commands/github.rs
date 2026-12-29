use crate::audit;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct SecurityFindingItem {
    pub id: String,
    pub source_label: String,
    pub file_path: String,
    pub line_number: i64,
    pub rule_id: String,
    pub severity: String,
    pub match_preview: String,
    pub status: String,
    pub detected_at: String,
    pub resolved_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ScanResult {
    pub files_scanned: i64,
    pub findings_added: i64,
    pub findings: Vec<SecurityFindingItem>,
}

struct ScanRule {
    rule_id: &'static str,
    severity: &'static str,
    needle_prefixes: &'static [&'static str],
    description: &'static str,
}

const RULES: &[ScanRule] = &[
    ScanRule {
        rule_id: "aws-access-key",
        severity: "critical",
        needle_prefixes: &["AKIA", "ASIA"],
        description: "AWS Access Key ID",
    },
    ScanRule {
        rule_id: "github-token",
        severity: "critical",
        needle_prefixes: &["ghp_", "gho_", "ghu_", "ghs_", "github_pat_"],
        description: "GitHub Personal/OAuth Token",
    },
    ScanRule {
        rule_id: "stripe-live-key",
        severity: "critical",
        needle_prefixes: &["sk_live_", "rk_live_"],
        description: "Stripe Live Secret Key",
    },
    ScanRule {
        rule_id: "openai-api-key",
        severity: "high",
        needle_prefixes: &["sk-proj-", "sk-"],
        description: "Possible OpenAI API Key",
    },
    ScanRule {
        rule_id: "private-key-header",
        severity: "critical",
        needle_prefixes: &["-----BEGIN RSA PRIVATE KEY", "-----BEGIN OPENSSH PRIVATE KEY", "-----BEGIN PRIVATE KEY"],
        description: "Private Key Material",
    },
    ScanRule {
        rule_id: "db-url-with-password",
        severity: "high",
        needle_prefixes: &["postgres://", "postgresql://", "mysql://", "mongodb+srv://", "redis://:"],
        description: "Database Connection URL",
    },
];

fn mask_line(line: &str) -> String {
    let trimmed = line.trim();
    if trimmed.len() <= 14 {
        return "••••••••".to_string();
    }
    let start = &trimmed[..8];
    format!("{}•••••• ({} chars)", start, trimmed.len())
}

fn scan_text(source_label: &str, file_path: &str, content: &str) -> Vec<(String, String, i64, String, String, String)> {
    let mut hits = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("//") {
            continue;
        }
        let line_no = (idx + 1) as i64;
        for rule in RULES {
            let matched = rule.needle_prefixes.iter().any(|prefix| {
                if *prefix == "sk-" {
                    // Reduce false positives on short words like "task-"
                    trimmed.contains("sk-") && trimmed.len() >= 24 && !trimmed.contains("sk_test_")
                } else {
                    trimmed.contains(prefix)
                }
            });
            if matched {
                // Skip obvious DB URLs without credentials unless it's redis://:
                if rule.rule_id == "db-url-with-password"
                    && !trimmed.contains('@')
                    && !trimmed.contains("redis://:")
                {
                    continue;
                }
                hits.push((
                    source_label.to_string(),
                    file_path.to_string(),
                    line_no,
                    rule.rule_id.to_string(),
                    rule.severity.to_string(),
                    format!("{} · {}", rule.description, mask_line(trimmed)),
                ));
                break;
            }
        }
    }
    hits
}

fn collect_files(dir: &Path, out: &mut Vec<std::path::PathBuf>, max_files: usize) {
    if out.len() >= max_files {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let skip_dirs = ["node_modules", ".git", "target", "dist", "build", "__pycache__", ".venv"];
    for entry in entries.flatten() {
        if out.len() >= max_files {
            break;
        }
        let path = entry.path();
        if path.is_dir() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if !skip_dirs.contains(&name) {
                collect_files(&path, out, max_files);
            }
        } else if path.is_file() {
            if let Ok(meta) = entry.metadata() {
                // Skip binaries / huge files (> 512 KiB)
                if meta.len() <= 512 * 1024 {
                    out.push(path);
                }
            }
        }
    }
}

#[tauri::command]
pub fn list_security_findings(state: State<'_, AppState>) -> AppResult<Vec<SecurityFindingItem>> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut stmt = conn.prepare(
        "SELECT id, source_label, file_path, line_number, rule_id, severity, match_preview, status, detected_at, resolved_at
         FROM security_findings
         ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, detected_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(SecurityFindingItem {
            id: r.get(0)?,
            source_label: r.get(1)?,
            file_path: r.get(2)?,
            line_number: r.get(3)?,
            rule_id: r.get(4)?,
            severity: r.get(5)?,
            match_preview: r.get(6)?,
            status: r.get(7)?,
            detected_at: r.get(8)?,
            resolved_at: r.get(9)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[tauri::command]
pub fn scan_local_path(state: State<'_, AppState>, target_path: String) -> AppResult<ScanResult> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Please enter a local file or folder path.".to_string()));
    }
    let path = Path::new(trimmed);
    if !path.exists() {
        return Err(AppError::NotFound(format!("Path does not exist: {}", trimmed)));
    }

    let mut files = Vec::new();
    if path.is_file() {
        files.push(path.to_path_buf());
    } else {
        collect_files(path, &mut files, 500);
    }

    let source_label = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("local-scan")
        .to_string();

    let mut raw_hits = Vec::new();
    let mut files_scanned = 0_i64;
    for file in &files {
        if let Ok(content) = fs::read_to_string(file) {
            files_scanned += 1;
            let file_label = file.to_string_lossy().to_string();
            raw_hits.extend(scan_text(&source_label, &file_label, &content));
        }
    }

    let now = chrono::Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let mut added = Vec::new();
    for (src, file_path, line_no, rule_id, severity, preview) in raw_hits {
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO security_findings (id, source_label, file_path, line_number, rule_id, severity, match_preview, status, detected_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'open', ?8)",
            (&id, &src, &file_path, line_no, &rule_id, &severity, &preview, &now),
        )?;
        added.push(SecurityFindingItem {
            id,
            source_label: src,
            file_path,
            line_number: line_no,
            rule_id,
            severity,
            match_preview: preview,
            status: "open".to_string(),
            detected_at: now.clone(),
            resolved_at: None,
        });
    }

    let findings_added = added.len() as i64;
    audit::record(
        &conn,
        "security.scan",
        "scan",
        None,
        None,
        None,
        "success",
        &format!("Scanned {} file(s) in '{}' — {} finding(s)", files_scanned, source_label, findings_added),
    );

    Ok(ScanResult {
        files_scanned,
        findings_added,
        findings: added,
    })
}

#[tauri::command]
pub fn update_finding_status(
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> AppResult<()> {
    if !["open", "acknowledged", "resolved", "false_positive"].contains(&status.as_str()) {
        return Err(AppError::Validation(format!("Invalid finding status: {}", status)));
    }
    let resolved_at = if status == "resolved" || status == "false_positive" {
        Some(chrono::Utc::now().to_rfc3339())
    } else {
        None
    };

    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let changed = conn.execute(
        "UPDATE security_findings SET status = ?1, resolved_at = ?2 WHERE id = ?3",
        (&status, &resolved_at, &id),
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("Security finding not found.".to_string()));
    }

    audit::record(
        &conn,
        "security.finding_update",
        "security_finding",
        Some(&id),
        None,
        None,
        "success",
        &format!("Marked finding as {}", status),
    );
    Ok(())
}

#[tauri::command]
pub fn clear_resolved_findings(state: State<'_, AppState>) -> AppResult<usize> {
    let conn = state.db.lock().map_err(|_| AppError::Lock)?;
    let deleted = conn.execute(
        "DELETE FROM security_findings WHERE status IN ('resolved', 'false_positive')",
        [],
    )?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_known_secret_patterns() {
        let sample = "AWS_KEY=AKIAIOSFODNN7EXAMPLE\n# comment ghp_shouldignore\nGITHUB_TOKEN=ghp_1234567890abcdef1234567890\n";
        let hits = scan_text("test", "app/.env", sample);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].3, "aws-access-key");
        assert_eq!(hits[1].3, "github-token");
        // Preview must never contain the raw token
        assert!(!hits[1].5.contains("1234567890abcdef1234567890"));
    }
}
