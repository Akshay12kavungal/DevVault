pub mod commands;
pub mod db;
pub mod error;
pub mod state;

use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve OS application data directory");

            std::fs::create_dir_all(&app_data_dir)
                .expect("Failed to create DevVault application data directory");

            let db_path = app_data_dir.join("devvault.db");
            let conn = db::initialize(&db_path)
                .expect("Failed to initialize local SQLite vault database");

            app.manage(AppState::new(db_path, conn));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_system_info,
            commands::system::get_vault_status,
            commands::system::get_dashboard_summary,
            commands::system::get_app_settings,
            commands::system::set_app_setting,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevVault desktop application");
}
