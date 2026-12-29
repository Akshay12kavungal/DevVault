# DevVault – System Architecture

## 1. Requirements Overview

DevVault is a **cross-platform desktop application** for securely managing developer credentials, SSH connections, remote Linux servers, VMs, SFTP transfers, database connections, and `.env` configurations from one native interface (Termius + VS Code + MobaXterm + Credentials Vault).

### Non-Negotiable Constraints
1. **Real installable desktop app**: Built with **Tauri 2 + React + Vite (JavaScript) + Tailwind CSS + Zustand + Rust + SQLite**. Targets Linux (`.deb`, `.AppImage`, `.rpm`), Windows 10/11 (`.exe`, optional `.msi`), and macOS (`.dmg`, `.app` on Apple Silicon & Intel where supported).
2. **Offline-first core**: All local vault, server registry, SSH/SFTP, terminal, and database workflows operate offline without requiring a cloud account.
3. **Real interactive SSH PTY**: Native Rust SSH implementation (`russh` / `russh-sftp` in Phases 3–5) with genuine PTY allocation, resizing, Bash/Zsh, and interactive programs (`vim`, `nano`, `top`, `htop`, `journalctl`, `docker`, `systemctl`, `git`, `python`). Never simulated with a command box.
4. **Strict security defaults**: Argon2id + AES-256-GCM local vault, OS keychain adapters (`Secret Service` / Windows Credential Manager / macOS Keychain), mandatory SSH host-key verification, no plaintext credentials in SQLite, PostgreSQL, logs, or frontend persistence.
5. **Cross-platform single codebase**: One shared Tauri 2 + React codebase with thin OS-specific adapters for keyring, paths, permissions, clipboard, and keyboard shortcuts.

---

## 2. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      DevVault Desktop Application                       │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │               Frontend (React 18 + Vite 6 + JS + Zustand)         │  │
│  │  • Tailwind CSS + Lucide icons + shadcn-style UI primitives       │  │
│  │  • 8-module shell: Dashboard, Projects, Servers, SSH Terminal,    │  │
│  │    File Manager, Credentials Vault, Databases, Settings           │  │
│  │  • Bottom status bar: Vault · SSH · Active Server · Sync          │  │
│  │  • Zero plaintext secrets in localStorage or console logs         │  │
│  └──────────────────────────┬────────────────────────────────────────┘  │
│                             │ Tauri 2 IPC (invoke + event streams)      │
│  ┌──────────────────────────▼────────────────────────────────────────┐  │
│  │                     Native Core (Rust / Tauri 2)                  │  │
│  │  • crypto/     Argon2id KDF, AES-256-GCM AEAD, Zeroize            │  │
│  │  • db/         SQLite (rusqlite) WAL mode + migrations            │  │
│  │  • commands/   System, Vault, Projects, Credentials, Audit        │  │
│  │  • ssh/        (Phases 3–4) PTY sessions, agent, host-key verify  │  │
│  │  • sftp/       (Phase 5) Dual-pane transfers, progress, cancel    │  │
│  │  • db_client/  (Phase 6) PostgreSQL, MySQL, Redis connections     │  │
│  │  • platform/   Keychain adapter, clipboard auto-clear, paths      │  │
│  └───────────────┬──────────────────────┬───────────────────────┬────┘  │
│                  │                      │                       │       │
│         ┌────────▼────────┐    ┌────────▼────────┐     ┌────────▼─────┐ │
│         │  SQLite Vault   │    │   OS Keychain   │     │ Remote Linux │ │
│         │ (AppData / XDG) │    │ Secret Service  │     │ VMs / DBs    │ │
│         │  0600 on Unix   │    │ Win Cred Mgr    │     │ SSH / SFTP   │ │
│         └─────────────────┘    │ macOS Keychain  │     └──────────────┘ │
└────────────────────────────────┴────────┬────────┴──────────────────────┘
                                          │ HTTPS + TLS 1.3 (Phase 7, optional)
                                          │ Encrypted blobs only
