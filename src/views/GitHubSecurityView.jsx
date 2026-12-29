import React, { useEffect, useState } from "react";
import {
  ShieldAlert,
  Search,
  FolderSearch,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Info,
  Loader2,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { useAppStore } from "@/store/useAppStore";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const SEVERITY_VARIANT = {
  critical: "destructive",
  high: "warning",
  medium: "primary",
  low: "default",
};

export function GitHubSecurityView() {
  const { refreshDashboard } = useAppStore();
  const [findings, setFindings] = useState([]);
  const [targetPath, setTargetPath] = useState("");
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const loadFindings = async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await tauriApi.listSecurityFindings();
      setFindings(list);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load findings.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFindings();
  }, []);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleScan = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!targetPath.trim()) {
      setError("Enter a local repository folder or file path to scan.");
      return;
    }
    setScanning(true);
    try {
      const res = await tauriApi.scanLocalPath(targetPath.trim());
      showNotice(
        `Scanned ${res.files_scanned} file(s) — found ${res.findings_added} potential credential leak(s).`
      );
      await Promise.all([loadFindings(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    setError(null);
    try {
      await tauriApi.updateFindingStatus(id, status);
      await Promise.all([loadFindings(), refreshDashboard()]);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to update finding.");
    }
  };

  const handleClearResolved = async () => {
    try {
      const removed = await tauriApi.clearResolvedFindings();
      showNotice(`Cleared ${removed} resolved / false-positive finding(s).`);
      await loadFindings();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to clear findings.");
    }
  };

  const openCount = findings.filter((f) => f.status === "open").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">GitHub Security & Secret Scanner</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Scan local repositories, folders, or `.env` files for accidentally hardcoded credentials before pushing to GitHub.
          </p>
        </div>
        {findings.some((f) => f.status === "resolved" || f.status === "false_positive") && (
          <Button variant="secondary" size="sm" onClick={handleClearResolved}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear Resolved
          </Button>
        )}
      </div>

      {/* Honest scope note */}
      <div className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-accent/40 px-4 py-2.5 text-xs text-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          <strong>Local repository scanning works right now</strong> (AWS keys, GitHub tokens, Stripe live keys, OpenAI keys, private keys, and DB URLs with passwords — raw matches are always masked). Remote GitHub OAuth account linking activates with the <strong>Django backend (Phase 6)</strong>.
        </span>
      </div>

      {/* Scan form */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FolderSearch className="h-4 w-4 text-primary" />
            Scan Local Folder or File
          </CardTitle>
          <CardDescription>
            Automatically skips `node_modules`, `.git`, `target`, `dist`, `build`, `__pycache__`, and `.venv`. Never modifies or rotates credentials automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleScan} className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={targetPath}
                onChange={(e) => setTargetPath(e.target.value)}
                placeholder="/home/akshay/projects/my-app  or  /path/to/.env"
                className="h-9 w-full rounded-md border border-input bg-surface-elevated pl-9 pr-3 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <Button type="submit" size="sm" disabled={scanning} className="h-9 px-4">
              {scanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Run Scan
            </Button>
          </form>
        </CardContent>
      </Card>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-xs text-foreground">
          <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Findings list */}
      {!loading && findings.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No security findings"
          description="Enter a local project folder or file path above and run a scan to detect accidentally exposed API keys, tokens, or database credentials."
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Security Findings</CardTitle>
              <CardDescription>
                {openCount} open finding(s) out of {findings.length} total
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0 divide-y divide-border">
            {findings.map((f) => (
              <div
                key={f.id}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={SEVERITY_VARIANT[f.severity] || "default"}>
                      {f.severity}
                    </Badge>
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {f.rule_id}
                    </span>
                    <Badge
                      variant={
                        f.status === "open"
                          ? "warning"
                          : f.status === "resolved"
                          ? "success"
                          : "default"
                      }
                    >
                      {f.status.replace("_", " ")}
                    </Badge>
                  </div>
                  <div className="break-all font-mono text-[11px] text-muted-foreground">
                    {f.file_path}:{f.line_number}
                  </div>
                  <div className="text-xs text-foreground">{f.match_preview}</div>
                  <div className="text-[11px] text-muted-foreground/80">
                    Detected {formatTimestamp(f.detected_at)}
                  </div>
                </div>

                <div className="shrink-0">
                  <select
                    value={f.status}
                    onChange={(e) => handleStatusChange(f.id, e.target.value)}
                    className="h-8 rounded-md border border-input bg-surface-elevated px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="open">Open</option>
                    <option value="acknowledged">Acknowledged</option>
                    <option value="resolved">Resolved</option>
                    <option value="false_positive">False Positive</option>
                  </select>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
