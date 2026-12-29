import React, { useEffect, useMemo, useState } from "react";
import {
  KeyRound,
  Plus,
  Search,
  Eye,
  EyeOff,
  Copy,
  Trash2,
  Pencil,
  History,
  Lock,
  Check,
  X,
  AlertTriangle,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi } from "@/lib/tauri";
import { VaultGate } from "@/components/vault/VaultGate";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const SECRET_TYPES = [
  "API Key",
  "Database Password",
  "Database URL",
  "GitHub Token",
  "AWS Credentials",
  "JWT Secret",
  "OAuth Credentials",
  "SSH Configuration",
  "Custom Secret",
];

export function SecretsVaultView() {
  const { vaultStatus, refreshDashboard, settings } = useAppStore();
  const [projects, setProjects] = useState([]);
  const [secrets, setSecrets] = useState([]);
  const [selectedEnvId, setSelectedEnvId] = useState("all");
  const [search, setSearch] = useState("");
  const [revealed, setRevealed] = useState({}); // { [secretId]: string }
  const [copiedId, setCopiedId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSecret, setEditingSecret] = useState(null);
  const [versionsFor, setVersionsFor] = useState(null);
  const [versions, setVersions] = useState([]);

  const [form, setForm] = useState({
    project_id: "",
    environment_id: "",
    name: "",
    value: "",
    secret_type: "API Key",
    description: "",
    expires_at: "",
  });

  const allEnvs = useMemo(
    () =>
      projects.flatMap((p) =>
        p.environments.map((e) => ({ ...e, projectName: p.name }))
      ),
    [projects]
  );

  const loadData = async () => {
    try {
      setError(null);
      const [projList, secretList] = await Promise.all([
        tauriApi.listProjectsAndEnvs(),
        tauriApi.listSecrets(selectedEnvId === "all" ? null : selectedEnvId),
      ]);
      setProjects(projList);
      setSecrets(secretList);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load secrets.");
    }
  };

  useEffect(() => {
    if (vaultStatus?.is_unlocked) {
      loadData();
    } else {
      // Clear any revealed values immediately when locked
      setRevealed({});
      setSecrets([]);
      setVersionsFor(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultStatus?.is_unlocked, selectedEnvId]);

  const filteredSecrets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return secrets;
    return secrets.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.secret_type.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.environment_name.toLowerCase().includes(q)
    );
  }, [secrets, search]);

  if (!vaultStatus?.is_unlocked) {
    return <VaultGate onUnlocked={loadData} />;
  }

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const openCreateForm = () => {
    const defaultProj = projects[0];
    const defaultEnv = defaultProj?.environments[0];
    setEditingSecret(null);
    setForm({
      project_id: defaultProj?.id || "",
      environment_id:
        selectedEnvId !== "all" ? selectedEnvId : defaultEnv?.id || "",
      name: "",
      value: "",
      secret_type: "API Key",
      description: "",
      expires_at: "",
    });
    setFormOpen(true);
  };

  const openEditForm = (secret) => {
    setEditingSecret(secret);
    setForm({
      project_id: secret.project_id,
      environment_id: secret.environment_id,
      name: secret.name,
      value: "",
      secret_type: secret.secret_type,
      description: secret.description,
      expires_at: secret.expires_at ? secret.expires_at.slice(0, 10) : "",
    });
    setFormOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingSecret) {
        await tauriApi.updateSecret({
          id: editingSecret.id,
          name: form.name,
          value: form.value.trim() ? form.value : null,
          secret_type: form.secret_type,
          description: form.description,
          expires_at: form.expires_at || null,
        });
        showNotice(
          form.value.trim()
            ? `Rotated "${form.name}" to a new encrypted version.`
            : `Updated metadata for "${form.name}".`
        );
      } else {
        await tauriApi.createSecret({
          project_id: form.project_id,
          environment_id: form.environment_id,
          name: form.name,
          value: form.value,
          secret_type: form.secret_type,
          description: form.description,
          expires_at: form.expires_at || null,
        });
        showNotice(`Saved encrypted secret "${form.name}".`);
      }
      setFormOpen(false);
      setRevealed({});
      await Promise.all([loadData(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to save secret.");
    }
  };

  const handleToggleReveal = async (secret) => {
    if (revealed[secret.id] !== undefined) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[secret.id];
        return next;
      });
      return;
    }
    if (
      secret.environment_kind === "production" &&
      !window.confirm(`Reveal PRODUCTION secret "${secret.name}"?`)
    ) {
      return;
    }
    try {
      const value = await tauriApi.revealSecret(secret.id);
      setRevealed((prev) => ({ ...prev, [secret.id]: value }));
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to reveal secret.");
    }
  };

  const handleCopy = async (secret) => {
    try {
      const secs = await tauriApi.copySecret(
        secret.id,
        Number(settings.clipboard_clear_seconds) || 30
      );
      setCopiedId(secret.id);
      showNotice(`Copied "${secret.name}" — clipboard auto-clears in ${secs}s.`);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to copy secret.");
    }
  };

  const handleDelete = async (secret) => {
    if (!window.confirm(`Delete secret "${secret.name}" from ${secret.environment_name}?`)) {
      return;
    }
    try {
      await tauriApi.deleteSecret(secret.id);
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[secret.id];
        return next;
      });
      showNotice(`Deleted "${secret.name}".`);
      await Promise.all([loadData(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete secret.");
    }
  };

  const handleShowVersions = async (secret) => {
    try {
      const list = await tauriApi.getSecretVersions(secret.id);
      setVersions(list);
      setVersionsFor(secret);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load versions.");
    }
  };

  const handleLock = async () => {
    await tauriApi.lockVault();
    await refreshDashboard();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Secrets Vault</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            All values are encrypted with AES-256-GCM using a per-secret key wrapped by your Vault Master Key.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleLock}>
            <Lock className="h-3.5 w-3.5" />
            Lock Vault
          </Button>
          <Button size="sm" onClick={openCreateForm} disabled={allEnvs.length === 0}>
            <Plus className="h-3.5 w-3.5" />
            New Secret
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

      {/* Filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, type, description, or environment..."
            className="h-9 w-full rounded-md border border-input bg-surface pl-9 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <select
          value={selectedEnvId}
          onChange={(e) => setSelectedEnvId(e.target.value)}
          className="h-9 rounded-md border border-input bg-surface px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="all">All environments</option>
          {allEnvs.map((env) => (
            <option key={env.id} value={env.id}>
              {env.projectName} / {env.name}
            </option>
          ))}
        </select>
      </div>

      {/* Add / Edit form */}
      {formOpen && (
        <Card className="border-primary/40">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>{editingSecret ? `Edit / Rotate: ${editingSecret.name}` : "Add Encrypted Secret"}</CardTitle>
              <CardDescription>
                {editingSecret
                  ? "Leave value blank to update metadata only, or enter a new value to rotate (creates a new version)."
                  : "Encrypted locally in Rust before saving to SQLite."}
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setFormOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {!editingSecret && (
                <div className="space-y-1">
                  <label className="text-xs font-medium">Environment</label>
                  <select
                    value={form.environment_id}
                    onChange={(e) => {
                      const env = allEnvs.find((x) => x.id === e.target.value);
                      setForm((f) => ({
                        ...f,
                        environment_id: e.target.value,
                        project_id: env?.project_id || f.project_id,
                      }));
                    }}
                    className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    required
                  >
                    {allEnvs.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.projectName} / {env.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium">Secret Type</label>
                <select
                  value={form.secret_type}
                  onChange={(e) => setForm((f) => ({ ...f, secret_type: e.target.value }))}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {SECRET_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Key / Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. STRIPE_SECRET_KEY"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Expiration Date (optional)</label>
                <input
                  type="date"
                  value={form.expires_at}
                  onChange={(e) => setForm((f) => ({ ...f, expires_at: e.target.value }))}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium">
                  {editingSecret ? "New Secret Value (optional — leave blank to keep current)" : "Secret Value"}
                </label>
                <textarea
                  rows={2}
                  value={form.value}
                  onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                  placeholder={editingSecret ? "Enter new value to rotate..." : "sk_live_..."}
                  className="w-full rounded-md border border-input bg-surface-elevated px-3 py-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  required={!editingSecret}
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium">Description (optional)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Where this credential is used"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="flex items-center justify-end gap-2 md:col-span-2 pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  {editingSecret ? "Save Changes" : "Encrypt & Save"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Secret list */}
      {filteredSecrets.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title={secrets.length === 0 ? "Your vault is empty" : "No matching secrets"}
          description={
            secrets.length === 0
              ? "Add your first API key, database password, or token. It will be encrypted with AES-256-GCM in your local SQLite database."
              : "Try adjusting your search or environment filter."
          }
          action={
            secrets.length === 0 && (
              <Button size="sm" onClick={openCreateForm}>
                <Plus className="h-3.5 w-3.5" />
                Add First Secret
              </Button>
            )
          }
        />
      ) : (
        <Card>
          <div className="divide-y divide-border">
            {filteredSecrets.map((secret) => {
              const isRevealed = revealed[secret.id] !== undefined;
              const isProd = secret.environment_kind === "production";
              return (
                <div
                  key={secret.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {secret.name}
                      </span>
                      <Badge variant={isProd ? "destructive" : "default"}>
                        {secret.environment_name}
                      </Badge>
                      <Badge variant="default">{secret.secret_type}</Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        v{secret.version}
                      </span>
                    </div>

                    <div className="font-mono text-xs text-muted-foreground break-all">
                      {isRevealed ? revealed[secret.id] : "••••••••••••••••••••••••"}
                    </div>

                    {secret.description && (
                      <div className="text-[11px] text-muted-foreground">{secret.description}</div>
                    )}
                    <div className="text-[11px] text-muted-foreground/80">
                      Updated {formatTimestamp(secret.updated_at)}
                      {secret.expires_at ? ` · Expires ${secret.expires_at.slice(0, 10)}` : ""}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleToggleReveal(secret)}
                      title={isRevealed ? "Hide secret" : "Reveal secret"}
                    >
                      {isRevealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleCopy(secret)}
                      title="Copy secret (auto-clears)"
                    >
                      {copiedId === secret.id ? (
                        <Check className="h-4 w-4 text-success" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleShowVersions(secret)}
                      title="Version history"
                    >
                      <History className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openEditForm(secret)}
                      title="Edit or rotate"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(secret)}
                      title="Delete secret"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Version history panel */}
      {versionsFor && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="font-mono text-sm">
                Version History: {versionsFor.name}
              </CardTitle>
              <CardDescription>Immutable encrypted snapshots stored in `secret_versions`</CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setVersionsFor(null)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-xs">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between py-2">
                  <span className="font-mono font-medium">v{v.version}</span>
                  <span className="font-mono text-muted-foreground">
                    {formatTimestamp(v.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