┌─────────────────────────────────────────▼───────────────────────────────┐
│                 Optional Backend (Phase 7 – Django + DRF)               │
│  • Python + Django + Django REST Framework                              │
│  • PostgreSQL (encrypted blobs, project/server metadata, audit logs)    │
│  • Redis (only where necessary: async/session/rate-limit)               │
└─────────────────────────────────────────────────────────────────────────┘
```

### Cross-Platform Adapter Matrix

| Capability | Linux (Pop!_OS / Ubuntu / Debian / Fedora) | Windows 10 / 11 | macOS (arm64 / x86_64) |
|------------|--------------------------------------------|-----------------|------------------------|
| App Data Dir | `~/.local/share/com.devvault.desktop/` | `%APPDATA%\com.devvault.desktop\` | `~/Library/Application Support/com.devvault.desktop/` |
| Keychain | Secret Service (`libsecret-1`) | Windows Credential Manager | macOS Keychain |
| DB File Permissions | `0600` POSIX mode | User profile ACLs | `0600` POSIX mode |
| SSH Agent | `$SSH_AUTH_SOCK` Unix socket | OpenSSH named pipe (`\\.\pipe\openssh-ssh-agent`) | `$SSH_AUTH_SOCK` (`launchd`) |
| Shortcuts | `Ctrl+1..8`, `Ctrl+B` | `Ctrl+1..8`, `Ctrl+B` | `Cmd+1..8`, `Cmd+B` (`metaKey`) |
| Installers | `.deb`, `.AppImage`, `.rpm` | `.exe` (NSIS), optional `.msi` | `.dmg`, `.app` (signed + notarized) |

---

## 3. Navigation & UI Layout

| # | Module | Shortcut | Target Phase | Status |
|---|--------|----------|--------------|--------|
| 1 | Dashboard | `Ctrl/Cmd+1` | Phase 1 | Active |
| 2 | Projects | `Ctrl/Cmd+2` | Phase 1–2 | Active (local CRUD) |
| 3 | Server Manager | `Ctrl/Cmd+3` | Phase 3 | Planned |
| 4 | SSH Terminal | `Ctrl/Cmd+4` | Phase 4 | Planned |
| 5 | File Manager | `Ctrl/Cmd+5` | Phase 5 | Planned |
| 6 | Credentials Vault | `Ctrl/Cmd+6` | Phase 2 | Active (Argon2id + AES-256-GCM) |
| 7 | Database Connections | `Ctrl/Cmd+7` | Phase 6 | Planned |
| 8 | Settings | `Ctrl/Cmd+8` | Phase 1–2 | Active |

**Bottom Status Bar:**
- Vault status (`Unlocked` / `Locked` / `Not Set Up`)
- SSH connection status (active session count)
- Active server indicator (highlights `production` distinctly in later phases)
- Sync status (`Offline / Local`) and platform/version readout

---

## 4. Local SQLite Database Schema (v2)

Stored in `devvault.db` with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `0600` permissions on Unix.

### Core Vault & Project Tables
- `vault_meta`: Single-row vault header (`vault_id`, `schema_version`, `kdf_algorithm`, `kdf_salt`, `kdf_memory_kib`, `kdf_iterations`, `kdf_parallelism`, `wrapped_vmk`, `wrapped_vmk_nonce`, timestamps).
- `projects`: `id`, `name`, `slug (unique)`, `description`, `repo_url`, `is_archived`, timestamps, `deleted_at`.
- `environments`: `id`, `project_id (FK)`, `name`, `kind (development|testing|staging|production|custom)`, `is_protected`, timestamps, `deleted_at`.
- `secrets`: Encrypted credentials (`id`, `project_id`, `environment_id`, `name`, `secret_type`, `description`, `encrypted_value`, `nonce`, `wrapped_dek`, `wrapped_dek_nonce`, `version`, `expires_at`, `owner_label`, timestamps, `deleted_at`).
- `secret_versions`: Immutable encrypted history per secret.
- `env_variables`: Encrypted `.env` entries per project & environment (`id`, `project_id`, `environment_id`, `key`, `encrypted_value`, `nonce`, `wrapped_dek`, `wrapped_dek_nonce`, `is_secret`, `description`, `updated_at`).
- `audit_logs`: Strictly non-secret audit events (`action`, `entity_type`, `entity_id`, `project_id`, `environment_id`, `result`, `detail`, `device_id`, `created_at`).
- `app_settings`: Non-sensitive preferences (`theme`, `auto_lock_minutes`, `clipboard_clear_seconds`).

### Server, SSH & Database Tables (Schema Ready in Phase 1)
- `server_groups`: `id`, `name`, `group_type (project|environment|client|server_type)`, `description`, timestamps.
- `servers`: `id`, `name`, `host`, `port (default 22)`, `username`, `auth_method (ssh_key|ssh_key_passphrase|password|ssh_agent|openssh_import)`, `credential_id (FK secrets)`, `project_id (FK)`, `environment_id (FK)`, `group_id (FK)`, `environment_kind`, `description`, `tags`, `last_connected_at`, `last_status`, timestamps, `deleted_at`.
- `known_hosts`: `id`, `host`, `port`, `key_type`, `fingerprint_sha256`, `public_key`, `trusted_at`, `last_seen_at`, `UNIQUE(host, port, key_type)`.
- `connection_history`: `id`, `server_id (FK)`, `started_at`, `ended_at`, `status`, `exit_reason`, `client_os`.
- `database_connections`: `id`, `project_id (FK)`, `environment_id (FK)`, `name`, `engine (postgresql|mysql|redis)`, `host`, `port`, `database_name`, `username`, `credential_id (FK secrets)`, `ssl_mode`, `read_only`, timestamps, `deleted_at`.

*(Note: Existing `organizations`, `organization_members`, `invitations`, and `security_findings` tables remain intact for backward compatibility with existing local vault modules.)*

---

## 5. Development Roadmap

| Phase | Scope | Exit Criteria |
|-------|-------|---------------|
| **Phase 1 (Current)** | Desktop foundation: Tauri 2 + React + Vite + Tailwind + Zustand, 8-module shell, Server/SSH/DB SQLite schema v2, Dashboard KPIs & Quick Actions | Compiles cleanly; SQLite v2 initializes & passes unit tests; run/build commands documented per OS. |
| **Phase 2** | Credentials Vault hardening: master password, Argon2id + AES-256-GCM, OS keychain adapters, SSH key import/storage, auto-lock & clipboard clear | Rust crypto/keychain tests pass; zero plaintext in SQLite verified. |
| **Phase 3** | Server Manager: server CRUD, groups, OpenSSH config import, host-key verification (`known_hosts`), SSH auth, live health metrics (CPU/RAM/disk/uptime), safe service restart/reboot confirmations | Connects to real Linux VMs; warns on unknown/changed host keys. |
| **Phase 4** | SSH Terminal: native Rust PTY shell (`xterm.js` + Tauri channels), multiple tabs, split views, resize, copy/paste, search, reconnect, production banner | Interactive `vim`, `htop`, `journalctl`, `docker`, `systemctl` verified. |
| **Phase 5** | Remote File Manager: dual-pane SFTP browser, upload/download with progress & cancel, create/rename/delete with confirmation, text file editor | Permissions respected; large transfer cancel verified. |
| **Phase 6** | Database & Environment Management: PostgreSQL/MySQL/Redis connections, read-only SQL editor, schema browser, `.env` import/export & Dev vs Prod diff | Passwords loaded from vault only; write queries gated by confirmation. |
| **Phase 7** | Optional Django Backend: DRF API, auth, device management, zero-knowledge encrypted backup & project sync | No plaintext secrets transmitted to backend; offline mode unaffected. |
| **Phase 8** | Production Release: `.deb`, `.AppImage`, `.rpm`, `.exe`/`.msi`, `.dmg`/`.app` (arm64 + x86_64), GitHub Actions matrix, signing/notarization, tests & docs | Tested installers per OS. |
