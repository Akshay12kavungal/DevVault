use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct AppState {
    pub db_path: PathBuf,
    pub db: Mutex<Connection>,
    pub is_unlocked: Mutex<bool>,
}

impl AppState {
    pub fn new(db_path: PathBuf, conn: Connection) -> Self {
        Self {
            db_path,
            db: Mutex::new(conn),
            is_unlocked: Mutex::new(false),
        }
    }
}
