import React, { useEffect, useState } from "react";
import {
  Layers,
  Plus,
  Pencil,
  Trash2,
  ShieldAlert,
  KeyRound,
  X,
  Check,
  AlertTriangle,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";

const ENV_KINDS = [
  { value: "development", label: "Development" },
  { value: "testing", label: "Testing" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
  { value: "custom", label: "Custom" },
];

export function EnvironmentsView() {
  const { setActiveView, refreshDashboard } = useAppStore();
  const [projects, setProjects] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState("all");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    project_id: "",
    name: "",
    kind: "development",
    is_protected: false,
  });

  const loadData = async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [projList, envList] = await Promise.all([
        tauriApi.listProjects(false),
        tauriApi.listEnvironments(selectedProjectId === "all" ? null : selectedProjectId),
      ]);
      setProjects(projList);
      setEnvironments(envList);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load environments.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectId]);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const openCreate = () => {
    const defaultProj =
      selectedProjectId !== "all" ? selectedProjectId : projects[0]?.id || "";
    setEditing(null);
    setForm({
      project_id: defaultProj,
      name: "",
      kind: "development",
      is_protected: false,
    });
    setFormOpen(true);
  };

  const openEdit = (env) => {
    setEditing(env);
    setForm({
      project_id: env.project_id,
      name: env.name,
      kind: env.kind,
      is_protected: env.is_protected,
    });
    setFormOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      if (editing) {
        await tauriApi.updateEnvironment({
          id: editing.id,
          name: form.name,
          kind: form.kind,
          is_protected: form.is_protected,
        });
        showNotice(`Updated environment "${form.name}".`);
      } else {
        await tauriApi.createEnvironment({
          project_id: form.project_id,
          name: form.name,
          kind: form.kind,
          is_protected: form.is_protected,
        });
        showNotice(`Created environment "${form.name}".`);
      }
      setFormOpen(false);
      await Promise.all([loadData(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to save environment.");
    }
  };

  const handleDelete = async (env) => {
    if (
      !window.confirm(
        `Delete environment "${env.name}" from "${env.project_name}" and its ${env.secret_count} secret(s)?`
      )
    ) {
      return;
    }
    try {
      await tauriApi.deleteEnvironment(env.id);
      showNotice(`Deleted environment "${env.name}".`);
      await Promise.all([loadData(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete environment.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Environments</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Manage isolated Development, Testing, Staging, Production, and custom environments per project.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="h-8 rounded-md border border-input bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={openCreate} disabled={projects.length === 0}>
            <Plus className="h-3.5 w-3.5" />
            New Environment
          </Button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-xs text-foreground">
          <Check className="h-4 w-4 text-success shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {formOpen && (
        <Card className="border-primary/40">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>
                {editing ? `Edit Environment: ${editing.name}` : "Create Environment"}
              </CardTitle>
              <CardDescription>
                Protected production environments require extra confirmation before revealing secrets.
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setFormOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {!editing && (
                <div className="space-y-1">
                  <label className="text-xs font-medium">Project</label>
                  <select
                    value={form.project_id}
                    onChange={(e) => setForm((f) => ({ ...f, project_id: e.target.value }))}
                    className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    required
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. QA / Preview"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Type</label>
                <select
                  value={form.kind}
                  onChange={(e) => {
                    const kind = e.target.value;
                    setForm((f) => ({
                      ...f,
                      kind,
                      is_protected: kind === "production" ? true : f.is_protected,
                    }));
                  }}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {ENV_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="md:col-span-3 flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_protected}
                  onChange={(e) => setForm((f) => ({ ...f, is_protected: e.target.checked }))}
                  className="rounded border-input"
                />
                Mark as protected environment (shows warning badge)
              </label>

              <div className="md:col-span-3 flex items-center justify-end gap-2 pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  {editing ? "Save Changes" : "Create Environment"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {!loading && environments.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={projects.length === 0 ? "Create a project first" : "No environments found"}
          description={
            projects.length === 0
              ? "Environments belong to a project. Create a project in Projects to get started."
              : "Add an environment such as Development, Testing, Staging, or Production."
          }
          action={
            projects.length === 0 ? (
              <Button size="sm" onClick={() => setActiveView("projects")}>
                Go to Projects
              </Button>
            ) : (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" />
                Add Environment
              </Button>
            )
          }
        />
      ) : (
        <Card>
          <div className="divide-y divide-border">
            {environments.map((env) => (
              <div
                key={env.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{env.name}</span>
                    <Badge variant={env.kind === "production" ? "destructive" : "default"}>
                      {env.kind}
                    </Badge>
                    {env.is_protected && (
                      <Badge variant="warning">
                        <ShieldAlert className="h-3 w-3" />
                        Protected
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span>Project: {env.project_name}</span>
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="h-3 w-3" />
                      {env.secret_count} secrets
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveView("secrets")}
                  >
                    Open Vault
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEdit(env)}
                    title="Edit environment"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(env)}
                    title="Delete environment"
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
