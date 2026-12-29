import { create } from "zustand";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";

export const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", shortcut: "1", group: "core" },
  { id: "projects", label: "Projects", shortcut: "2", group: "core" },
  { id: "secrets", label: "Secrets Vault", shortcut: "3", group: "core" },
  { id: "environments", label: "Environments", shortcut: "4", group: "core" },
  { id: "team", label: "Team Management", shortcut: "5", group: "org" },
  { id: "github", label: "GitHub Security", shortcut: "6", group: "security" },
  { id: "audit", label: "Access History", shortcut: "7", group: "security" },
  { id: "security", label: "Security Settings", shortcut: "8", group: "settings" },
  { id: "settings", label: "Application Settings", shortcut: "9", group: "settings" },
];

export const useAppStore = create((set, get) => ({
  activeView: "dashboard",
  sidebarCollapsed: false,
  theme: "dark",
  isDesktopRuntime: isTauriRuntime(),
  isLoading: true,
  error: null,

  systemInfo: null,
  vaultStatus: null,
  dashboard: {
    project_count: 0,
    secret_count: 0,
    environment_count: 0,
    expiring_count: 0,
    recent_activity: [],
  },
  settings: {
    theme: "dark",
    auto_lock_minutes: "15",
    clipboard_clear_seconds: "30",
  },

  setActiveView: (viewId) => set({ activeView: viewId }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  applyTheme: (theme) => {
    const next = theme === "light" ? "light" : "dark";
    const root = document.documentElement;
    if (next === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    set({ theme: next });
  },

  bootstrap: async () => {
    set({ isLoading: true, error: null });
    if (!isTauriRuntime()) {
      set({
        isDesktopRuntime: false,
        isLoading: false,
        error:
          "Running outside Tauri desktop runtime. Start the native window with `npm run tauri:dev` to connect to the local SQLite vault.",
      });
      return;
    }

    try {
      const [systemInfo, vaultStatus, dashboard, settings] = await Promise.all([
        tauriApi.getSystemInfo(),
        tauriApi.getVaultStatus(),
        tauriApi.getDashboardSummary(),
        tauriApi.getAppSettings(),
      ]);

      const theme = settings.theme === "light" ? "light" : "dark";
      get().applyTheme(theme);

      set({
        systemInfo,
        vaultStatus,
        dashboard,
        settings: { ...get().settings, ...settings },
        isDesktopRuntime: true,
        isLoading: false,
      });
    } catch (err) {
      set({
        error: typeof err === "string" ? err : err?.message || "Failed to initialize desktop state.",
        isLoading: false,
      });
    }
  },

  refreshDashboard: async () => {
    if (!isTauriRuntime()) return;
    try {
      const [vaultStatus, dashboard] = await Promise.all([
        tauriApi.getVaultStatus(),
        tauriApi.getDashboardSummary(),
      ]);
      set({ vaultStatus, dashboard });
    } catch (err) {
      set({ error: typeof err === "string" ? err : err?.message || "Failed to refresh vault data." });
    }
  },

  updateSetting: async (key, value) => {
    const prev = get().settings;
    set({ settings: { ...prev, [key]: String(value) } });
    if (key === "theme") {
      get().applyTheme(value);
    }

    if (!isTauriRuntime()) return;
    try {
      await tauriApi.setAppSetting(key, String(value));
    } catch (err) {
      set({
        settings: prev,
        error: typeof err === "string" ? err : err?.message || "Failed to persist setting.",
      });
    }
  },
}));
