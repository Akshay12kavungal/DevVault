# DevVault – Secure Developer Secrets Manager

DevVault is a local-first, cross-platform desktop application for securely storing, organizing, managing, and sharing developer credentials. Built with **Tauri 2**, **React + Vite (JavaScript)**, **Tailwind CSS**, **Zustand**, **Rust**, and **SQLite**, with an optional zero-knowledge **Django REST Framework** sync backend planned for later phases.

> **Current Status:** **Phase 1 – Desktop Foundation** complete.  
> See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SECURITY.md](docs/SECURITY.md) for full system design, schemas, and cryptography specifications.

---

## What's Included in Phase 1

- **Desktop Shell**: Native Tauri 2 window with strict CSP and least-privilege capability config (`src-tauri/capabilities/default.json`).
- **Frontend**: React 18 + Vite 6 (JavaScript) + Tailwind CSS + Lucide icons + Zustand state management.
- **Navigation & UX**: All 9 sidebar views, keyboard shortcuts (`Ctrl+1`–`Ctrl+9`, `Ctrl+B`), collapsible sidebar, dark/light mode toggle, status bar, loading/empty/error states.
- **Rust Core**:
  - Local SQLite database initialized in OS app data directory (`devvault.db`) with WAL mode, foreign keys, `0600` file permissions on Unix, and indexes.
  - Tables created: `vault_meta`, `projects`, `environments`, `secrets`, `secret_versions`, `audit_logs`, `app_settings`.
  - Tauri IPC commands: `get_system_info`, `get_vault_status`, `get_dashboard_summary`, `get_app_settings`, `set_app_setting`.
- **Honest Scope**: Modules scheduled for Phases 2–6 display their planned phase and capabilities instead of fake data.

---

## Prerequisites

### Linux (Pop!_OS / Ubuntu / Debian)
```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  build-essential \
  curl \
  wget \
  file \
  libxdo-dev \
  libssl-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libsecret-1-dev
```

### Linux (Fedora)
```bash
sudo dnf install -y \
  webkit2gtk4.1-devel \
  openssl-devel \
  curl \
  wget \
  file \
  libappindicator-gtk3-devel \
  librsvg2-devel \
  libsecret-devel \
  @development-tools
```

### Windows 10 / 11
- Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++).
- WebView2 is preinstalled on Windows 11 (and auto-bootstrapped on Windows 10).

### Common (All Platforms)
- [Node.js](https://nodejs.org/) 20 LTS or newer
- [Rust](https://rustup.rs/) stable (`rustup update stable`)

---

## Running in Development

```bash
npm install
npm run tauri:dev
```

> **Note:** Running `npm run dev` alone opens the Vite preview in a browser, where Tauri IPC and local SQLite are intentionally unavailable. Use `npm run tauri:dev` to run the real desktop application.

---

## Testing & Building

### Rust unit tests (SQLite schema check)
```bash
cd src-tauri
cargo test
```

### Frontend production build
```bash
npm run build
```

### Native desktop installers
```bash
# On Linux: produces .deb, .AppImage, and .rpm (depending on host tools)
# On Windows: produces .exe (NSIS) and .msi
npm run tauri:build
```

Built installers are placed under `src-tauri/target/release/bundle/`.
