import React, { useEffect, useMemo, useState } from "react";
import {
  Database,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  Wifi,
  Check,
  AlertTriangle,
  Loader2,
  Shield,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";

const DEFAULT_PORTS = {
  postgresql: 5432,
  mysql: 3306,
  redis: 6379,
};

const EMPTY_FORM = {
  name: "",
  engine: "postgresql",
  host: "localhost",
  port: 5432,
  database_name: "",
  username: "",
  credential_id: "",
  project_id: "",
  ssl_mode: "prefer",
  read_only: true,
};

export function DatabaseConnectionsView() {
  const { refreshDashboard } = useAppStore();
  const [connections, setConnections] = useState([]);
  const [projects, setProjects] = useState([]);
  const [credentials, setCredentials] = useState([]);

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [engineFilter, setEngineFilter] = useState("all");
  const [testingId, setTestingId] = useState(null);
  const [testResults, setTestResults] = useState({});

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [conns, projs, creds] = await Promise.all([
        tauriApi.listDatabaseConnections(),
        tauriApi.listProjects(false),
        tauriApi.listServerCredentialOptions(),
      ]);
      setConnections(conns);
      setProjects(projs);
      setCredentials(creds);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load database connections.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      if (engineFilter !== "all" && c.engine !== engineFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        (c.database_name || "").toLowerCase().includes(q) ||
        (c.project_name || "").toLowerCase().includes(q)
      );
    });
  }, [connections, search, engineFilter]);

  const counts = useMemo(
    () => ({
      total: connections.length,
      postgresql: connections.filter((c) => c.engine === "postgresql").length,
      mysql: connections.filter((c) => c.engine === "mysql").length,
      redis: connections.filter((c) => c.engine === "redis").length,
    }),
    [connections]
  );

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (conn) => {
    setEditing(conn);
    setForm({
      name: conn.name,
      engine: conn.engine,
      host: conn.host,
      port: conn.port,
      database_name: conn.database_name || "",
      username: conn.username || "",
      credential_id: conn.credential_id || "",
      project_id: conn.project_id || "",
      ssl_mode: conn.ssl_mode || "prefer",
      read_only: conn.read_only,
    });
    setFormOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        port: Number(form.port) || DEFAULT_PORTS[form.engine] || 5432,
        credential_id: form.credential_id || null,
        project_id: form.project_id || null,
        environment_id: null,
      };
      if (editing) {
        await tauriApi.updateDatabaseConnection({ id: editing.id, ...payload });
        showNotice(`Updated "${form.name}".`);
      } else {
        await tauriApi.createDatabaseConnection(payload);
        showNotice(`Added "${form.name}".`);
      }
      setFormOpen(false);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to save connection.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (conn) => {
    if (!window.confirm(`Remove database connection "${conn.name}"?`)) return;
    try {
      await tauriApi.deleteDatabaseConnection(conn.id);
      showNotice(`Removed "${conn.name}".`);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleTest = async (conn) => {
    setTestingId(conn.id);
    setError(null);
    try {
      const res = await tauriApi.testDatabaseConnection(conn.id);
      setTestResults((prev) => ({ ...prev, [conn.id]: res }));
      if (res.reachable) showNotice(`${conn.name}: ${res.message}`);
      else setError(`${conn.name}: ${res.message}`);
    } catch (err) {
      setError(String(err));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Database Connections
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Manage PostgreSQL, MySQL, and Redis profiles with encrypted vault credentials and reachability checks.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          Add Connection
        </Button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-success/40 bg-success/10 px-3 py-2 text-xs">
          <Check className="h-3.5 w-3.5 text-success shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs">
          <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Total Connections</div>
          <div className="mt-1 font-mono text-xl font-semibold">{counts.total}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">PostgreSQL</div>
          <div className="mt-1 font-mono text-xl font-semibold">{counts.postgresql}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">MySQL</div>
          <div className="mt-1 font-mono text-xl font-semibold">{counts.mysql}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Redis</div>
          <div className="mt-1 font-mono text-xl font-semibold">{counts.redis}</div>
        </CardContent></Card>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search connections by name, host, database, or project..."
            className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <select
          value={engineFilter}
          onChange={(e) => setEngineFilter(e.target.value)}
          className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground"
        >
          <option value="all">All Engines</option>
          <option value="postgresql">PostgreSQL</option>
          <option value="mysql">MySQL</option>
          <option value="redis">Redis</option>
        </select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading connections...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Database}
          title={connections.length === 0 ? "No database connections saved" : "No matching connections"}
          description="Save PostgreSQL, MySQL, or Redis profiles linked to your encrypted Credentials Vault."
          action={
            connections.length === 0 ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Add Connection
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((conn) => {
            const res = testResults[conn.id];
            return (
              <Card key={conn.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <Database className="h-4 w-4 text-primary shrink-0" />
                        <span className="truncate">{conn.name}</span>
                        <Badge variant="primary">{conn.engine}</Badge>
                        {conn.read_only && (
                          <Badge variant="success">
                            <Shield className="h-2.5 w-2.5" /> Read-only
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-[11px]">
                        {conn.username ? `${conn.username}@` : ""}
                        {conn.host}:{conn.port}
                        {conn.database_name ? `/${conn.database_name}` : ""}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(conn)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDelete(conn)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {conn.project_name && <Badge variant="default">{conn.project_name}</Badge>}
                    {conn.credential_name && <Badge variant="default">Cred: {conn.credential_name}</Badge>}
                    <Badge variant="default">SSL: {conn.ssl_mode}</Badge>
                  </div>

                  {res && (
                    <div
                      className={`rounded border px-2 py-1.5 font-mono text-[10px] ${
                        res.reachable
                          ? "border-success/30 bg-success/10 text-foreground"
                          : "border-destructive/30 bg-destructive/10 text-foreground"
                      }`}
                    >
                      {res.message}
                    </div>
                  )}

                  <div className="flex justify-end border-t border-border pt-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={testingId === conn.id}
                      onClick={() => handleTest(conn)}
                    >
                      {testingId === conn.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Wifi className="h-3 w-3" />
                      )}
                      Test Connection
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-surface p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editing ? "Edit Database Connection" : "Add Database Connection"}
              </h3>
              <button onClick={() => setFormOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Connection Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. AVLS Postgres Prod"
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Engine</span>
                  <select
                    value={form.engine}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        engine: e.target.value,
                        port: DEFAULT_PORTS[e.target.value] || 5432,
                      })
                    }
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground"
                  >
                    <option value="postgresql">PostgreSQL</option>
                    <option value="mysql">MySQL</option>
                    <option value="redis">Redis</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="col-span-2 space-y-1">
                  <span className="text-muted-foreground">Host *</span>
                  <input
                    required
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Port</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Database Name</span>
                  <input
                    value={form.database_name}
                    onChange={(e) => setForm({ ...form, database_name: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Username</span>
                  <input
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Vault Credential</span>
                  <select
                    value={form.credential_id}
                    onChange={(e) => setForm({ ...form, credential_id: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground"
                  >
                    <option value="">None</option>
                    {credentials.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Project</span>
                  <select
                    value={form.project_id}
                    onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground"
                  >
                    <option value="">None</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">SSL Mode</span>
                  <select
                    value={form.ssl_mode}
                    onChange={(e) => setForm({ ...form, ssl_mode: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground"
                  >
                    <option value="prefer">prefer</option>
                    <option value="require">require</option>
                    <option value="verify-full">verify-full</option>
                    <option value="disable">disable</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center gap-2 pt-1 text-foreground">
                <input
                  type="checkbox"
                  checked={form.read_only}
                  onChange={(e) => setForm({ ...form, read_only: e.target.checked })}
                  className="rounded border-border"
                />
                <span>Default to Read-Only mode (recommended safeguard)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Saving..." : editing ? "Save Changes" : "Add Connection"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
