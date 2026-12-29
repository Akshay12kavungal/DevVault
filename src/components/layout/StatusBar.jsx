import React from "react";
import { Lock, Server, Wifi, WifiOff, Monitor, CloudOff } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";

export function StatusBar() {
  const {
    systemInfo,
    isDesktopRuntime,
    vaultStatus,
    activeServerName,
    activeSessionCount,
    syncStatus,
  } = useAppStore();

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-surface-elevated px-3 text-[11px] text-muted-foreground select-none">
      <div className="flex items-center gap-4 min-w-0">
        {/* Vault status */}
        <span className="inline-flex items-center gap-1.5">
          <Lock className={`h-3 w-3 ${vaultStatus?.is_unlocked ? "text-success" : "text-warning"}`} />
          <span className="truncate font-mono">
            {!isDesktopRuntime
              ? "Preview mode (no IPC)"
              : vaultStatus?.is_initialized
              ? vaultStatus.is_unlocked
                ? "Vault unlocked"
                : "Vault locked"
              : "Vault uninitialized"}
          </span>
        </span>

        {/* SSH connection status */}
        <span className="hidden sm:inline-flex items-center gap-1.5">
          {activeSessionCount > 0 ? (
            <Wifi className="h-3 w-3 text-success" />
          ) : (
            <WifiOff className="h-3 w-3 text-muted-foreground" />
          )}
          <span className="font-mono">
            SSH: {activeSessionCount > 0 ? `${activeSessionCount} active` : "disconnected"}
          </span>
        </span>

        {/* Active server */}
        <span className="hidden md:inline-flex items-center gap-1.5">
          <Server className="h-3 w-3" />
          <span className="truncate font-mono">
            {activeServerName ? activeServerName : "No active server"}
          </span>
        </span>
      </div>

      <div className="flex items-center gap-3 font-mono">
        <span className="hidden lg:inline-flex items-center gap-1">
          <CloudOff className="h-3 w-3" />
          {syncStatus === "offline" ? "Local / Offline" : syncStatus}
        </span>
        {systemInfo && (
          <span className="hidden sm:inline-flex items-center gap-1">
            <Monitor className="h-3 w-3" />
            {systemInfo.os}/{systemInfo.arch}
          </span>
        )}
        <span>v{systemInfo?.app_version ?? "0.1.0"}</span>
      </div>
    </footer>
  );
}
