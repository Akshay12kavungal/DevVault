import React from "react";
import { Database, Shield, Monitor } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";

export function StatusBar() {
  const { systemInfo, isDesktopRuntime } = useAppStore();

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-surface-elevated px-3 text-[11px] text-muted-foreground select-none">
      <div className="flex items-center gap-4 min-w-0">
        <span className="inline-flex items-center gap-1.5">
          <Database className="h-3 w-3 text-primary" />
          {isDesktopRuntime ? (
            <span className="truncate font-mono">
              SQLite v{systemInfo?.schema_version ?? 1} · Ready
            </span>
          ) : (
            <span className="text-warning">Browser preview (no SQLite IPC)</span>
          )}
        </span>
        <span className="hidden md:inline-flex items-center gap-1.5">
          <Shield className="h-3 w-3" />
          <span>Local-first · Zero plaintext logging</span>
        </span>
      </div>

      <div className="flex items-center gap-3 font-mono">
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
