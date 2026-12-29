import React, { useEffect } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { StatusBar } from "@/components/layout/StatusBar";
import { DashboardView } from "@/views/DashboardView";
import { ProjectsView } from "@/views/ProjectsView";
import { ServerManagerView } from "@/views/ServerManagerView";
import { SshTerminalView } from "@/views/SshTerminalView";
import { FileManagerView } from "@/views/FileManagerView";
import { SecretsVaultView } from "@/views/SecretsVaultView";
import { DatabaseConnectionsView } from "@/views/DatabaseConnectionsView";
import { SettingsView } from "@/views/SettingsView";
import { VaultGate } from "@/components/vault/VaultGate";
import { NAV_ITEMS, useAppStore } from "@/store/useAppStore";
import { tauriApi } from "@/lib/tauri";

export default function App() {
  const {
    activeView,
    setActiveView,
    toggleSidebar,
    bootstrap,
    refreshDashboard,
    isLoading,
    isDesktopRuntime,
    error,
    vaultStatus,
    settings,
  } = useAppStore();

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Auto-lock vault after configured inactivity period
  useEffect(() => {
    if (!vaultStatus?.is_unlocked) return;
    const minutes = Number(settings.auto_lock_minutes) || 15;
    let timer;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          await tauriApi.lockVault();
          await refreshDashboard();
        } catch {
          // Best-effort lock on idle
        }
      }, minutes * 60 * 1000);
    };

    const events = ["mousemove", "keydown", "mousedown", "touchstart"];
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [vaultStatus?.is_unlocked, settings.auto_lock_minutes, refreshDashboard]);

  // Keyboard navigation shortcuts (Ctrl/Cmd+1..8 for views, Ctrl/Cmd+B to toggle sidebar)
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      const matched = NAV_ITEMS.find((item) => item.shortcut === event.key);
      if (matched) {
        event.preventDefault();
        setActiveView(matched.id);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setActiveView, toggleSidebar]);

  const renderView = () => {
    if (activeView === "dashboard") return <DashboardView />;
    if (activeView === "projects") return <ProjectsView />;
    if (activeView === "servers") return <ServerManagerView />;
    if (activeView === "terminal") return <SshTerminalView />;
    if (activeView === "files") return <FileManagerView />;
    if (activeView === "secrets") return <SecretsVaultView />;
    if (activeView === "databases") return <DatabaseConnectionsView />;
    if (activeView === "settings") return <SettingsView />;
    return <DashboardView />;
  };

  if (isLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Initializing DevVault local runtime...</span>
        </div>
      </div>
    );
  }

  // First-step master password authentication gate before entering the app.
  if (isDesktopRuntime && !vaultStatus?.is_unlocked) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-background px-4 text-foreground">
        <div className="w-full max-w-md">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="leading-relaxed">{error}</div>
            </div>
          )}
          <VaultGate />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />

        <main className="flex-1 overflow-y-auto p-6">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="leading-relaxed">{error}</div>
            </div>
          )}
          {renderView()}
        </main>

        <StatusBar />
      </div>
    </div>
  );
}
