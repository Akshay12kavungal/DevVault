import React from "react";
import { Sun, Moon, RefreshCw, Lock } from "lucide-react";
import { NAV_ITEMS, useAppStore } from "@/store/useAppStore";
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
          Local Edition · All 9 Views Live
        </Badge>
      </div>

      <div className="flex items-center gap-2">
        <Badge variant={vaultStatus?.is_unlocked ? "success" : "warning"}>
          <Lock className="h-3 w-3" />
          {vaultStatus?.is_initialized
            ? vaultStatus.is_unlocked
              ? "Unlocked"
              : "Locked"
            : "Local Only"}
        </Badge>

        {isDesktopRuntime && (
          <Button
            variant="ghost"
            size="icon"
            onClick={refreshDashboard}
            title="Refresh local vault status"
            aria-label="Refresh local vault status"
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
