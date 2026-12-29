import { create } from "zustand";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";

export const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", shortcut: "1", group: "overview" },
  { id: "projects", label: "Projects", shortcut: "2", group: "workspace" },
  { id: "servers", label: "Server Manager", shortcut: "3", group: "workspace" },
  { id: "terminal", label: "SSH Terminal", shortcut: "4", group: "workspace" },
  { id: "files", label: "File Manager", shortcut: "5", group: "workspace" },
  { id: "secrets", label: "Credentials Vault", shortcut: "6", group: "data" },
  { id: "databases", label: "Database Connections", shortcut: "7", group: "data" },
  { id: "settings", label: "Settings", shortcut: "8", group: "config" },
];

export const useAppStore = create((set, get) => ({
  activeView: "dashboard",
  sidebarCollapsed: false,
  theme: "dark",
  isDesktopRuntime: isTauriRuntime(),
  isLoading: true,
  error: null,

  // Active SSH session tracking for the status bar (populated in Phases 3-4)
  activeServerName: null,
  activeSessionCount: 0,
  syncStatus: "offline",
  pendingConnectServerId: null,

  requestConnectServer: (serverId) =>
    set({ pendingConnectServerId: serverId, activeView: "terminal" }),
  clearPendingConnect: () => set({ pendingConnectServerId: null }),

  systemInfo: null,
  vaultStatus: null,
  dashboard: {
    project_count: 0,
    server_count: 0,
    connected_server_count: 0,
    disconnected_server_count: 0,
    database_count: 0,
    secret_count: 0,
    environment_count: 0,
    expiring_count: 0,
    recent_activity: [],
    recent_connections: [],
    recent_projects: [],
    recent_credentials: [],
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
