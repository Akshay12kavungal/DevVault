import React from "react";
import {
  LayoutDashboard,
  FolderKanban,
  Server,
  TerminalSquare,
  FolderOpen,
  KeyRound,
  Database,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, useAppStore } from "@/store/useAppStore";

const ICON_MAP = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  servers: Server,
  terminal: TerminalSquare,
  files: FolderOpen,
  secrets: KeyRound,
  databases: Database,
  settings: Settings,
};

const GROUPS = [
  { id: "overview", label: "Overview" },
  { id: "workspace", label: "Infrastructure" },
  { id: "data", label: "Vault & Data" },
  { id: "config", label: "System" },
];

export function Sidebar() {
  const { activeView, setActiveView, sidebarCollapsed, toggleSidebar, vaultStatus } =
    useAppStore();

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 select-none",
        sidebarCollapsed ? "w-[60px]" : "w-[236px]"
      )}
    >
      {/* Brand header */}
      <div className="flex h-12 items-center justify-between border-b border-border px-3">
        <button
          type="button"
          onClick={() => setActiveView("dashboard")}
          className="flex items-center gap-2.5 overflow-hidden text-left focus:outline-none"
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary ring-1 ring-primary/30">
            <ShieldCheck className="h-4 w-4" />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-none tracking-tight">
                DevVault
              </div>
              <div className="mt-1 truncate text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Vault &amp; Servers
              </div>
            </div>
          )}
        </button>

        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={toggleSidebar}
            title="Collapse sidebar (Ctrl+B)"
            className="rounded-md p-1 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4" aria-label="Main Navigation">
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group.id);
          return (
            <div key={group.id}>
              {!sidebarCollapsed && (
                <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </div>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = ICON_MAP[item.id];
                  const isActive = activeView === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setActiveView(item.id)}
                        title={sidebarCollapsed ? item.label : undefined}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                          "group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors",
                          isActive
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
                          sidebarCollapsed && "justify-center px-0"
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                          )}
                        />
                        {!sidebarCollapsed && (
                          <>
                            <span className="flex-1 truncate text-left">{item.label}</span>
                            <span className="font-mono text-[10px] text-muted-foreground/60 opacity-0 group-hover:opacity-100 transition-opacity">
                              ⌃{item.shortcut}
                            </span>
                          </>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Footer vault state */}
      <div className="border-t border-border p-2.5">
        {sidebarCollapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            title="Expand sidebar (Ctrl+B)"
            className="flex w-full items-center justify-center rounded-md py-1.5 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        ) : (
          <div className="flex items-center justify-between rounded-md border border-border bg-surface-elevated px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  vaultStatus?.is_unlocked ? "bg-success" : "bg-warning"
                )}
              />
              <div className="min-w-0">
                <div className="truncate text-xs font-medium leading-none">
                  {vaultStatus?.is_initialized
                    ? vaultStatus.is_unlocked
                      ? "Vault Unlocked"
                      : "Vault Locked"
                    : "Vault Not Set Up"}
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                  AES-256-GCM · Argon2id
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
