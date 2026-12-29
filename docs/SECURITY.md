# DevVault – Security & Cryptography Design

## 1. Encryption and Key-Management Design

DevVault uses a **Key Hierarchy** so changing a master password or adding team sharing never forces re-encrypting every historical secret unnecessarily.

1. **Master Password (never stored)**
   - Exists only transiently in Rust memory during vault creation/unlock/password change and is cleared with `zeroize`.
   - Forgotten master passwords **cannot** be recovered unless the user explicitly created an encrypted recovery/backup kit.

2. **Key Encryption Key (KEK) — Argon2id**
   - Derived from `master_password` + a unique 32-byte CSPRNG salt (`rand_core::OsRng`).
   - Baseline parameters (tunable by hardware benchmark):
     - Algorithm: `Argon2id` (v19)
     - Memory: `64 MiB` (`65536 KiB`)
     - Iterations: `3`
     - Parallelism: `4`
     - Output length: `32 bytes` (256-bit key)

3. **Vault Master Key (VMK) — Random 256-bit AES Key**
   - Generated randomly via `OsRng` when creating a vault.
   - Wrapped (encrypted) using **AES-256-GCM** with the KEK and a unique 96-bit nonce.
   - Changing the master password only re-wraps the VMK with a new KEK + salt.

4. **Per-Secret Data Encryption Key (DEK) — Random 256-bit AES Key**
   - Each secret receives a random DEK (or versioned DEK) wrapped by the VMK via AES-256-GCM.
   - Secret payload (`value`) is encrypted with the DEK using **AES-256-GCM** with:
     - Unique 96-bit random nonce per write (never reused).
     - **Associated Data (AAD)**: `secret_id || environment_id || version` so ciphertexts cannot be swapped across environments or secrets undetected.

5. **OS Keychain Integration**
   - Stores only device-bound secrets (e.g. cloud refresh token, optional biometric-gated unlock handle).
   - Linux: Freedesktop Secret Service (`libsecret`).
   - Windows: Windows Credential Manager.
   - Never stores the plaintext master password automatically without explicit OS biometric authentication policy.

6. **Memory Hygiene**
   - Key buffers use `zeroize::Zeroizing<[u8; 32]>` so key material is scrubbed on drop and on vault lock.
   - Auto-lock timer clears unlocked keys from `AppState` and notifies the frontend to clear revealed values from React/Zustand state.

---

## 2. Security Risks & Mitigations

| Risk | Severity | Mitigation |
|------|----------|------------|
| Plaintext leakage in logs / crash reports / console | Critical | Redact secrets in Rust `Debug` impls; never `console.log` secret payloads; structured audit logs store only IDs/actions/metadata. |
| Offline brute-force against stolen `devvault.db` | High | Argon2id (64 MiB, 3 iters) + strong master password guidance; in-app exponential lockout on repeated unlock failures. |
| Ciphertext swapping / tampering in DB or sync API | High | AES-256-GCM AEAD authentication tag + AAD binding `(secret_id, environment_id, version)`. |
| Nonce reuse under AES-GCM | Critical | Fresh 96-bit CSPRNG nonce generated in Rust on every encrypt operation. |
| Clipboard exposure after copying a secret | Medium | Native Rust clipboard manager with configurable auto-clear timer (e.g., 30s) that only clears if clipboard still matches the copied hash. |
| Accidental `.env` overwrite or world-readable permissions | High | Explicit confirmation dialog before overwrite; set `0600` POSIX permissions on Linux exported files. |
| Accidental production credential exposure | High | Visual production badges, explicit reveal confirmation on `production` environments, separate RBAC policies. |
| Revoked team member with offline SQLite copy | High | Document clearly that revocation stops *future* sync/API access and triggers a recommended secret rotation list for affected environments. |
| Compromised WebView / XSS via Tauri IPC | High | Tauri 2 strict Content Security Policy (CSP), least-privilege `capabilities/default.json`, disable arbitrary shell/fs access from JS, sanitize rendered strings. |
| Forged auto-updates | High | Signed Tauri updater artifacts verified with pinned public key before installation. |
