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
  getSystemInfo: () => callCommand("get_system_info"),
  getVaultStatus: () => callCommand("get_vault_status"),
  getDashboardSummary: () => callCommand("get_dashboard_summary"),
  getAppSettings: () => callCommand("get_app_settings"),
  setAppSetting: (key, value) => callCommand("set_app_setting", { key, value }),
};
