pub mod audit;
pub mod commands;
pub mod crypto;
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
            commands::vault::create_vault,
            commands::vault::unlock_vault,
            commands::vault::lock_vault,
            commands::vault::change_master_password,
            commands::secrets::list_projects_and_envs,
            commands::secrets::list_secrets,
            commands::secrets::create_secret,
            commands::secrets::update_secret,
            commands::secrets::reveal_secret,
            commands::secrets::copy_secret,
            commands::secrets::delete_secret,
            commands::secrets::get_secret_versions,
            commands::secrets::list_audit_logs,
            commands::projects::list_projects,
            commands::projects::create_project,
            commands::projects::update_project,
            commands::projects::toggle_archive_project,
            commands::projects::delete_project,
            commands::projects::list_environments,
            commands::projects::create_environment,
            commands::projects::update_environment,
            commands::projects::delete_environment,
            commands::team::list_organizations,
            commands::team::create_organization,
            commands::team::delete_organization,
            commands::team::list_team_members,
            commands::team::list_invitations,
            commands::team::invite_member,
            commands::team::accept_invitation,
            commands::team::revoke_invitation,
            commands::team::update_member_role,
            commands::team::toggle_member_status,
            commands::github::list_security_findings,
            commands::github::scan_local_path,
            commands::github::update_finding_status,
            commands::github::clear_resolved_findings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevVault desktop application");
}
