import React, { useEffect, useMemo, useState } from "react";
import {
  FolderKanban,
  Plus,
  Search,
  Pencil,
  Archive,
  ArchiveRestore,
  Trash2,
  X,
  Check,
  AlertTriangle,
  ExternalLink,
  Layers,
  KeyRound,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

export function ProjectsView() {
  const { setActiveView, refreshDashboard } = useAppStore();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("active"); // active | archived | all
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    repo_url: "",
    create_default_envs: true,
  });

  const loadProjects = async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await tauriApi.listProjects(true);
      setProjects(items);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load projects.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter === "active" && p.is_archived) return false;
      if (filter === "archived" && !p.is_archived) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.repo_url.toLowerCase().includes(q)
      );
    });
  }, [projects, search, filter]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: "", description: "", repo_url: "", create_default_envs: true });
    setFormOpen(true);
  };

  const openEdit = (project) => {
    setEditing(project);
    setForm({
      name: project.name,
      description: project.description,
      repo_url: project.repo_url,
      create_default_envs: false,
    });
    setFormOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      if (editing) {
        await tauriApi.updateProject({
          id: editing.id,
          name: form.name,
          description: form.description,
          repo_url: form.repo_url,
        });
        showNotice(`Updated project "${form.name}".`);
      } else {
        await tauriApi.createProject({
          name: form.name,
          description: form.description,
          repo_url: form.repo_url,
          create_default_envs: form.create_default_envs,
        });
        showNotice(`Created project "${form.name}".`);
      }
      setFormOpen(false);
      await Promise.all([loadProjects(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to save project.");
    }
  };

  const handleToggleArchive = async (project) => {
    try {
      const archived = await tauriApi.toggleArchiveProject(project.id);
      showNotice(
        archived ? `Archived "${project.name}".` : `Restored "${project.name}".`
      );
      await Promise.all([loadProjects(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to update archive state.");
    }
  };

  const handleDelete = async (project) => {
    if (
      !window.confirm(
        `Delete project "${project.name}" and its ${project.environment_count} environment(s) and ${project.secret_count} secret(s)?`
      )
    ) {
      return;
    }
    try {
      await tauriApi.deleteProject(project.id);
      showNotice(`Deleted project "${project.name}".`);
      await Promise.all([loadProjects(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete project.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Projects</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Organize environments and encrypted secrets by application or service.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          New Project
        </Button>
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

      {/* Search & filter */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by name, description, or repository URL..."
            className="h-9 w-full rounded-md border border-input bg-surface pl-9 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-surface px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="active">Active projects</option>
          <option value="archived">Archived projects</option>
          <option value="all">All projects</option>
        </select>
      </div>

      {/* Create / Edit form */}
      {formOpen && (
        <Card className="border-primary/40">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>{editing ? `Edit Project: ${editing.name}` : "Create Project"}</CardTitle>
              <CardDescription>
                {editing
                  ? "Update project metadata and repository reference."
                  : "Optionally creates Development, Staging, and Production environments automatically."}
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setFormOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Project Name</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Payments API"
                    className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Repository URL (optional)</label>
                  <input
                    type="text"
                    value={form.repo_url}
                    onChange={(e) => setForm((f) => ({ ...f, repo_url: e.target.value }))}
                    placeholder="https://github.com/org/repo"
                    className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Description (optional)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Short note about this project"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {!editing && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.create_default_envs}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, create_default_envs: e.target.checked }))
                    }
                    className="rounded border-input"
                  />
                  Create default environments (Development, Staging, Production)
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  {editing ? "Save Changes" : "Create Project"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* List */}
      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={projects.length === 0 ? "No projects yet" : "No matching projects"}
          description={
            projects.length === 0
              ? "Create your first project to group environments and encrypted secrets."
              : "Try changing your search query or archive filter."
          }
          action={
            projects.length === 0 && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" />
                Create First Project
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((project) => (
            <Card key={project.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <CardTitle className="truncate">{project.name}</CardTitle>
                      {project.is_archived && <Badge variant="warning">Archived</Badge>}
                    </div>
                    <CardDescription className="mt-1">
                      {project.description || "No description"}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(project)}
                      title="Edit project"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleToggleArchive(project)}
                      title={project.is_archived ? "Restore project" : "Archive project"}
                    >
                      {project.is_archived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(project)}
                      title="Delete project"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 pt-2">
                {project.repo_url && (
                  <div className="flex items-center gap-1.5 truncate font-mono text-[11px] text-muted-foreground">
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">{project.repo_url}</span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                  <div className="flex items-center gap-3 text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5" />
                      {project.environment_count} envs
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="h-3.5 w-3.5" />
                      {project.secret_count} secrets
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatTimestamp(project.updated_at)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => setActiveView("environments")}
                  >
                    Environments
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => setActiveView("secrets")}
                  >
                    Secrets Vault
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
