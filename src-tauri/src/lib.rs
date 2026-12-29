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
            commands::terminal::cleanup_stale_temp_files();
            app.manage(std::sync::Arc::new(
                commands::terminal::TerminalManager::default(),
            ));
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
            commands::servers::list_server_groups,
            commands::servers::create_server_group,
            commands::servers::delete_server_group,
            commands::servers::list_server_credential_options,
            commands::servers::list_servers,
            commands::servers::create_server,
            commands::servers::update_server,
            commands::servers::delete_server,
            commands::servers::test_server_connection,
            commands::servers::disconnect_server,
            commands::servers::preview_openssh_config,
            commands::servers::preview_server_host_key,
            commands::servers::trust_server_host_key,
            commands::servers::list_known_hosts,
            commands::servers::remove_known_host,
            commands::terminal::start_terminal_session,
            commands::terminal::send_terminal_input,
            commands::terminal::resize_terminal_session,
            commands::terminal::close_terminal_session,
            commands::terminal::run_ssh_command_once,
            commands::databases::list_database_connections,
            commands::databases::create_database_connection,
            commands::databases::update_database_connection,
            commands::databases::delete_database_connection,
            commands::databases::test_database_connection,
            commands::databases::list_database_tables,
            commands::databases::run_database_query,
            commands::files::list_local_dir,
            commands::files::create_local_dir,
            commands::files::rename_local_entry,
            commands::files::delete_local_entry,
            commands::files::read_local_text_file,
            commands::files::write_local_text_file,
            commands::files::list_remote_dir,
            commands::files::upload_file_scp,
            commands::files::download_file_scp,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevVault desktop application");
}
