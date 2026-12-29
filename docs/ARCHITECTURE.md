# DevVault – System Architecture

## 1. Requirements Analysis

DevVault is a **local-first, cross-platform desktop secrets manager** built with **Tauri 2 + React + Vite (JavaScript) + Rust + SQLite**, paired with an optional **Django REST Framework + PostgreSQL + Redis + Celery** cloud synchronization backend.

### Core Non-Negotiable Constraints
1. **Desktop-native first**: Installable on Linux (`.deb`, `.AppImage`, `.rpm`) and Windows 10/11 (`.exe` / `.msi`), with macOS readiness later. No browser-only fallback and no runtime requirement for Node.js, Python, Django, or Rust for end users.
2. **Offline-first local vault**: Release 1 works completely without a cloud account using an encrypted local SQLite database.
3. **Zero-knowledge backend**: The Django backend never receives plaintext master passwords or plaintext secret values. All encryption/decryption happens inside the Rust layer of the desktop app.
4. **No custom cryptography**: Uses audited Rust crates (`argon2`, `aes-gcm`, `rand_core`, `zeroize`, `keyring`).
5. **No frontend-only security**: Frontend holds only unlocked metadata/state needed for rendering and asks Rust via Tauri IPC to reveal or copy individual secrets, wiping memory on lock.

---

## 2. Final High-Level Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│                     DevVault Desktop Application                   │
│                                                                    │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │              Frontend (React + Vite + JS + Zustand)          │  │
│  │  • Tailwind CSS + shadcn/ui-style primitives + Lucide icons  │  │
│  │  • 9-view desktop shell (Dashboard, Projects, Vault, etc.)   │  │
│  │  • Never persists plaintext secrets to localStorage/console  │  │
│  └──────────────────────────┬───────────────────────────────────┘  │
│                             │ Tauri 2 IPC (typed invoke commands)  │
│  ┌──────────────────────────▼───────────────────────────────────┐  │
│  │               Native Core (Rust / Tauri 2)                   │  │
│  │  • crypto/     Argon2id KDF, AES-256-GCM AEAD, Zeroize       │  │
│  │  • db/         SQLite (rusqlite) with migrations & WAL mode  │  │
│  │  • commands/   Auth, Projects, Envs, Secrets, .env, Audit    │  │
│  │  • services/   OS Keychain, Clipboard auto-clear, Auto-lock  │  │
│  └───────────────┬──────────────────────┬───────────────────────┘  │
│                  │                      │                          │
│         ┌────────▼────────┐    ┌────────▼────────┐                 │
│         │  SQLite Vault   │    │  OS Keychain    │                 │
│         │ (AppData/XDG)   │    │ (libsecret /    │                 │
│         └─────────────────┘    │  Win Credential)│                 │
└────────────────────────────────┴────────┬────────┴─────────────────┘
                                          │ HTTPS + TLS 1.3 (Phase 5)
                                          │ Encrypted blobs + JWT/Session
┌─────────────────────────────────────────▼──────────────────────────┐
│                 Optional Cloud Backend (Phase 4–6)                 │
│  • Django + Django REST Framework (UUID PKs, RBAC, Org Isolation)  │
│  • PostgreSQL (encrypted secret ciphertexts, metadata, audit logs) │
│  • Redis + Celery (GitHub scans, expiration alerts, async tasks)   │
└────────────────────────────────────────────────────────────────────┘
```

### Repository Structure
```
DevVault/
├── package.json              # Frontend scripts & dependencies
├── vite.config.js            # Vite config configured for Tauri 2
├── tailwind.config.js        # Theme tokens (dark/light developer aesthetic)
├── postcss.config.js
├── index.html
├── src/
│   ├── main.jsx
│   ├── App.jsx
│   ├── index.css             # Tailwind layers & CSS variables
│   ├── components/
│   │   ├── layout/           # AppShell, Sidebar, Titlebar/Topbar, StatusBar
│   │   └── ui/               # Reusable shadcn/ui-style primitives
│   ├── views/                # 9 main navigation views
│   ├── store/                # Zustand stores (ui, vault, nav)
│   └── lib/                  # Tauri IPC wrapper, utils
├── src-tauri/
│   ├── Cargo.toml            # Rust dependencies
│   ├── build.rs
│   ├── tauri.conf.json       # Window, bundle targets (.deb, .AppImage, .rpm, .exe, .msi)
│   ├── capabilities/         # Tauri 2 least-privilege permissions
│   ├── icons/                # App icons
│   └── src/
│       ├── main.rs
│       ├── lib.rs            # Tauri builder & command registration
│       ├── error.rs          # Unified serializable error type
│       ├── state.rs          # AppState (DB path, pool/mutex, lock status)
│       ├── db/               # SQLite initialization & schema migrations
│       └── commands/         # Phase 1 system/vault/navigation commands
├── backend/                  # Added in Phase 4 (Django + DRF + Postgres)
└── docs/
    ├── ARCHITECTURE.md
    └── SECURITY.md
