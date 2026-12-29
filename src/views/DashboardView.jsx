import React from "react";
import {
  FolderKanban,
  KeyRound,
  Layers,
  AlertTriangle,
  Activity,
  Database,
  ArrowRight,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const ROADMAP_PHASES = [
  { phase: "Phase 1", name: "Desktop Foundation", status: "done", desc: "Tauri 2, React, Vite, SQLite schema, desktop shell" },
  { phase: "Phase 2", name: "Local Secure Vault", status: "done", desc: "Argon2id, AES-256-GCM, master password, secret CRUD, auto-lock" },
  { phase: "Phase 3", name: "Projects & .env Manager", status: "active", desc: "Project/Environment CRUD, .env import/export, diff & filters" },
  { phase: "Phase 4", name: "Django Cloud Backend", status: "upcoming", desc: "DRF, PostgreSQL, JWT auth, orgs, RBAC, audit logs" },
  { phase: "Phase 5", name: "Encrypted Synchronization", status: "upcoming", desc: "Client-side E2E sync, conflicts, device revocation, backups" },
  { phase: "Phase 6", name: "GitHub & Security Alerts", status: "upcoming", desc: "OAuth, secret scanning, expiration alerts, rotation" },
  { phase: "Phase 7", name: "Production Release", status: "upcoming", desc: ".deb/.AppImage/.rpm & .exe/.msi installers, CI/CD, signing" },
];

export function DashboardView() {
  const { dashboard, systemInfo, vaultStatus, isDesktopRuntime, setActiveView } = useAppStore();

  const stats = [
    {
      label: "Projects",
      value: dashboard.project_count,
      icon: FolderKanban,
      hint: "Active local projects",
      action: () => setActiveView("projects"),
    },
    {
      label: "Secrets",
      value: dashboard.secret_count,
      icon: KeyRound,
      hint: "Encrypted credentials",
      action: () => setActiveView("secrets"),
    },
    {
      label: "Environments",
      value: dashboard.environment_count,
      icon: Layers,
      hint: "Dev / Test / Stage / Prod",
      action: () => setActiveView("environments"),
    },
    {
      label: "Expiring Soon",
      value: dashboard.expiring_count,
      icon: AlertTriangle,
      hint: "Due within 30 days",
      action: () => setActiveView("security"),
      highlight: dashboard.expiring_count > 0,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top welcome strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Welcome to DevVault
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Local-first encrypted secrets vault for individual developers and engineering teams.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setActiveView("settings")}>
            App Settings
          </Button>
          <Button size="sm" onClick={() => setActiveView("secrets")}>
            Open Secrets Vault
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <button
              key={stat.label}
              type="button"
              onClick={stat.action}
              className="group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            >
              <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-surface-elevated">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{stat.label}</span>
                    <div
                      className={
                        stat.highlight
                          ? "rounded-md bg-warning/15 p-1.5 text-warning"
                          : "rounded-md bg-surface-elevated p-1.5 text-muted-foreground group-hover:text-primary"
                      }
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tracking-tight">
                    {stat.value}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{stat.hint}</div>
                </CardContent>
              </Card>
            </button>
          );
        })}
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Recent activity */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>
                Local security audit events (no plaintext secret values are ever recorded)
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActiveView("audit")}>
              View all
            </Button>
          </CardHeader>
          <CardContent>
            {dashboard.recent_activity.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No audit events yet"
                description="Create or unlock your vault in Secrets Vault to start recording security events here with timestamp and outcome."
              />
            ) : (
              <ul className="divide-y divide-border">
                {dashboard.recent_activity.map((event) => (
                  <li key={event.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-foreground">{event.action}</span>
                      {event.detail && (
                        <span className="ml-2 text-muted-foreground">{event.detail}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant={event.result === "success" ? "success" : "destructive"}>
                        {event.result}
                      </Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatTimestamp(event.created_at)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* System / Vault status */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" />
              Local Runtime Diagnostics
            </CardTitle>
            <CardDescription>Verified directly from the Rust core via Tauri IPC</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Desktop IPC</span>
              <Badge variant={isDesktopRuntime ? "success" : "warning"}>
                {isDesktopRuntime ? "Connected" : "Preview Mode"}
              </Badge>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Platform</span>
              <span className="font-mono text-foreground">
                {systemInfo ? `${systemInfo.os} (${systemInfo.arch})` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">SQLite Schema</span>
              <span className="font-mono text-foreground">
                v{systemInfo?.schema_version ?? "—"} (WAL)
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Target Cipher</span>
              <span className="font-mono text-foreground">
                {vaultStatus?.encryption_algorithm?.toUpperCase() ?? "AES-256-GCM"}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Target KDF</span>
              <span className="font-mono text-foreground">
                {vaultStatus?.kdf_algorithm ?? "argon2id"}
              </span>
            </div>
            <div className="space-y-1 pt-1">
              <div className="text-muted-foreground flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" />
                Database Path
              </div>
              <div className="break-all rounded-md border border-border bg-surface-elevated p-2 font-mono text-[11px] text-muted-foreground">
                {systemInfo?.db_path ?? "Available when launched via `npm run tauri:dev`"}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Implementation roadmap */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Development Roadmap
          </CardTitle>
          <CardDescription>
            DevVault is built incrementally so every security layer is tested before moving forward.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
            {ROADMAP_PHASES.map((item) => (
              <div
                key={item.phase}
                className={
                  item.status === "active"
                    ? "rounded-md border border-primary/40 bg-accent/50 p-3"
                    : "rounded-md border border-border bg-surface-elevated/60 p-3"
                }
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    {item.phase}
                  </span>
                  <Badge
                    variant={
                      item.status === "done"
                        ? "success"
                        : item.status === "active"
                        ? "primary"
                        : "default"
                    }
                  >
                    {item.status === "done"
                      ? "Done"
                      : item.status === "active"
                      ? "Current"
                      : "Planned"}
                  </Badge>
                </div>
                <div className="mt-1.5 text-xs font-semibold text-foreground">{item.name}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
