import React, { useEffect } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { StatusBar } from "@/components/layout/StatusBar";
import { DashboardView } from "@/views/DashboardView";
import { SettingsView } from "@/views/SettingsView";
import { ModuleView } from "@/views/ModuleView";
import { NAV_ITEMS, useAppStore } from "@/store/useAppStore";

export default function App() {
  const { activeView, setActiveView, toggleSidebar, bootstrap, isLoading, error } =
    useAppStore();

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Keyboard navigation shortcuts (Ctrl+1..9 for views, Ctrl+B to toggle sidebar)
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
    if (isLoading) {
      return (
        <div className="flex h-full items-center justify-center">
          <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Initializing DevVault local runtime...</span>
          </div>
        </div>
      );
    }

    if (activeView === "dashboard") return <DashboardView />;
    if (activeView === "settings") return <SettingsView />;
    return <ModuleView viewId={activeView} />;
  };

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
