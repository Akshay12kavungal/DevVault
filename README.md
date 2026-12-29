# DevVault – Developer Vault & Server Management Desktop App

DevVault is an offline-first, cross-platform desktop application for securely managing developer credentials, SSH connections, remote Linux servers, VMs, SFTP transfers, database connections, and `.env` configurations.

Built with **Tauri 2**, **React 18 + Vite 6 (JavaScript)**, **Tailwind CSS**, **Zustand**, **Rust**, and **SQLite**, with an optional **Django REST Framework** sync backend planned for Phase 7.

> **Current Release:** **v0.3.0** — Real interactive Linux PTY terminal (`xterm.js` + `portable-pty`), startup master-password lock gate, one-click server connect, inline encrypted SSH & DB credentials, explicit host-key trust flow, Database Data Explorer, and security hardening.  
> See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SECURITY.md](docs/SECURITY.md) for the full architecture, SSH security design, database schemas, and 8-phase roadmap.

---

## Main Modules

1. **Dashboard** – Project/server/connection KPIs, quick actions, recent SSH connections, recently accessed projects, server health overview, and recently used credentials.
2. **Projects** – Organize servers, environments, credentials, and repos by project (local SQLite CRUD).
3. **Server Manager** – Register Linux VMs (project optional), inline encrypted SSH passwords/private keys, all 5 auth methods with dedicated hints, server groups, OpenSSH (`~/.ssh/config`) import, explicit **Trust Key** (`known_hosts`) flow, and one-click **Connect**.
4. **SSH Terminal** – Real interactive PTY terminal (`xterm.js` + `portable-pty`) supporting colors, `vim`, `nano`, `htop`, `Tab` completion, arrow-key history, `Ctrl+C`, resizing, split views, search, themes, strict host-key verification, and production warning banners.
5. **File Manager** – Dual-pane local & remote file browser (`ssh` / `scp` transfers), folder/rename/delete management, and built-in modal text editor.
6. **Credentials Vault** – Argon2id + AES-256-GCM encrypted vault unlocked at app launch for SSH keys, passwords, DB passwords, API keys, tokens, and secrets.
7. **Database Connections** – PostgreSQL, MySQL, and Redis profiles with inline encrypted passwords, live auth checks, **Browse Data** table/key sidebar, SQL/Redis query editor, and server-enforced read-only mode (`PGOPTIONS` / Redis `SCAN 0 COUNT 100`).
8. **Settings** – Theme (dark/light), auto-lock timer, clipboard auto-clear, and runtime diagnostics.

---

## Prerequisites & Setup by OS

### Common (All Platforms)
- [Node.js](https://nodejs.org/) 20 LTS or newer
- [Rust](https://rustup.rs/) stable (`rustup update stable`)

### 1. Linux (Pop!_OS / Ubuntu / Debian)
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
  libsecret-1-dev \
  postgresql-client
```

Run & verify on Pop!_OS:
```bash
npm install
cd src-tauri && cargo test && cd ..
npm run tauri:dev
# Production bundles (.deb, .AppImage, .rpm when host tools are installed):
npm run tauri:build
```

### 2. Linux (Fedora)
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

### 3. Windows 10 / 11
- Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++**.
- WebView2 is preinstalled on Windows 11 (and auto-bootstrapped on Windows 10).

Run & verify on Windows (PowerShell):
```powershell
npm install
cd src-tauri; cargo test; cd ..
npm run tauri:dev
# Production installers (.exe NSIS and .msi):
npm run tauri:build
```

### 4. macOS (Apple Silicon & Intel)
- Install Xcode Command Line Tools:
  ```bash
  xcode-select --install
  ```
- Optional for Intel builds on Apple Silicon (or vice versa):
  ```bash
  rustup target add aarch64-apple-darwin x86_64-apple-darwin
  ```

Run & verify on macOS:
```bash
npm install
cd src-tauri && cargo test && cd ..
npm run tauri:dev
# Production bundles (.dmg, .app):
npm run tauri:build
# Or explicitly per architecture:
npx tauri build --target aarch64-apple-darwin
npx tauri build --target x86_64-apple-darwin
```
> Distributed macOS builds require Apple Developer ID signing and notarization before release.

---

## Testing & Verification

```bash
# Rust unit tests (SQLite v2 schema, Argon2id/AES-256-GCM crypto, secret scanner)
cd src-tauri && cargo test

# Frontend production build check
npm run build
```

Built installers are placed under `src-tauri/target/release/bundle/`.

> **Note:** Running `npm run dev` alone opens the Vite preview in a browser where Tauri IPC and local SQLite are unavailable. Always use `npm run tauri:dev` to run the real desktop application.