```

---

## 3. Database Schemas

### 3.1 Local SQLite Schema (Desktop, OS App Data Directory)
Stored under:
- **Linux**: `~/.local/share/com.devvault.desktop/devvault.db`
- **Windows**: `%APPDATA%\com.devvault.desktop\devvault.db`
- **macOS (future)**: `~/Library/Application Support/com.devvault.desktop/devvault.db`

Tables initialized in Phase 1 (WAL mode + `PRAGMA foreign_keys = ON`):
- `vault_meta`: single-row configuration (`id`, `vault_id`, `schema_version`, `kdf_algorithm`, `kdf_salt`, `kdf_memory_kib`, `kdf_iterations`, `kdf_parallelism`, `verifier_ciphertext`, `verifier_nonce`, `created_at`, `updated_at`, `last_unlocked_at`).
- `projects`: `id (TEXT UUID)`, `name`, `slug`, `description`, `repo_url`, `is_archived`, `created_at`, `updated_at`, `deleted_at`.
- `environments`: `id (TEXT UUID)`, `project_id (FK)`, `name`, `kind (development|testing|staging|production|custom)`, `is_protected`, `created_at`, `updated_at`, `deleted_at`.
- `secrets`: `id (TEXT UUID)`, `project_id (FK)`, `environment_id (FK)`, `name`, `secret_type`, `description`, `encrypted_value (BLOB)`, `nonce (BLOB)`, `wrapped_dek (BLOB)`, `wrapped_dek_nonce (BLOB)`, `version`, `expires_at`, `owner_label`, `created_at`, `updated_at`, `deleted_at`.
- `secret_versions`: immutable history per secret with its own `encrypted_value`, `nonce`, `version`, `created_at`.
- `audit_logs`: `id (TEXT UUID)`, `action`, `entity_type`, `entity_id`, `project_id`, `environment_id`, `result (success|denied|error)`, `detail` (strictly non-secret metadata), `device_id`, `created_at`.
- `app_settings`: key-value non-sensitive preferences (`theme`, `auto_lock_minutes`, `clipboard_clear_seconds`, `sync_enabled`, etc.).

### 3.2 Cloud PostgreSQL Schema (Django Backend – Phase 4)
All primary keys are UUIDv4. Soft-delete (`deleted_at`) on user-facing entities. No plaintext secrets anywhere.

- `User`: `id`, `email (unique)`, `full_name`, `password_hash (Argon2)`, `is_active`, `mfa_enabled`, `created_at`, `updated_at`.
- `Organization`: `id`, `name`, `slug (unique)`, `created_by (FK User)`, `created_at`, `updated_at`.
- `OrganizationMember`: `id`, `organization (FK)`, `user (FK)`, `role (owner|admin|developer|viewer)`, `public_key (for key sharing)`, `status (active|revoked)`, `joined_at`, `unique(organization, user)`.
- `Project`: `id`, `organization (FK)`, `name`, `slug`, `description`, `repo_url`, `is_archived`, `created_by`, `created_at`, `updated_at`, `deleted_at`.
- `Environment`: `id`, `project (FK)`, `name`, `kind`, `is_protected`, `created_at`, `updated_at`, `deleted_at`, `unique(project, name)`.
- `Secret`: `id`, `project (FK)`, `environment (FK)`, `name`, `secret_type`, `description`, `ciphertext (BYTEA)`, `nonce (BYTEA)`, `key_version`, `version`, `expires_at`, `updated_by (FK User)`, `created_at`, `updated_at`, `deleted_at`.
- `SecretVersion`: `id`, `secret (FK)`, `version`, `ciphertext (BYTEA)`, `nonce (BYTEA)`, `created_by (FK User)`, `created_at`.
- `AccessPolicy`: `id`, `member (FK OrganizationMember)`, `project (FK)`, `environment (FK, nullable)`, `can_read`, `can_write`, `can_export`, `can_delete`.
- `AuditLog`: `id`, `organization (FK)`, `user (FK)`, `device (FK)`, `project_id`, `secret_id`, `action`, `result`, `metadata (JSONB, redacted)`, `created_at`.
- `Device`: `id`, `user (FK)`, `device_name`, `os_platform`, `public_key`, `revoked_at`, `last_seen_at`, `created_at`.
- `GitHubConnection`: `id`, `organization (FK)`, `user (FK)`, `github_user_id`, `encrypted_oauth_token (BYTEA)`, `nonce (BYTEA)`, `scopes`, `created_at`, `revoked_at`.
- `SecurityFinding`: `id`, `organization (FK)`, `project (FK)`, `repository`, `file_path`, `commit_sha`, `rule_id`, `severity`, `status (open|acknowledged|resolved|false_positive)`, `detected_at`, `resolved_at`.
- `Invitation`: `id`, `organization (FK)`, `email`, `role`, `token_hash`, `expires_at`, `accepted_at`, `created_by (FK)`.
- `SyncRecord`: `id`, `organization (FK)`, `entity_type`, `entity_id`, `version`, `device (FK)`, `operation (upsert|delete)`, `synced_at`.

---

## 4. Desktop-to-Backend Communication

- **Local UI ↔ Rust**: Tauri 2 `invoke()` commands only. No local HTTP server opened for UI communication.
- **Desktop Rust ↔ Django API** (Phase 4–5):
  - Transport: HTTPS (TLS 1.3), JSON payloads with Base64-encoded ciphertexts & nonces.
  - Auth: Short-lived JWT access token (in-memory only) + rotating refresh token stored in the OS keychain (`keyring`).
  - Endpoints:
    - `POST /api/auth/{register,login,logout,refresh}/`
    - `GET/POST /api/organizations/`, `GET /api/organizations/{id}/`, `POST /api/organizations/{id}/invitations/`
    - `GET/POST/PUT/DELETE /api/projects/{id}/`
    - `GET/POST/PUT/DELETE /api/environments/{id}/`
    - `GET/POST/PUT/DELETE /api/secrets/{id}/`, `GET /api/secrets/{id}/versions/`
    - `GET /api/audit-logs/`, `GET /api/security-findings/`
    - `POST /api/github/connect/`, `POST /api/github/scan/`
    - `POST /api/sync/push/`, `POST /api/sync/pull/`, `POST /api/sync/resolve-conflict/`
  - Sync conflict model: Optimistic concurrency using monotonic `version` integers. If a push hits a newer server version, server returns `409 Conflict` with both metadata records; user resolves via UI (keep local, keep remote, or save new version).

---

## 5. Phased Implementation Roadmap

| Phase | Scope | Exit Criteria |
|-------|-------|---------------|
| **Phase 1 (Current)** | Desktop foundation: React + Vite + JS + Tauri 2 + Tailwind + Zustand + SQLite schema + 9-view desktop shell + dark/light mode | App compiles and runs on Linux & Windows; SQLite initializes cleanly in OS app data dir; IPC health check passes. |
| **Phase 2** | Local secure vault: Argon2id KDF, AES-256-GCM AEAD, master password setup/unlock/lock/change, OS keychain, secret CRUD, clipboard auto-clear, auto-lock timer | Rust unit tests for KDF/AEAD/tampering; zero plaintext in SQLite verified by test. |
| **Phase 3** | Projects, Environments, `.env` import/export (preview, duplicate detection, `.env.example`, restrictive file modes), search & filters | Full offline workflow with diff/comparison between environments and production warnings. |
| **Phase 4** | Django + DRF + PostgreSQL + Redis + Celery backend, JWT auth, Organizations, RBAC, Audit logs | API tests, org isolation tests, migrations, Docker Compose dev setup. |
| **Phase 5** | Client-side E2E sync, device registration & revocation, conflict resolution UI, encrypted backups & restore | Concurrent edit conflict tests and offline-to-online sync verification. |
| **Phase 6** | GitHub OAuth, repository/commit secret scanning, expiration desktop notifications, rotation workflows | Findings dashboard with resolution tracking and safe rotation guidance. |
| **Phase 7** | Security audit, performance tuning, `.deb`/`.AppImage`/`.rpm` & `.exe`/`.msi` installers, signed auto-updates, CI/CD | Automated GitHub Actions release builds for Linux and Windows. |
