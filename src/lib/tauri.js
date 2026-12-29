import { invoke } from "@tauri-apps/api/core";

export function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function callCommand(command, args = {}) {
  if (!isTauriRuntime()) {
    throw new Error(
      "DevVault desktop runtime (Tauri) not detected. Launch this app with `npm run tauri:dev`."
    );
  }
  return invoke(command, args);
}

export const tauriApi = {
  // System & Settings
  getSystemInfo: () => callCommand("get_system_info"),
  getVaultStatus: () => callCommand("get_vault_status"),
  getDashboardSummary: () => callCommand("get_dashboard_summary"),
  getAppSettings: () => callCommand("get_app_settings"),
  setAppSetting: (key, value) => callCommand("set_app_setting", { key, value }),

  // Vault Auth
  createVault: (masterPassword) => callCommand("create_vault", { masterPassword }),
  unlockVault: (masterPassword) => callCommand("unlock_vault", { masterPassword }),
  lockVault: () => callCommand("lock_vault"),
  changeMasterPassword: (currentPassword, newPassword) =>
    callCommand("change_master_password", { currentPassword, newPassword }),

  // Projects & Environments
  listProjects: (includeArchived = true) =>
    callCommand("list_projects", { includeArchived }),
  createProject: (input) => callCommand("create_project", { input }),
  updateProject: (input) => callCommand("update_project", { input }),
  toggleArchiveProject: (id) => callCommand("toggle_archive_project", { id }),
  deleteProject: (id) => callCommand("delete_project", { id }),
  listEnvironments: (projectId = null) =>
    callCommand("list_environments", { projectId }),
  createEnvironment: (input) => callCommand("create_environment", { input }),
  updateEnvironment: (input) => callCommand("update_environment", { input }),
  deleteEnvironment: (id) => callCommand("delete_environment", { id }),

  // Team Management (local SQLite records; cloud sync added in Phases 4-5)
  listOrganizations: () => callCommand("list_organizations"),
  createOrganization: (input) => callCommand("create_organization", { input }),
  deleteOrganization: (id) => callCommand("delete_organization", { id }),
  listTeamMembers: (organizationId) =>
    callCommand("list_team_members", { organizationId }),
  listInvitations: (organizationId) =>
    callCommand("list_invitations", { organizationId }),
  inviteMember: (input) => callCommand("invite_member", { input }),
  acceptInvitation: (invitationId) =>
    callCommand("accept_invitation", { invitationId }),
  revokeInvitation: (invitationId) =>
    callCommand("revoke_invitation", { invitationId }),
  updateMemberRole: (memberId, role) =>
    callCommand("update_member_role", { memberId, role }),
  toggleMemberStatus: (memberId) =>
    callCommand("toggle_member_status", { memberId }),

  // GitHub Security / Local Secret Scanner
  listSecurityFindings: () => callCommand("list_security_findings"),
  scanLocalPath: (targetPath) => callCommand("scan_local_path", { targetPath }),
  updateFindingStatus: (id, status) =>
    callCommand("update_finding_status", { id, status }),
  clearResolvedFindings: () => callCommand("clear_resolved_findings"),

  // Projects / Envs / Secrets / Audit
  listProjectsAndEnvs: () => callCommand("list_projects_and_envs"),
  listSecrets: (environmentId = null) =>
    callCommand("list_secrets", { environmentId }),
  createSecret: (input) => callCommand("create_secret", { input }),
  updateSecret: (input) => callCommand("update_secret", { input }),
  revealSecret: (id) => callCommand("reveal_secret", { id }),
  copySecret: (id, clearAfterSeconds = null) =>
    callCommand("copy_secret", { id, clearAfterSeconds }),
  deleteSecret: (id) => callCommand("delete_secret", { id }),
  getSecretVersions: (secretId) => callCommand("get_secret_versions", { secretId }),
  listAuditLogs: (limit = 100) => callCommand("list_audit_logs", { limit }),
};
