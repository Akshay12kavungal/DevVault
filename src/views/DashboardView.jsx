import React from "react";
import {
  FolderKanban,
  Server,
  Wifi,
  WifiOff,
  TerminalSquare,
  KeyRound,
  Plus,
  Activity,
  Cpu,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const ROADMAP_PHASES = [
  { phase: "Phase 1", name: "Desktop Foundation", status: "done", desc: "Tauri 2, React, Vite, SQLite v2 schema, 8-module shell" },
  { phase: "Phase 2", name: "Secure Credential Vault", status: "active", desc: "Argon2id, AES-256-GCM, OS keychain, SSH key storage" },
  { phase: "Phase 3", name: "Server Manager", status: "upcoming", desc: "Linux VMs, SSH auth, groups, host-key verify, health stats" },
  { phase: "Phase 4", name: "SSH Terminal", status: "upcoming", desc: "Real Rust PTY shell, tabs, split views, resize, reconnect" },
  { phase: "Phase 5", name: "Remote File Manager", status: "upcoming", desc: "Dual-pane SFTP, upload/download, progress, text editor" },
  { phase: "Phase 6", name: "Databases & .env", status: "upcoming", desc: "PostgreSQL, MySQL, Redis, SQL editor, .env diff" },
  { phase: "Phase 7", name: "Django Sync Backend", status: "upcoming", desc: "Optional DRF API, encrypted backups & device mgmt" },
  { phase: "Phase 8", name: "Production Release", status: "upcoming", desc: ".deb/.AppImage/.rpm, .exe/.msi, .dmg/.app, CI & signing" },
];

export function DashboardView() {
  const { dashboard, systemInfo, vaultStatus, isDesktopRuntime, setActiveView } = useAppStore();

  const stats = [
    {
      label: "Total Projects",
      value: dashboard.project_count ?? 0,
      icon: FolderKanban,
      hint: "Active local projects",
      action: () => setActiveView("projects"),
    },
    {
      label: "Configured Servers",
      value: dashboard.server_count ?? 0,
      icon: Server,
      hint: "Registered Linux VMs & hosts",
      action: () => setActiveView("servers"),
    },
    {
      label: "Connected Servers",
      value: dashboard.connected_server_count ?? 0,
      icon: Wifi,
      hint: "Active SSH sessions",
      action: () => setActiveView("terminal"),
      tone: "success",
    },
    {
      label: "Disconnected Servers",
      value: dashboard.disconnected_server_count ?? 0,
      icon: WifiOff,
      hint: "Offline or idle hosts",
      action: () => setActiveView("servers"),
    },
  ];

  const quickActions = [
    { label: "Add New Server", icon: Plus, view: "servers" },
    { label: "Connect to Server", icon: Wifi, view: "servers" },
    { label: "Open Terminal", icon: TerminalSquare, view: "terminal" },
    { label: "Create Project", icon: FolderKanban, view: "projects" },
    { label: "Add SSH Key", icon: KeyRound, view: "secrets" },
    { label: "Add Credential", icon: ShieldCheck, view: "secrets" },
  ];

  const recentConnections = dashboard.recent_connections ?? [];
  const recentProjects = dashboard.recent_projects ?? [];
  const recentCredentials = dashboard.recent_credentials ?? [];

  return (
    <div className="space-y-6">
      {/* Header strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Developer Vault &amp; Server Manager
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Manage projects, SSH servers, credentials, and development environments locally from one desktop app.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setActiveView("secrets")}>
            Open Vault
          </Button>
          <Button size="sm" onClick={() => setActiveView("servers")}>
            Server Manager
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <button
              key={stat.label}
              type="button"
              onClick={stat.action}
              className="group rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-surface-elevated">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{stat.label}</span>
                    <div
                      className={
                        stat.tone === "success" && stat.value > 0
                          ? "rounded-md bg-success/15 p-1.5 text-success"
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

      {/* Quick actions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Quick Actions</CardTitle>
          <CardDescription>Jump directly to everyday developer workflows</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {quickActions.map((qa) => {
              const Icon = qa.icon;
              return (
                <button
                  key={qa.label}
                  type="button"
                  onClick={() => setActiveView(qa.view)}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 py-3 text-center text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-surface-hover"
                >
                  <Icon className="h-4 w-4 text-primary" />
                  <span className="leading-tight">{qa.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Middle grid: Recent SSH Connections & Server Health Overview */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent SSH Connections</CardTitle>
              <CardDescription>History of remote VM connections recorded in local SQLite</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActiveView("servers")}>
              Servers
            </Button>
          </CardHeader>
          <CardContent>
            {recentConnections.length === 0 ? (
              <EmptyState
                icon={TerminalSquare}
                title="No SSH connections yet"
                description="Server registration and real interactive SSH sessions will arrive in Phases 3 and 4."
              />
            ) : (
              <ul className="divide-y divide-border">
                {recentConnections.map((conn) => (
                  <li key={conn.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{conn.server_name}</span>
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">{conn.host}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant={conn.status === "connected" ? "success" : "default"}>
                        {conn.status}
                      </Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatTimestamp(conn.started_at)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-primary" />
              Server Health &amp; Runtime
            </CardTitle>
            <CardDescription>CPU, RAM, disk &amp; uptime display when connected (Phase 3)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Desktop IPC</span>
              <Badge variant={isDesktopRuntime ? "success" : "warning"}>
                {isDesktopRuntime ? "Connected" : "Preview"}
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
              <span className="text-muted-foreground">Vault Cipher</span>
              <span className="font-mono text-foreground">
                {vaultStatus?.encryption_algorithm?.toUpperCase() ?? "AES-256-GCM"}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-muted-foreground">Databases Saved</span>
              <span className="font-mono text-foreground">{dashboard.database_count ?? 0}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Vault Credentials</span>
              <span className="font-mono text-foreground">{dashboard.secret_count ?? 0}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recently accessed projects & credentials */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recently Accessed Projects</CardTitle>
              <CardDescription>Projects grouping servers, credentials, and databases</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActiveView("projects")}>
              View all
            </Button>
          </CardHeader>
          <CardContent>
            {recentProjects.length === 0 ? (
              <EmptyState
                icon={FolderKanban}
                title="No projects created"
                description="Create a project (e.g., HRMS, AVLS, AI Application) to organize your servers and credentials."
              />
            ) : (
              <ul className="divide-y divide-border">
                {recentProjects.map((project) => (
                  <li key={project.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-foreground">{project.name}</div>
                      {project.repo_url && (
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {project.repo_url}
                        </div>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {formatTimestamp(project.updated_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recently Used Credentials</CardTitle>
              <CardDescription>Metadata only — values remain encrypted at rest</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActiveView("secrets")}>
              Open vault
            </Button>
          </CardHeader>
          <CardContent>
            {recentCredentials.length === 0 ? (
              <EmptyState
                icon={KeyRound}
                title="No credentials saved"
                description="Store SSH keys, passwords, API keys, and tokens securely inside the Credentials Vault."
              />
            ) : (
              <ul className="divide-y divide-border">
                {recentCredentials.map((cred) => (
                  <li key={cred.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{cred.name}</span>
                      <Badge variant="default" className="ml-2">
                        {cred.secret_type}
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {formatTimestamp(cred.updated_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Development roadmap */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Development Roadmap
          </CardTitle>
          <CardDescription>
            Each phase is built and verified before moving to the next.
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
                      ? "Next"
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
