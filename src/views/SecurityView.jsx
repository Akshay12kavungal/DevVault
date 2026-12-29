import React, { useState } from "react";
import { Lock, KeyRound, ShieldCheck, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

export function SecurityView() {
  const { vaultStatus, refreshDashboard, settings } = useAppStore();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const handleLock = async () => {
    try {
      await tauriApi.lockVault();
      await refreshDashboard();
      setFeedback({ type: "success", text: "Vault locked and key material cleared from memory." });
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ type: "error", text: "New password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setFeedback({ type: "error", text: "New passwords do not match." });
      return;
    }
    setSubmitting(true);
    try {
      await tauriApi.changeMasterPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      await refreshDashboard();
      setFeedback({
        type: "success",
        text: "Master password updated and Vault Master Key re-wrapped with a new Argon2id salt.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: typeof err === "string" ? err : err?.message || "Failed to change master password.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Security Settings</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Vault locking, key hierarchy status, and master password management.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={
            feedback.type === "success"
              ? "flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-xs text-foreground"
              : "flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
          }
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Vault status */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Vault Protection Status
            </CardTitle>
            <CardDescription>
              Encryption runs exclusively inside Rust using audited crates.
            </CardDescription>
          </div>
          <Badge variant={vaultStatus?.is_unlocked ? "success" : "warning"}>
            {vaultStatus?.is_initialized
              ? vaultStatus.is_unlocked
                ? "Unlocked"
                : "Locked"
              : "Not Initialized"}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-surface-elevated p-3">
              <div className="text-muted-foreground">Cipher</div>
              <div className="mt-1 font-mono font-semibold text-foreground">AES-256-GCM</div>
            </div>
            <div className="rounded-md border border-border bg-surface-elevated p-3">
              <div className="text-muted-foreground">Key Derivation</div>
              <div className="mt-1 font-mono font-semibold text-foreground">Argon2id (64 MiB)</div>
            </div>
            <div className="rounded-md border border-border bg-surface-elevated p-3">
              <div className="text-muted-foreground">Auto-Lock / Clipboard</div>
              <div className="mt-1 font-mono font-semibold text-foreground">
                {settings.auto_lock_minutes}m / {settings.clipboard_clear_seconds}s
              </div>
            </div>
          </div>

          {vaultStatus?.is_unlocked && (
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={handleLock}>
                <Lock className="h-3.5 w-3.5" />
                Lock Vault Now
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Change master password */}
      {vaultStatus?.is_initialized && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              Change Master Password
            </CardTitle>
            <CardDescription>
              Re-wraps your Vault Master Key (VMK) using a fresh 32-byte Argon2id salt without modifying secret histories.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePassword} className="space-y-3 max-w-md">
              <div className="space-y-1">
                <label className="text-xs font-medium">Current Master Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">New Master Password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Confirm New Master Password</label>
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Update Master Password
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
