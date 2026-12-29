import React from "react";
import {
  Server,
  TerminalSquare,
  FolderOpen,
  Database,
  ArrowLeft,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

const MODULE_META = {
  servers: {
    icon: Server,
    title: "Server Manager",
    targetPhase: "Phase 3",
    summary:
      "Register, group, and operate remote Linux servers and VMs with SSH key, passphrase, password, SSH agent, and OpenSSH config import.",
    plannedCapabilities: [
      "Add, edit, delete, and group servers by project, environment, client, or type",
      "Mandatory SSH host-key verification backed by local `known_hosts`",
      "Live CPU, RAM, disk usage, uptime, processes, network, and service status",
      "Explicit confirmations before service restarts or server reboots",
    ],
  },
  terminal: {
    icon: TerminalSquare,
    title: "SSH Terminal",
    targetPhase: "Phase 4",
    summary:
      "Real interactive SSH PTY shell powered by Rust—supporting Bash/Zsh and interactive tools like vim, nano, top, htop, journalctl, docker, systemctl, git, and python.",
    plannedCapabilities: [
      "Multiple simultaneous server tabs and split terminal views",
      "Full PTY resizing, scrollback history, search, copy/paste, and reconnect",
      "Distinct visual banner for production server sessions",
      "Never auto-executes pasted commands or logs credentials",
    ],
  },
  files: {
    icon: FolderOpen,
    title: "File Manager",
    targetPhase: "Phase 5",
    summary:
      "Integrated dual-pane SFTP file manager (local filesystem on the left, remote server on the right) reusing active SSH sessions.",
    plannedCapabilities: [
      "Browse directories, create folders, rename, and delete with confirmation",
      "Upload/download files with progress tracking and cancel support",
      "Edit remote text files while respecting remote filesystem permissions",
      "Warn before overwriting production configuration files",
    ],
  },
  databases: {
    icon: Database,
    title: "Database Connections",
    targetPhase: "Phase 6",
    summary:
      "Centralized PostgreSQL, MySQL, and Redis connection manager with encrypted vault credentials and `.env` environment comparison.",
    plannedCapabilities: [
      "Save connection profiles linked to projects and environments",
      "Test connections, browse schemas/tables, and run read-only SQL queries",
      "Require explicit confirmation for data-modification queries",
      "Import/export `.env` files and compare Development vs Production variables",
    ],
  },
};

export function ModuleView({ viewId }) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const meta = MODULE_META[viewId];

  if (!meta) return null;
  const Icon = meta.icon;

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight">{meta.title}</h2>
            <Badge variant="default">Scheduled: {meta.targetPhase}</Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{meta.summary}</p>
        </div>
      </div>

      <EmptyState
        icon={Icon}
        title={`${meta.title} is scheduled for ${meta.targetPhase}`}
        description={`Phase 1 establishes the desktop shell and SQLite v2 schema (including servers, server_groups, known_hosts, connection_history, database_connections, and env_variables). No mock data is shown here.`}
        action={
          <Button variant="secondary" size="sm" onClick={() => setActiveView("dashboard")}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Planned {meta.targetPhase} Capabilities</CardTitle>
          <CardDescription>
            Underlying SQLite tables are already initialized in `src-tauri/src/db/mod.rs`.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-xs text-muted-foreground">
            {meta.plannedCapabilities.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
