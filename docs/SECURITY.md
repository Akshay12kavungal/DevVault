# DevVault – Security & SSH Authentication Architecture

## 1. Local Vault Encryption & Key Hierarchy

DevVault never rolls custom cryptography. All primitives come from maintained Rust crates (`argon2`, `aes-gcm`, `rand_core`, `zeroize`, `sha2`).

1. **Master Password (never stored)**
   - Exists transiently in Rust memory during creation, unlock, and password rotation, then scrubbed with `zeroize`.
   - Cannot be recovered if lost unless the user created an encrypted backup/recovery file.
2. **Key Encryption Key (KEK) — Argon2id**
   - Derived from `master_password` + 32-byte random salt (`rand_core::OsRng`).
   - Parameters: `Argon2id` v19, `64 MiB` (`65536 KiB`), `3` iterations, `4` lanes, `32`-byte output.
3. **Vault Master Key (VMK)**
   - Random 256-bit key generated on vault creation and wrapped under KEK using **AES-256-GCM** with a unique 96-bit nonce.
   - Changing the master password only re-wraps the VMK.
4. **Per-Credential Data Encryption Key (DEK)**
   - Each secret / SSH private key / passphrase / database password / `.env` value is encrypted with its own random 256-bit DEK wrapped by the VMK.
   - Uses **AES-256-GCM** with a fresh 96-bit nonce per write and **AAD** binding `(id, environment_id, version)` to prevent ciphertext swapping.
5. **OS Keychain Integration**
   - **Linux**: Freedesktop Secret Service (`libsecret-1`).
   - **Windows**: Windows Credential Manager.
   - **macOS**: macOS Keychain.
   - When an OS keyring is unavailable (e.g., minimal headless Linux WM), DevVault must **never** silently downgrade to plaintext storage—it surfaces the limitation clearly and requires the master password directly.
6. **Memory & Clipboard Hygiene**
   - Keys are held in `zeroize::Zeroizing<[u8; 32]>` and wiped on lock or idle auto-lock timeout.
   - Copied credentials use a configurable clipboard auto-clear timer that only clears if the clipboard SHA-256 hash still matches what DevVault placed there.

---

## 2. SSH Authentication & Host Key Verification Architecture (Phases 3–4)

### Supported Authentication Methods
1. **SSH Private Key** (stored encrypted in `secrets`, decrypted transiently in Rust only during handshake)
2. **SSH Private Key with Passphrase** (both key and passphrase encrypted separately in the vault)
3. **SSH Password Authentication** (encrypted in vault; never passed on command-line arguments)
4. **SSH Agent Authentication** (`$SSH_AUTH_SOCK` on Linux/macOS, OpenSSH named pipe on Windows)
5. **OpenSSH Config Import** (`~/.ssh/config` parsed read-only; private key contents imported only with explicit user confirmation)

### Host Key Verification Policy
- **Never disabled by default.**
- Stored in local SQLite table `known_hosts` keyed by `(host, port, key_type)` with SHA-256 fingerprint and public key blob.
- **Unknown host**: Block connection and display a TOFU prompt showing host, port, key type, and SHA-256 fingerprint. User must explicitly accept before connecting.
- **Changed host key**: Block connection with a high-severity MITM warning comparing the stored fingerprint vs the newly presented fingerprint. Require explicit user action to replace the trusted entry.

### Terminal & Operations Safety
- Never expose private keys or passwords in logs, error strings, or React state.
- Distinct visual indicator for `production` servers/tabs.
- Never auto-execute pasted commands in the SSH terminal.
- Explicit confirmation dialogs before service restarts, reboots, file deletions, overwriting remote `.env` files, or write SQL queries.
- Respect remote filesystem and SSH user permissions; never attempt to bypass access controls.

---

## 3. Cloud Backend Boundary (Phase 7 – Optional)
- The optional Django REST Framework backend only stores encrypted blobs, metadata, and redacted audit logs.
- Plaintext vault credentials and master passwords are **never** transmitted to the backend.
- Core desktop functionality remains fully usable offline.

---

## 4. Security Risk Matrix

| Risk | Severity | Mitigation |
|------|----------|------------|
| Plaintext credentials in SQLite / PostgreSQL | Critical | Envelope encryption (Argon2id + VMK + per-record DEK + AES-256-GCM). |
| SSH MITM / spoofed server | Critical | Mandatory `known_hosts` verification; hard block & warning on key mismatch. |
| Private key leakage in frontend / logs | Critical | Keys stay in Rust `Zeroizing` buffers; redacted `Debug` impls; no key material in Tauri state dumps. |
| Nonce reuse in AES-GCM | Critical | Fresh 96-bit CSPRNG nonce (`OsRng`) on every encrypt write. |
| Accidental destructive remote command | High | No auto-run on paste; confirmation gates for restart/reboot/delete/overwrite. |
| Production credential exposure | High | Distinct production styling and confirmation warnings on reveal/export/transfer. |
| Compromised WebView / XSS | High | Strict Tauri 2 CSP and least-privilege `capabilities/default.json`. |
| Clipboard snooping | Medium | Native clipboard auto-clear timer verifying SHA-256 hash before clearing. |
