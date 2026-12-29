import React, { useEffect, useMemo, useState } from "react";
import {
  Server,
  Plus,
  Search,
  Wifi,
  WifiOff,
  Pencil,
  Trash2,
  X,
  FolderPlus,
  FileCode2,
  ShieldCheck,
  TerminalSquare,
  AlertTriangle,
  Check,
  Loader2,
  RefreshCw,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const AUTH_LABELS = {
  ssh_key: "SSH Key",
  ssh_key_passphrase: "SSH Key + Passphrase",
  password: "Password",
  ssh_agent: "SSH Agent",
  openssh_import: "OpenSSH Config",
};

const ENV_VARIANTS = {
  production: "destructive",
  staging: "warning",
  testing: "primary",
  development: "success",
  custom: "default",
};

const EMPTY_FORM = {
  name: "",
  host: "",
  port: 22,
  username: "root",
  auth_method: "ssh_key",
  credential_id: "",
  project_id: "",
  group_id: "",
  environment_kind: "development",
  description: "",
  tags: "",
  inline_secret: "",
};

export function ServerManagerView() {
  const { setActiveView, refreshDashboard, requestConnectServer } = useAppStore();
  const [servers, setServers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [projects, setProjects] = useState([]);
  const [credentials, setCredentials] = useState([]);
  const [knownHosts, setKnownHosts] = useState([]);

  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState(null);
  const [testResults, setTestResults] = useState({});
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [envFilter, setEnvFilter] = useState("all");

  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showInlineSecret, setShowInlineSecret] = useState(false);
  const [saving, setSaving] = useState(false);

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupForm, setGroupForm] = useState({ name: "", group_type: "project", description: "" });

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [sshEntries, setSshEntries] = useState([]);
  const [importing, setImporting] = useState(false);

  const [knownHostsOpen, setKnownHostsOpen] = useState(false);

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
      const [srv, grp, proj, creds] = await Promise.all([
        tauriApi.listServers(),
        tauriApi.listServerGroups(),
        tauriApi.listProjects(false),
        tauriApi.listServerCredentialOptions(),
      ]);
      setServers(srv);
      setGroups(grp);
      setProjects(proj);
      setCredentials(creds);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load servers.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return servers.filter((s) => {
      if (groupFilter !== "all" && s.group_id !== groupFilter) return false;
      if (envFilter !== "all" && s.environment_kind !== envFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        (s.tags || "").toLowerCase().includes(q) ||
        (s.project_name || "").toLowerCase().includes(q)
      );
    });
  }, [servers, search, groupFilter, envFilter]);

  const stats = useMemo(() => {
    const connected = servers.filter((s) => s.last_status === "connected").length;
    const prod = servers.filter((s) => s.environment_kind === "production").length;
    return { total: servers.length, connected, groups: groups.length, prod };
  }, [servers, groups]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowInlineSecret(false);
    setFormOpen(true);
  };

  const openEdit = (server) => {
    setEditing(server);
    setShowInlineSecret(false);
    setForm({
      name: server.name,
      host: server.host,
      port: server.port,
      username: server.username,
      auth_method: server.auth_method,
      credential_id: server.credential_id || "",
      project_id: server.project_id || "",
      group_id: server.group_id || "",
      environment_kind: server.environment_kind,
      description: server.description || "",
      tags: server.tags || "",
      inline_secret: "",
    });
    setFormOpen(true);
  };

  const handleSaveServer = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        port: Number(form.port) || 22,
        credential_id: form.credential_id || null,
        project_id: form.project_id || null,
        environment_id: null,
        group_id: form.group_id || null,
        inline_secret: form.inline_secret?.trim() ? form.inline_secret : null,
      };
      if (editing) {
        await tauriApi.updateServer({ id: editing.id, ...payload });
        showNotice(`Updated server "${form.name}".`);
      } else {
        await tauriApi.createServer(payload);
        showNotice(`Added server "${form.name}".`);
      }
      setFormOpen(false);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to save server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteServer = async (server) => {
    const ok = window.confirm(
      `Remove server "${server.name}" (${server.host}:${server.port}) from DevVault? Saved vault credentials will not be deleted.`
    );
    if (!ok) return;
    setError(null);
    try {
      await tauriApi.deleteServer(server.id);
      showNotice(`Removed server "${server.name}".`);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete server.");
    }
  };

  const handleTrustHostKey = async (server) => {
    setError(null);
    try {
      const preview = await tauriApi.previewServerHostKey(server.id);
      if (preview.already_trusted) {
        showNotice(`Host key for ${server.host}:${server.port} is already trusted (${preview.fingerprint_sha256}).`);
        return;
      }
      const warning = preview.changed
        ? `WARNING: HOST KEY HAS CHANGED!\nPrevious: ${preview.stored_fingerprint}\nNew:      ${preview.fingerprint_sha256}\n\n`
        : "";
      const ok = window.confirm(
        `${warning}Trust SSH host key for ${preview.host}:${preview.port} (${preview.key_type})?\n\nFingerprint:\n${preview.fingerprint_sha256}\n\nThis will add it to DevVault known_hosts and ~/.ssh/known_hosts.`
      );
      if (!ok) return;
      await tauriApi.trustServerHostKey(preview);
      showNotice(`Trusted host key for ${preview.host}:${preview.port}.`);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to fetch host key.");
    }
  };

  const handleTestConnection = async (server) => {
    setTestingId(server.id);
    setError(null);
    try {
      const res = await tauriApi.testServerConnection(server.id);
      setTestResults((prev) => ({ ...prev, [server.id]: res }));
      if (res.reachable) {
        showNotice(`${server.name}: ${res.message}`);
      } else {
        setError(`${server.name}: ${res.message}`);
      }
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Connection test failed.");
    } finally {
      setTestingId(null);
    }
  };

  const handleDisconnect = async (server) => {
    try {
      await tauriApi.disconnectServer(server.id);
      showNotice(`Marked "${server.name}" as disconnected.`);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to disconnect server.");
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await tauriApi.createServerGroup(groupForm);
      setGroupForm({ name: "", group_type: "project", description: "" });
      showNotice("Server group created.");
      await loadAll();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to create group.");
    }
  };

  const handleDeleteGroup = async (group) => {
    if (!window.confirm(`Delete group "${group.name}"? Servers in this group will remain intact.`)) {
      return;
    }
    try {
      await tauriApi.deleteServerGroup(group.id);
      if (groupFilter === group.id) setGroupFilter("all");
      await loadAll();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete group.");
    }
  };

  const openImportModal = async () => {
    setError(null);
    setImportModalOpen(true);
    try {
      const entries = await tauriApi.previewOpenSshConfig();
      setSshEntries(entries);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to read ~/.ssh/config.");
    }
  };

  const handleImportEntry = async (entry) => {
    setImporting(true);
    setError(null);
    try {
      await tauriApi.createServer({
        name: entry.host_alias,
        host: entry.hostname,
        port: entry.port,
        username: entry.username,
        auth_method: "openssh_import",
        credential_id: null,
        project_id: null,
        environment_id: null,
        group_id: null,
        environment_kind: entry.host_alias.toLowerCase().includes("prod") ? "production" : "development",
        description: entry.identity_file ? `Imported (IdentityFile: ${entry.identity_file})` : "Imported from ~/.ssh/config",
        tags: "openssh-import",
      });
      showNotice(`Imported "${entry.host_alias}" from ~/.ssh/config.`);
      await loadAll();
      await refreshDashboard();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Import failed.");
    } finally {
      setImporting(false);
    }
  };

  const openKnownHosts = async () => {
    setKnownHostsOpen(true);
    try {
      const list = await tauriApi.listKnownHosts();
      setKnownHosts(list);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load known hosts.");
    }
  };

  const handleRemoveKnownHost = async (entry) => {
    if (!window.confirm(`Remove trusted host key for ${entry.host}:${entry.port}?`)) return;
    try {
      await tauriApi.removeKnownHost(entry.id);
      setKnownHosts((prev) => prev.filter((item) => item.id !== entry.id));
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to remove host key.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">Server Manager</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Register remote Linux servers and VMs, organize groups, import ~/.ssh/config, and test live SSH reachability.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={openKnownHosts}>
            <ShieldCheck className="h-3.5 w-3.5" />
            Known Hosts
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setGroupModalOpen(true)}>
            <FolderPlus className="h-3.5 w-3.5" />
            Groups
          </Button>
          <Button variant="secondary" size="sm" onClick={openImportModal}>
            <FileCode2 className="h-3.5 w-3.5" />
            Import SSH Config
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Server
          </Button>
        </div>
      </div>

      {/* Notices & errors */}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-success/40 bg-success/10 px-3 py-2 text-xs text-foreground">
          <Check className="h-3.5 w-3.5 text-success shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Total Servers</div>
          <div className="mt-1 font-mono text-xl font-semibold">{stats.total}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Reachable / Connected</div>
          <div className="mt-1 font-mono text-xl font-semibold text-success">{stats.connected}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Server Groups</div>
          <div className="mt-1 font-mono text-xl font-semibold">{stats.groups}</div>
        </CardContent></Card>
        <Card><CardContent className="p-3.5">
          <div className="text-[11px] text-muted-foreground">Production Hosts</div>
          <div className="mt-1 font-mono text-xl font-semibold text-warning">{stats.prod}</div>
        </CardContent></Card>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, host, username, project, or tags..."
            className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
        >
          <option value="all">All Groups</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
        <select
          value={envFilter}
          onChange={(e) => setEnvFilter(e.target.value)}
          className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
        >
          <option value="all">All Environments</option>
          <option value="development">Development</option>
          <option value="testing">Testing</option>
          <option value="staging">Staging</option>
          <option value="production">Production</option>
          <option value="custom">Custom</option>
        </select>
        <Button variant="ghost" size="icon" onClick={loadAll} title="Refresh servers">
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Server List */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Loading servers...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Server}
          title={servers.length === 0 ? "No servers registered yet" : "No matching servers"}
          description={
            servers.length === 0
              ? "Add your first Linux server or VM, or import hosts directly from your local ~/.ssh/config."
              : "Try clearing your search query or filters."
          }
          action={
            servers.length === 0 ? (
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={openImportModal}>
                  Import ~/.ssh/config
                </Button>
                <Button size="sm" onClick={openCreate}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Server
                </Button>
              </div>
            ) : null
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((srv) => {
            const isProd = srv.environment_kind === "production";
            const res = testResults[srv.id];
            return (
              <Card
                key={srv.id}
                className={isProd ? "border-destructive/40" : undefined}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            srv.last_status === "connected"
                              ? "bg-success"
                              : srv.last_status === "error"
                              ? "bg-destructive"
                              : "bg-muted-foreground/50"
                          }`}
                        />
                        <span className="truncate">{srv.name}</span>
                        <Badge variant={ENV_VARIANTS[srv.environment_kind] || "default"}>
                          {srv.environment_kind}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-[11px]">
                        {srv.username}@{srv.host}:{srv.port}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEdit(srv)}
                        title="Edit server"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteServer(srv)}
                        title="Delete server"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="default">{AUTH_LABELS[srv.auth_method] || srv.auth_method}</Badge>
                    {srv.group_name && <Badge variant="primary">{srv.group_name}</Badge>}
                    {srv.project_name && <Badge variant="default">{srv.project_name}</Badge>}
                    {srv.credential_name && <Badge variant="default">Cred: {srv.credential_name}</Badge>}
                  </div>

                  {srv.description && (
                    <p className="text-[11px] text-muted-foreground">{srv.description}</p>
                  )}

                  {srv.tags && (
                    <div className="flex flex-wrap gap-1">
                      {srv.tags.split(",").map((t) => t.trim()).filter(Boolean).map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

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

                  <div className="flex items-center justify-between border-t border-border pt-2.5">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {srv.last_connected_at
                        ? `Last check: ${formatTimestamp(srv.last_connected_at)}`
                        : "Never tested"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {srv.last_status === "connected" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDisconnect(srv)}
                        >
                          <WifiOff className="h-3 w-3" />
                          Disconnect
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleTrustHostKey(srv)}
                        title="Fetch and trust SSH host key (required for first-time SSH connections)"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        Trust Key
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={testingId === srv.id}
                        onClick={() => handleTestConnection(srv)}
                      >
                        {testingId === srv.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Wifi className="h-3 w-3" />
                        )}
                        Test SSH
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => requestConnectServer(srv.id)}
                        title="Connect straight into the SSH terminal using saved credentials"
                      >
                        <TerminalSquare className="h-3 w-3" />
                        Connect
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add/Edit Server Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-border bg-surface p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{editing ? "Edit Server" : "Add New Server"}</h3>
              <button onClick={() => setFormOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveServer} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Server Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. HRMS Production VM"
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Environment</span>
                  <select
                    value={form.environment_kind}
                    onChange={(e) => setForm({ ...form, environment_kind: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="development">Development</option>
                    <option value="testing">Testing</option>
                    <option value="staging">Staging</option>
                    <option value="production">Production</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="col-span-2 space-y-1">
                  <span className="text-muted-foreground">IP Address / Hostname *</span>
                  <input
                    required
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    placeholder="192.168.1.50 or server.example.com"
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">SSH Port</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Username *</span>
                  <input
                    required
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    placeholder="ubuntu / deploy / root"
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Auth Method</span>
                  <select
                    value={form.auth_method}
                    onChange={(e) => setForm({ ...form, auth_method: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                  >
                    {Object.entries(AUTH_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {form.auth_method === "password" && (
                <label className="block space-y-1">
                  <span className="text-muted-foreground">
                    SSH Password {editing?.credential_id ? "(leave blank to keep saved password)" : "(encrypted in local vault)"}
                  </span>
                  <div className="relative flex items-center">
                    <input
                      type={showInlineSecret ? "text" : "password"}
                      value={form.inline_secret}
                      onChange={(e) => setForm({ ...form, inline_secret: e.target.value })}
                      placeholder={editing?.credential_id ? "Enter new password to replace saved one" : "Enter SSH login password"}
                      autoComplete="new-password"
                      className="h-8 w-full rounded-md border border-border bg-surface-elevated pl-2.5 pr-9 font-mono text-foreground focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowInlineSecret((v) => !v)}
                      title={showInlineSecret ? "Hide password" : "Show password"}
                      className="absolute right-2 text-muted-foreground hover:text-foreground"
                    >
                      {showInlineSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Encrypted with AES-256-GCM inside your vault (unlock Credentials Vault first). Never stored in plaintext.
                  </p>
                </label>
              )}

              {(form.auth_method === "ssh_key" || form.auth_method === "ssh_key_passphrase") && (
                <label className="block space-y-1">
                  <span className="text-muted-foreground">
                    SSH Private Key {editing?.credential_id ? "(leave blank to keep saved key)" : "(encrypted in local vault)"}
                  </span>
                  <textarea
                    rows={3}
                    value={form.inline_secret}
                    onChange={(e) => setForm({ ...form, inline_secret: e.target.value })}
                    placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                    className="w-full rounded-md border border-border bg-surface-elevated p-2 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    {form.auth_method === "ssh_key_passphrase"
                      ? "Encrypted in your local vault (AES-256-GCM). OpenSSH will prompt for the key passphrase inside the terminal."
                      : "Encrypted in your local vault (AES-256-GCM) and passed to OpenSSH via a temporary 0600 key file deleted on close."}
                  </p>
                </label>
              )}

              {form.auth_method === "ssh_key_passphrase" && (
                <div className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-[11px] text-muted-foreground">
                  Paste your encrypted private key above. When you connect in <strong>SSH Terminal</strong>, OpenSSH will securely prompt you for the key passphrase directly inside the terminal.
                </div>
              )}

              {form.auth_method === "ssh_agent" && (
                <div className="space-y-1.5 rounded-md border border-border bg-surface-elevated px-3 py-2.5 text-[11px] text-muted-foreground">
                  <div className="font-medium text-foreground">SSH Agent Authentication</div>
                  <p>Uses your system SSH agent (<code className="font-mono">$SSH_AUTH_SOCK</code> on Linux/macOS or OpenSSH agent pipe on Windows). Make sure your key is loaded via <code className="font-mono">ssh-add</code>.</p>
                </div>
              )}

              {form.auth_method === "openssh_import" && (
                <div className="space-y-1.5 rounded-md border border-border bg-surface-elevated px-3 py-2.5 text-[11px] text-muted-foreground">
                  <div className="font-medium text-foreground">OpenSSH Config Authentication</div>
                  <p>Uses your local <code className="font-mono">~/.ssh/config</code> entry (including its <code className="font-mono">IdentityFile</code>) when connecting. Use <strong>Import SSH Config</strong> on the toolbar to prefill hosts automatically.</p>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Saved Credential</span>
                  <select
                    value={form.credential_id}
                    onChange={(e) => setForm({ ...form, credential_id: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground focus:border-primary focus:outline-none"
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
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">None</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Server Group</span>
                  <select
                    value={form.group_id}
                    onChange={(e) => setForm({ ...form, group_id: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">None</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-muted-foreground">Description</span>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional notes about this server"
                  className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-muted-foreground">Tags (comma-separated)</span>
                <input
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  placeholder="ubuntu, nginx, backend"
                  className="h-8 w-full rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Saving..." : editing ? "Save Changes" : "Add Server"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Groups Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-border bg-surface p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Manage Server Groups</h3>
              <button onClick={() => setGroupModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={groupForm.name}
                  onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                  placeholder="Group name (e.g. HRMS)"
                  className="col-span-2 h-8 rounded-md border border-border bg-surface-elevated px-2.5 text-foreground focus:border-primary focus:outline-none"
                />
                <select
                  value={groupForm.group_type}
                  onChange={(e) => setGroupForm({ ...groupForm, group_type: e.target.value })}
                  className="h-8 rounded-md border border-border bg-surface-elevated px-2 text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="project">Project</option>
                  <option value="environment">Environment</option>
                  <option value="client">Client</option>
                  <option value="server_type">Server Type</option>
                </select>
              </div>
              <Button type="submit" size="sm" className="w-full">
                <Plus className="h-3.5 w-3.5" />
                Create Group
              </Button>
            </form>
            <ul className="max-h-60 divide-y divide-border overflow-y-auto text-xs">
              {groups.length === 0 ? (
                <li className="py-4 text-center text-muted-foreground">No groups yet.</li>
              ) : (
                groups.map((g) => (
                  <li key={g.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-medium">{g.name}</span>
                      <Badge variant="default" className="ml-2">{g.group_type}</Badge>
                      <span className="ml-2 text-[11px] text-muted-foreground">{g.server_count} servers</span>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => handleDeleteGroup(g)}>
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}

      {/* OpenSSH Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-surface p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Import from ~/.ssh/config</h3>
              <button onClick={() => setImportModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            {sshEntries.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No concrete host entries found in ~/.ssh/config.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-y-auto text-xs">
                {sshEntries.map((entry) => (
                  <li key={`${entry.host_alias}-${entry.hostname}`} className="flex items-center justify-between py-2.5">
                    <div className="min-w-0">
                      <div className="font-medium">{entry.host_alias}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {entry.username}@{entry.hostname}:{entry.port}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={importing}
                      onClick={() => handleImportEntry(entry)}
                    >
                      Import
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Known Hosts Modal */}
      {knownHostsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-surface p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Trusted SSH Known Hosts</h3>
              <button onClick={() => setKnownHostsOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            {knownHosts.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No host keys stored yet. Fingerprints will be recorded after explicit TOFU approval during full SSH sessions.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-y-auto text-xs">
                {knownHosts.map((kh) => (
                  <li key={kh.id} className="flex items-center justify-between py-2.5">
                    <div className="min-w-0">
                      <div className="font-mono font-medium">{kh.host}:{kh.port} ({kh.key_type})</div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground">
                        {kh.fingerprint_sha256}
                      </div>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => handleRemoveKnownHost(kh)}>
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
