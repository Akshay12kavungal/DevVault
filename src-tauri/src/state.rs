use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use zeroize::Zeroizing;

pub struct AppState {
    pub db_path: PathBuf,
    pub db: Mutex<Connection>,
    /// Unlocked Vault Master Key (VMK). Cleared and dropped on lock via `Zeroizing`.
    pub vmk: Mutex<Option<Zeroizing<[u8; 32]>>>,
    /// SHA-256 hash of last copied secret so clipboard auto-clear only wipes if unchanged.
    pub last_copied_hash: Mutex<Option<Vec<u8>>>,
}

impl AppState {
    pub fn new(db_path: PathBuf, conn: Connection) -> Self {
        Self {
            db_path,
            db: Mutex::new(conn),
            vmk: Mutex::new(None),
            last_copied_hash: Mutex::new(None),
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.vmk.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn require_vmk(&self) -> Result<Zeroizing<[u8; 32]>, crate::error::AppError> {
        let guard = self.vmk.lock().map_err(|_| crate::error::AppError::Lock)?;
        match guard.as_ref() {
            Some(key) => Ok(Zeroizing::new(**key)),
            None => Err(crate::error::AppError::VaultLocked),
        }
    }
}
