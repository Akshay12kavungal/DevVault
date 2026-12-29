import React, { useState } from "react";
import { Lock, ShieldCheck, Eye, EyeOff, AlertTriangle, Loader2 } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriApi } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

export function VaultGate({ onUnlocked }) {
  const { vaultStatus, refreshDashboard } = useAppStore();
  const isSetup = !vaultStatus?.is_initialized;

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 8) {
        setError("Master password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    } else if (!password) {
      setError("Enter your master password to unlock.");
      return;
    }

    setSubmitting(true);
    try {
      if (isSetup) {
        await tauriApi.createVault(password);
      } else {
        await tauriApi.unlockVault(password);
      }
      setPassword("");
      setConfirmPassword("");
      await refreshDashboard();
      if (onUnlocked) onUnlocked();
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Vault authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-8">
      <Card>
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/30">
            {isSetup ? <ShieldCheck className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
          </div>
          <CardTitle className="text-base">
            {isSetup ? "Create Your Local Vault" : "Unlock DevVault"}
          </CardTitle>
          <CardDescription>
            {isSetup
              ? "Your master password derives an Argon2id key that encrypts your local AES-256-GCM vault. It is never stored."
              : "Enter your master password to decrypt secrets into memory."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground" htmlFor="master-password">
                Master Password
              </label>
              <div className="relative">
                <input
                  id="master-password"
                  type={showPassword ? "text" : "password"}
                  autoFocus
                  autoComplete={isSetup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetup ? "Minimum 8 characters" : "Enter master password"}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 pr-9 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground" htmlFor="confirm-password">
                    Confirm Master Password
                  </label>
                  <input
                    id="confirm-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter master password"
                    className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-2.5 text-[11px] leading-relaxed text-foreground">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  <span>
                    DevVault cannot recover a forgotten master password. Store it safely in a password manager or offline backup.
                  </span>
                </div>
              </>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {error}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSetup ? "Create Encrypted Vault" : "Unlock Vault"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
