import React, { useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

export function AuditLogView() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadLogs = async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await tauriApi.listAuditLogs(150);
      setLogs(items);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Access History</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Local security audit trail. Plaintext secret values are never stored in audit logs.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadLogs} disabled={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {!loading && logs.length === 0 ? (
        <EmptyState
          icon={History}
          title="No audit events recorded yet"
          description="Create or unlock your vault in Secrets Vault to start recording security events here."
        />
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">Detail</th>
                  <th className="px-4 py-2.5 font-medium">Result</th>
                  <th className="px-4 py-2.5 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5 font-mono font-medium text-foreground whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{log.detail || "—"}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Badge
                        variant={
                          log.result === "success"
                            ? "success"
                            : log.result === "denied"
                            ? "warning"
                            : "destructive"
                        }
                      >
                        {log.result}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-muted-foreground whitespace-nowrap">
                      {formatTimestamp(log.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
