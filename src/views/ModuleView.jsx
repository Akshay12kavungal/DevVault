import React from "react";
import {
  FolderKanban,
  KeyRound,
  Layers,
  Users,
  ShieldAlert,
  History,
  Lock,
  ArrowLeft,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

const MODULE_META = {
  projects: {
    icon: FolderKanban,
    title: "Projects",
    targetPhase: "Phase 3",
    summary:
      "Organize credentials by project, link repository URLs, archive finished projects, and manage project-level environments.",
    plannedCapabilities: [
      "Create, edit, archive, and soft-delete projects",
      "Search and filter projects locally offline",
      "Attach repository URLs and descriptions",
      "Group independent environments under each project",
    ],
  },
  secrets: {
    icon: KeyRound,
    title: "Secrets Vault",
    targetPhase: "Phase 2",
    summary:
      "Store API keys, database URLs, GitHub tokens, AWS credentials, JWT secrets, OAuth credentials, and custom entries encrypted with AES-256-GCM.",
    plannedCapabilities: [
      "Argon2id key derivation with random 32-byte salt",
      "Per-secret DEK wrapping with unique 96-bit nonces and AAD",
      "Masked values by default with explicit reveal and auto-clear copy",
      "Version history, expiration dates, and rotation workflows",
    ],
  },
  environments: {
    icon: Layers,
    title: "Environments",
    targetPhase: "Phase 3",
    summary:
      "Manage isolated Development, Testing, Staging, Production, and custom environments alongside safe .env import/export workflows.",
    plannedCapabilities: [
      "Independent secret collections per environment",
      "Production environment warnings and confirmation gates",
      ".env import preview with duplicate variable detection",
      "Export .env (0600 permissions) and .env.example templates",
    ],
  },
  team: {
    icon: Users,
    title: "Team Management",
    targetPhase: "Phase 4 & 5",
    summary:
      "Organization-based team access control (Owner, Admin, Developer, Viewer) backed by Django REST Framework and zero-knowledge encrypted sync.",
    plannedCapabilities: [
      "Create organizations and invite team members",
      "Role-based access policies per project and environment",
      "Restrict production environment access",
      "Revoke devices and access with clear offline-copy guidance",
    ],
  },
  github: {
    icon: ShieldAlert,
    title: "GitHub Security",
    targetPhase: "Phase 6",
    summary:
      "Connect GitHub via OAuth to scan accessible repositories and commits for accidentally committed credentials.",
    plannedCapabilities: [
      "List and select repositories for scanning",
      "Detect API keys, tokens, and database passwords in files & commits",
      "Track security finding status (open, acknowledged, resolved)",
      "Guided manual rotation — never auto-rotates without authorization",
    ],
  },
  audit: {
    icon: History,
    title: "Access History",
    targetPhase: "Phase 2 & 4",
    summary:
      "Local and cloud security audit trail capturing logins, vault unlocks, secret access, exports, permission changes, and scans.",
    plannedCapabilities: [
      "Immutable local SQLite audit_logs table (schema already created)",
      "Tracks user, project, secret ID, action, timestamp, device, outcome",
      "Strictly excludes plaintext secret values from all log entries",
      "Synchronized organization audit feed in Phase 4",
    ],
  },
  security: {
    icon: Lock,
    title: "Security Settings",
    targetPhase: "Phase 2 & 5",
    summary:
      "Manage master password, vault locking, OS keychain integration, encrypted backups, device registration, and key rotation.",
    plannedCapabilities: [
      "First-time vault creation and master password verification",
      "Password change (re-wraps VMK without losing history)",
      "Encrypted backup export and restore verification",
      "Optional OS biometric unlock and brute-force lockout",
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
        title={`${meta.title} is not implemented in Phase 1`}
        description={`Phase 1 focuses exclusively on the desktop foundation (Tauri 2, React + Vite, SQLite schema, navigation, and settings). Full ${meta.title.toLowerCase()} functionality will be added in ${meta.targetPhase}.`}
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
            Database tables for local storage are already prepared in `src-tauri/src/db/mod.rs`.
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
