use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("Invalid input: {0}")]
    Validation(String),

    #[error("Vault is locked. Please unlock with your master password.")]
    VaultLocked,

    #[error("Vault is not initialized yet.")]
    VaultNotInitialized,

    #[error("Vault is already initialized.")]
    VaultAlreadyInitialized,

    #[error("Authentication failed. Invalid master password or tampered ciphertext.")]
    AuthenticationFailed,

    #[error("Cryptographic error: {0}")]
    Crypto(String),

    #[error("Clipboard error: {0}")]
    Clipboard(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("State lock error")]
    Lock,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
