import React from "react";
import { Sun, Moon, RefreshCw, Lock } from "lucide-react";
import { NAV_ITEMS, useAppStore } from "@/store/useAppStore";
import { tauriApi } from "@/lib/tauri";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

export function Topbar() {
  const {
    activeView,
    theme,
    updateSetting,
    refreshDashboard,
    vaultStatus,
    isDesktopRuntime,
  } = useAppStore();

  const currentNav = NAV_ITEMS.find((i) => i.id === activeView);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-surface px-5 select-none">
      <div className="flex items-center gap-3 min-w-0">
        <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
          {currentNav?.label || "DevVault"}
        </h1>
        <Badge variant="primary" className="hidden sm:inline-flex">
          Phase 1 · Offline Desktop Core
        </Badge>
      </div>

      <div className="flex items-center gap-2">
        {vaultStatus?.is_unlocked && isDesktopRuntime ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await tauriApi.lockVault();
              await refreshDashboard();
            }}
            title="Lock DevVault and return to login screen"
          >
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="hidden sm:inline">Lock</span>
          </Button>
        ) : (
          <Badge variant="warning">
            <Lock className="h-3 w-3" />
            {vaultStatus?.is_initialized ? "Locked" : "Setup Required"}
          </Badge>
        )}

        {isDesktopRuntime && (
          <Button
            variant="ghost"
            size="icon"
            onClick={refreshDashboard}
            title="Refresh local status"
            aria-label="Refresh local status"
          >
            <RefreshCw className="h-4 w-4 text-muted-foreground" />
          </Button>
        )}

        <Button
          variant="ghost"
          size="icon"
          onClick={() => updateSetting("theme", theme === "dark" ? "light" : "dark")}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          aria-label="Toggle color theme"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4 text-muted-foreground" />
          ) : (
            <Moon className="h-4 w-4 text-muted-foreground" />
          )}
        </Button>
      </div>
    </header>
  );
}
