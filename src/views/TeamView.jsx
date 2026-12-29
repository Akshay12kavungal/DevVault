import React, { useEffect, useState } from "react";
import {
  Users,
  Plus,
  Building2,
  Mail,
  UserCheck,
  UserX,
  Trash2,
  Check,
  X,
  AlertTriangle,
  Info,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatTimestamp } from "@/lib/utils";

const ROLES = [
  { value: "owner", label: "Owner", desc: "Full organization control" },
  { value: "admin", label: "Admin", desc: "Manage projects & invite users" },
  { value: "developer", label: "Developer", desc: "Access authorized secrets" },
  { value: "viewer", label: "Viewer", desc: "Non-sensitive metadata only" },
];

export function TeamView() {
  const [orgs, setOrgs] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const [orgFormOpen, setOrgFormOpen] = useState(false);
  const [orgForm, setOrgForm] = useState({
    name: "",
    description: "",
    owner_name: "",
    owner_email: "",
  });

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: "", role: "developer" });

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const loadOrgDetails = async (orgId) => {
    if (!orgId || !isTauriRuntime()) {
      setMembers([]);
      setInvitations([]);
      return;
    }
    try {
      const [m, inv] = await Promise.all([
        tauriApi.listTeamMembers(orgId),
        tauriApi.listInvitations(orgId),
      ]);
      setMembers(m);
      setInvitations(inv);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load team details.");
    }
  };

  const loadOrgs = async (preferredId = null) => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await tauriApi.listOrganizations();
      setOrgs(list);
      const nextId =
        preferredId && list.some((o) => o.id === preferredId)
          ? preferredId
          : selectedOrgId && list.some((o) => o.id === selectedOrgId)
          ? selectedOrgId
          : list[0]?.id || "";
      setSelectedOrgId(nextId);
      await loadOrgDetails(nextId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to load organizations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrgs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedOrgId) {
      loadOrgDetails(selectedOrgId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrgId]);

  const handleCreateOrg = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await tauriApi.createOrganization(orgForm);
      setOrgForm({ name: "", description: "", owner_name: "", owner_email: "" });
      setOrgFormOpen(false);
      showNotice(`Created organization "${created.name}".`);
      await loadOrgs(created.id);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to create organization.");
    }
  };

  const handleDeleteOrg = async () => {
    const org = orgs.find((o) => o.id === selectedOrgId);
    if (!org) return;
    if (!window.confirm(`Delete organization "${org.name}" and all its local members/invitations?`)) {
      return;
    }
    try {
      await tauriApi.deleteOrganization(org.id);
      showNotice(`Deleted organization "${org.name}".`);
      await loadOrgs("");
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to delete organization.");
    }
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await tauriApi.inviteMember({
        organization_id: selectedOrgId,
        email: inviteForm.email,
        role: inviteForm.role,
      });
      setInviteForm({ email: "", role: "developer" });
      setInviteOpen(false);
      showNotice("Invitation created locally (email delivery requires Phase 4 Django backend).");
      await loadOrgs(selectedOrgId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to create invitation.");
    }
  };

  const handleAcceptInvite = async (id) => {
    try {
      await tauriApi.acceptInvitation(id);
      showNotice("Invitation accepted — member added to organization.");
      await loadOrgs(selectedOrgId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to accept invitation.");
    }
  };

  const handleRevokeInvite = async (id) => {
    try {
      await tauriApi.revokeInvitation(id);
      showNotice("Invitation revoked.");
      await loadOrgs(selectedOrgId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to revoke invitation.");
    }
  };

  const handleRoleChange = async (memberId, role) => {
    try {
      await tauriApi.updateMemberRole(memberId, role);
      showNotice(`Updated member role to ${role}.`);
      await loadOrgDetails(selectedOrgId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to update role.");
    }
  };

  const handleToggleStatus = async (member) => {
    try {
      const status = await tauriApi.toggleMemberStatus(member.id);
      showNotice(
        status === "revoked"
          ? `Revoked "${member.email}". Remember to rotate shared secrets if they had offline copies.`
          : `Restored "${member.email}".`
      );
      await loadOrgs(selectedOrgId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to update member status.");
    }
  };

  const selectedOrg = orgs.find((o) => o.id === selectedOrgId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Team Management</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Manage organizations, team roles (Owner, Admin, Developer, Viewer), and invitations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setOrgFormOpen(true)}>
            <Building2 className="h-3.5 w-3.5" />
            New Organization
          </Button>
          <Button
            size="sm"
            onClick={() => setInviteOpen(true)}
            disabled={!selectedOrgId}
          >
            <Plus className="h-3.5 w-3.5" />
            Invite Member
          </Button>
        </div>
      </div>

      {/* Honest local-first notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-accent/40 px-4 py-2.5 text-xs text-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          Records are saved locally in SQLite right now. Email invitation delivery, multi-user login, and encrypted team secret sync activate with the <strong>Django backend (Phases 4–5)</strong>.
        </span>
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

      {/* New Organization Form */}
      {orgFormOpen && (
        <Card className="border-primary/40">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Create Organization</CardTitle>
              <CardDescription>Sets up a local organization with you as Owner.</CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setOrgFormOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateOrg} className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Organization Name</label>
                <input
                  type="text"
                  value={orgForm.name}
                  onChange={(e) => setOrgForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Acme Engineering"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Description (optional)</label>
                <input
                  type="text"
                  value={orgForm.description}
                  onChange={(e) => setOrgForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Platform & backend team"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Owner Name (optional)</label>
                <input
                  type="text"
                  value={orgForm.owner_name}
                  onChange={(e) => setOrgForm((f) => ({ ...f, owner_name: e.target.value }))}
                  placeholder="Local Owner"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Owner Email (optional)</label>
                <input
                  type="email"
                  value={orgForm.owner_email}
                  onChange={(e) => setOrgForm((f) => ({ ...f, owner_email: e.target.value }))}
                  placeholder="owner@company.com"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="flex justify-end gap-2 md:col-span-2 pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => setOrgFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Create Organization
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Invite Member Form */}
      {inviteOpen && selectedOrg && (
        <Card className="border-primary/40">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Invite Member to {selectedOrg.name}</CardTitle>
              <CardDescription>Assign a role before sending or accepting the invite.</CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setInviteOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleInvite} className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium">Email Address</label>
                <input
                  type="email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="teammate@company.com"
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Role</label>
                <select
                  value={inviteForm.role}
                  onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value }))}
                  className="h-9 w-full rounded-md border border-input bg-surface-elevated px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label} — {r.desc}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 md:col-span-3 pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => setInviteOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  <Mail className="h-3.5 w-3.5" />
                  Create Invitation
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {!loading && orgs.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No organizations yet"
          description="Create an organization to add team members, assign RBAC roles, and manage invitations."
          action={
            <Button size="sm" onClick={() => setOrgFormOpen(true)}>
              <Building2 className="h-3.5 w-3.5" />
              Create First Organization
            </Button>
          }
        />
      ) : (
        <>
          {/* Org switcher */}
          {orgs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  className="h-9 rounded-md border border-input bg-surface px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.member_count} active · {o.pending_invites} pending)
                    </option>
                  ))}
                </select>
                {selectedOrg?.description && (
                  <span className="text-xs text-muted-foreground hidden md:inline">
                    {selectedOrg.description}
                  </span>
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={handleDeleteOrg}>
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                Delete Org
              </Button>
            </div>
          )}

          {/* Members */}
          <Card>
            <CardHeader>
              <CardTitle>Members</CardTitle>
              <CardDescription>Assign roles or revoke access for organization members.</CardDescription>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{m.full_name}</span>
                      <Badge variant={m.status === "active" ? "success" : "destructive"}>
                        {m.status}
                      </Badge>
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={m.role}
                      onChange={(e) => handleRoleChange(m.id, e.target.value)}
                      className="h-8 rounded-md border border-input bg-surface-elevated px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleToggleStatus(m)}
                      title={m.status === "active" ? "Revoke member" : "Restore member"}
                    >
                      {m.status === "active" ? (
                        <UserX className="h-4 w-4 text-destructive" />
                      ) : (
                        <UserCheck className="h-4 w-4 text-success" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Invitations */}
          <Card>
            <CardHeader>
              <CardTitle>Invitations</CardTitle>
              <CardDescription>Pending, accepted, and revoked invitations for this organization.</CardDescription>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {invitations.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-muted-foreground">
                  No invitations yet. Click &ldquo;Invite Member&rdquo; above to add one.
                </div>
              ) : (
                invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-medium text-foreground">
                          {inv.email}
                        </span>
                        <Badge variant="default">{inv.role}</Badge>
                        <Badge
                          variant={
                            inv.status === "accepted"
                              ? "success"
                              : inv.status === "pending"
                              ? "warning"
                              : "destructive"
                          }
                        >
                          {inv.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        Sent {formatTimestamp(inv.created_at)} · Expires {inv.expires_at.slice(0, 10)}
                      </div>
                    </div>
                    {inv.status === "pending" && (
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleAcceptInvite(inv.id)}
                        >
                          Accept
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRevokeInvite(inv.id)}
                        >
                          Revoke
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
