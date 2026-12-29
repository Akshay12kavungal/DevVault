import React, { useEffect, useState } from "react";
import {
  FolderOpen,
  Folder,
  FileText,
  ArrowUp,
  RefreshCw,
  Upload,
  Download,
  FolderPlus,
  Trash2,
  Pencil,
  Save,
  X,
  AlertTriangle,
  Check,
  Loader2,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

function formatBytes(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileManagerView() {
  const [localListing, setLocalListing] = useState({ current_path: "", parent_path: null, entries: [] });
  const [localLoading, setLocalLoading] = useState(true);

  const [servers, setServers] = useState([]);
  const [selectedServerId, setSelectedServerId] = useState("");
  const [remotePathInput, setRemotePathInput] = useState("/");
  const [remoteListing, setRemoteListing] = useState({ current_path: "/", parent_path: null, entries: [] });
  const [remoteLoading, setRemoteLoading] = useState(false);

  const [editor, setEditor] = useState(null); // { path, content, saving }
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const loadLocal = async (path = null) => {
    if (!isTauriRuntime()) {
      setLocalLoading(false);
      return;
    }
    setLocalLoading(true);
    setError(null);
    try {
      const res = await tauriApi.listLocalDir(path);
      setLocalListing(res);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to read local directory.");
    } finally {
      setLocalLoading(false);
    }
  };

  const loadRemote = async (serverId = selectedServerId, path = remotePathInput) => {
    if (!serverId) return;
    setRemoteLoading(true);
    setError(null);
    try {
      const res = await tauriApi.listRemoteDir(serverId, path);
      setRemoteListing(res);
      setRemotePathInput(res.current_path);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to list remote directory.");
    } finally {
      setRemoteLoading(false);
    }
  };

  useEffect(() => {
    loadLocal(null);
    if (!isTauriRuntime()) return;
    tauriApi
      .listServers()
      .then((list) => {
        setServers(list);
        if (list.length > 0) setSelectedServerId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const handleCreateLocalFolder = async () => {
    const name = window.prompt("New folder name:");
    if (!name?.trim()) return;
    const sep = localListing.current_path.includes("\\") ? "\\" : "/";
    const full = `${localListing.current_path.replace(/[\\/]+$/, "")}${sep}${name.trim()}`;
    try {
      await tauriApi.createLocalDir(full);
      await loadLocal(localListing.current_path);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRenameLocal = async (entry) => {
    const name = window.prompt("Rename to:", entry.name);
    if (!name?.trim() || name.trim() === entry.name) return;
    const sep = entry.path.includes("\\") ? "\\" : "/";
    const dir = entry.path.slice(0, entry.path.lastIndexOf(sep));
    try {
      await tauriApi.renameLocalEntry(entry.path, `${dir}${sep}${name.trim()}`);
      await loadLocal(localListing.current_path);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDeleteLocal = async (entry) => {
    if (!window.confirm(`Delete "${entry.name}"? This cannot be undone.`)) return;
    try {
      await tauriApi.deleteLocalEntry(entry.path);
      await loadLocal(localListing.current_path);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleOpenEditor = async (entry) => {
    try {
      const content = await tauriApi.readLocalTextFile(entry.path);
      setEditor({ path: entry.path, name: entry.name, content, saving: false });
    } catch (err) {
      setError(String(err));
    }
  };

  const handleSaveEditor = async () => {
    if (!editor) return;
    setEditor((prev) => ({ ...prev, saving: true }));
    try {
      await tauriApi.writeLocalTextFile(editor.path, editor.content);
      showNotice(`Saved ${editor.name}`);
      setEditor(null);
      await loadLocal(localListing.current_path);
    } catch (err) {
      setError(String(err));
      setEditor((prev) => ({ ...prev, saving: false }));
    }
  };

  const handleUpload = async (entry) => {
    if (!selectedServerId) {
      setError("Select a remote server first.");
      return;
    }
    const srv = servers.find((s) => s.id === selectedServerId);
    if (srv?.environment_kind === "production") {
      if (!window.confirm(`Upload "${entry.name}" to PRODUCTION server "${srv.name}" (${remoteListing.current_path})?`)) {
        return;
      }
    }
    setError(null);
    try {
      const msg = await tauriApi.uploadFileScp(selectedServerId, entry.path, remoteListing.current_path);
      showNotice(msg);
      await loadRemote(selectedServerId, remoteListing.current_path);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDownload = async (entry) => {
    if (!selectedServerId) return;
    setError(null);
    try {
      const msg = await tauriApi.downloadFileScp(selectedServerId, entry.path, localListing.current_path);
      showNotice(msg);
      await loadLocal(localListing.current_path);
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">File Manager</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Dual-pane local &amp; remote file browser with SSH/SCP transfers and built-in text editor.
        </p>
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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Local Pane */}
        <Card className="flex flex-col">
          <CardHeader className="pb-2.5">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FolderOpen className="h-4 w-4 text-primary" />
                Local Computer
              </CardTitle>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={!localListing.parent_path}
                  onClick={() => loadLocal(localListing.parent_path)}
                  title="Parent folder"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" onClick={handleCreateLocalFolder} title="New folder">
                  <FolderPlus className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => loadLocal(localListing.current_path)} title="Refresh">
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="truncate rounded border border-border bg-surface-elevated px-2 py-1 font-mono text-[11px] text-muted-foreground">
              {localListing.current_path || "—"}
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            {localLoading ? (
              <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading local files...
              </div>
            ) : (
              <ul className="max-h-[420px] divide-y divide-border overflow-y-auto text-xs">
                {localListing.entries.map((entry) => (
                  <li key={entry.path} className="flex items-center justify-between gap-2 py-1.5 hover:bg-surface-hover px-1.5 rounded">
                    <button
                      type="button"
                      onClick={() => (entry.is_dir ? loadLocal(entry.path) : handleOpenEditor(entry))}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {entry.is_dir ? (
                        <Folder className="h-3.5 w-3.5 text-primary shrink-0" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </button>
                    <span className="hidden sm:inline font-mono text-[10px] text-muted-foreground shrink-0">
                      {entry.is_dir ? "dir" : formatBytes(entry.size)}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {!entry.is_dir && selectedServerId && (
                        <Button variant="ghost" size="icon" onClick={() => handleUpload(entry)} title="Upload via SCP">
                          <Upload className="h-3 w-3 text-primary" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" onClick={() => handleRenameLocal(entry)} title="Rename">
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDeleteLocal(entry)} title="Delete">
                        <Trash2 className="h-3 w-3 text-destructive" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Remote Pane */}
        <Card className="flex flex-col">
          <CardHeader className="pb-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FolderOpen className="h-4 w-4 text-primary" />
                Remote Server
              </CardTitle>
              <select
                value={selectedServerId}
                onChange={(e) => setSelectedServerId(e.target.value)}
                className="h-7 rounded-md border border-border bg-surface-elevated px-2 text-xs text-foreground"
              >
                {servers.length === 0 ? (
                  <option value="">No servers configured</option>
                ) : (
                  servers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))
                )}
              </select>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadRemote(selectedServerId, remotePathInput);
              }}
              className="flex items-center gap-1.5"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!remoteListing.parent_path}
                onClick={() => loadRemote(selectedServerId, remoteListing.parent_path)}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <input
                value={remotePathInput}
                onChange={(e) => setRemotePathInput(e.target.value)}
                placeholder="/root or /var/www"
                className="h-7 flex-1 rounded border border-border bg-surface-elevated px-2 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              />
              <Button type="submit" size="sm" variant="secondary" disabled={!selectedServerId || remoteLoading}>
                {remoteLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : "Browse"}
              </Button>
            </form>
          </CardHeader>
          <CardContent className="flex-1">
            {remoteListing.entries.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Select a server and click Browse to inspect remote files (requires SSH key authentication &amp; trusted host key).
              </p>
            ) : (
              <ul className="max-h-[420px] divide-y divide-border overflow-y-auto text-xs">
                {remoteListing.entries.map((entry) => (
                  <li key={entry.path} className="flex items-center justify-between gap-2 py-1.5 hover:bg-surface-hover px-1.5 rounded">
                    <button
                      type="button"
                      onClick={() => entry.is_dir && loadRemote(selectedServerId, entry.path)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {entry.is_dir ? (
                        <Folder className="h-3.5 w-3.5 text-primary shrink-0" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </button>
                    <Badge variant="default" className="hidden sm:inline-flex font-mono text-[9px]">
                      {entry.permissions}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                      {entry.is_dir ? "dir" : formatBytes(entry.size)}
                    </span>
                    {!entry.is_dir && (
                      <Button variant="ghost" size="icon" onClick={() => handleDownload(entry)} title="Download via SCP">
                        <Download className="h-3 w-3 text-primary" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Text Editor Modal */}
      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="flex h-[80vh] w-full max-w-3xl flex-col rounded-lg border border-border bg-surface p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">{editor.name}</h3>
                <p className="truncate font-mono text-[10px] text-muted-foreground">{editor.path}</p>
              </div>
              <button onClick={() => setEditor(null)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              value={editor.content}
              onChange={(e) => setEditor({ ...editor, content: e.target.value })}
              className="flex-1 rounded-md border border-border bg-surface-elevated p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEditor(null)}>Cancel</Button>
              <Button size="sm" disabled={editor.saving} onClick={handleSaveEditor}>
                <Save className="h-3.5 w-3.5" />
                {editor.saving ? "Saving..." : "Save File"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
