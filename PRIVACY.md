# Privacy Policy – DevVault

**Effective Date:** December 29, 2026

DevVault is a **local-first, offline desktop application**.

- **No Telemetry or Tracking:** DevVault does not collect analytics, usage metrics, crash reports, or personal information.
- **No Cloud Storage (by default):** Your master password, credentials, SSH keys, server configurations, database profiles, and audit logs remain strictly on your device inside the local SQLite database (`devvault.db`).
- **Encryption at Rest:** Sensitive values are encrypted locally using **Argon2id** key derivation and **AES-256-GCM** authenticated encryption. Your master password is never stored.
- **Direct Connections Only:** SSH, SCP, and database connections are made directly from your machine to the hosts you explicitly configure.
- **Contact:** For privacy questions or security reports, open an issue at https://github.com/Akshay12kavungal/DevVault.
