import React from "react";
import { Sun, Moon, Clock, ClipboardList, Database } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

const LOCK_OPTIONS = [
  { label: "5 minutes", value: "5" },
  { label: "15 minutes", value: "15" },
  { label: "30 minutes", value: "30" },
  { label: "1 hour", value: "60" },
];

const CLIPBOARD_OPTIONS = [
  { label: "15 seconds", value: "15" },
  { label: "30 seconds", value: "30" },
  { label: "60 seconds", value: "60" },
  { label: "120 seconds", value: "120" },
];

export function SettingsView() {
  const { theme, settings, updateSetting, systemInfo, isDesktopRuntime } = useAppStore();

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Application Settings</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Non-sensitive preferences stored locally in SQLite (`app_settings` table).
        </p>
      </div>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Choose between dark and light desktop themes.</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-3">
          <Button
            variant={theme === "dark" ? "default" : "secondary"}
            size="sm"
            onClick={() => updateSetting("theme", "dark")}
          >
            <Moon className="h-4 w-4" />
            Dark Mode
          </Button>
          <Button
            variant={theme === "light" ? "default" : "secondary"}
            size="sm"
            onClick={() => updateSetting("theme", "light")}
          >
            <Sun className="h-4 w-4" />
            Light Mode
          </Button>
        </CardContent>
      </Card>

      {/* Auto-lock & Clipboard preferences */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            Default Security Timers
          </CardTitle>
          <CardDescription>
            Preferences are persisted now; enforcement hooks activate in Phase 2 with the encrypted vault.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium">Auto-lock after inactivity</div>
              <div className="text-xs text-muted-foreground">
                Clears unlocked keys from Rust memory after idle duration.
              </div>
            </div>
            <select
              value={settings.auto_lock_minutes}
              onChange={(e) => updateSetting("auto_lock_minutes", e.target.value)}
              className="h-9 rounded-md border border-input bg-surface-elevated px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {LOCK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <ClipboardList className="h-3.5 w-3.5 text-muted-foreground" />
                Clipboard auto-clear
              </div>
              <div className="text-xs text-muted-foreground">
                Wipes copied secrets from OS clipboard automatically.
              </div>
            </div>
            <select
              value={settings.clipboard_clear_seconds}
              onChange={(e) => updateSetting("clipboard_clear_seconds", e.target.value)}
              className="h-9 rounded-md border border-input bg-surface-elevated px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {CLIPBOARD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Storage metadata */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            Local Storage
          </CardTitle>
          <CardDescription>SQLite database location inside the OS app data directory.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Persistence Status</span>
            <Badge variant={isDesktopRuntime ? "success" : "warning"}>
              {isDesktopRuntime ? "Active (SQLite WAL)" : "Not Connected"}
            </Badge>
          </div>
          <div className="break-all rounded-md border border-border bg-surface-elevated p-2.5 font-mono text-[11px] text-muted-foreground">
            {systemInfo?.db_path ?? "Connect via `npm run tauri:dev` to inspect database path."}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
