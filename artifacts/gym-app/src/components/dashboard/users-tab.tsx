import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/auth-context";
import {
  ALL_TABS, TAB_LABELS, ROLE_LABELS, ROLE_BADGE_COLORS,
  type RoleName, type TabKey, type TabPerm, type UserPermissions,
} from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Plus, Edit2, Trash2, KeyRound, ToggleLeft, ToggleRight,
  Loader2, RefreshCw, ShieldCheck, Eye, EyeOff, X, Check,
} from "lucide-react";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: RoleName;
  customPermissions: UserPermissions;
  status: "active" | "inactive";
  createdAt: string;
  lastLogin: string | null;
}

interface RolePreset {
  key: string;
  label: string;
  defaultPermissions: UserPermissions;
}

const ROLES: RoleName[] = ["admin", "manager", "frontDesk", "cashier", "trainer"];

const PERM_GROUPS = [
  { group: "Operations", tabs: ["dashboard","onboarding","qr-studio","packages"] as TabKey[] },
  { group: "Finance", tabs: ["financials","cash-audit","forecasting"] as TabKey[] },
  { group: "Access & Members", tabs: ["access","attendance","members","cards"] as TabKey[] },
  { group: "Administration", tabs: ["marketing","change-requests","team","logs","users"] as TabKey[] },
];

/* ── helpers ── */
function fmt(iso: string | null) {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function mergedPerms(role: RoleName, custom: UserPermissions, presets: RolePreset[]): UserPermissions {
  const base = presets.find((p) => p.key === role)?.defaultPermissions ?? {};
  return { ...base, ...custom };
}

/* ── Permission editor ── */
function PermEditor({
  role, custom, presets, onChange,
}: {
  role: RoleName;
  custom: UserPermissions;
  presets: RolePreset[];
  onChange: (p: UserPermissions) => void;
}) {
  const effective = mergedPerms(role, custom, presets);
  const basePreset = presets.find((p) => p.key === role)?.defaultPermissions ?? {};

  function toggle(tab: TabKey, field: keyof TabPerm) {
    const cur: TabPerm = { ...(effective[tab] ?? { view: false, edit: false, manage: false }) };
    cur[field] = !cur[field];
    if (field === "view" && !cur.view) { cur.edit = false; cur.manage = false; }
    if (field === "edit" && cur.edit) cur.view = true;
    if (field === "manage" && cur.manage) { cur.view = true; cur.edit = true; }
    const base = basePreset[tab] ?? { view: false, edit: false, manage: false };
    const isDefault = cur.view === base.view && cur.edit === base.edit && cur.manage === base.manage;
    const next = { ...custom };
    if (isDefault) { delete next[tab]; } else { next[tab] = cur; }
    onChange(next);
  }

  return (
    <div className="space-y-4 mt-3">
      {PERM_GROUPS.map(({ group, tabs }) => (
        <div key={group}>
          <div className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground/60 mb-2">{group}</div>
          <div className="space-y-1">
            {tabs.map((tab) => {
              const p = effective[tab] ?? { view: false, edit: false, manage: false };
              const isCustom = !!custom[tab];
              return (
                <div key={tab} className={`flex items-center gap-2 px-2 py-1.5 rounded-sm ${isCustom ? "bg-primary/5 border border-primary/10" : ""}`}>
                  <span className={`flex-1 font-mono text-xs ${p.view ? "text-foreground" : "text-muted-foreground/40 line-through"}`}>
                    {TAB_LABELS[tab]}
                  </span>
                  {(["view","edit","manage"] as const).map((field) => (
                    <button
                      key={field}
                      onClick={() => toggle(tab, field)}
                      className={`font-mono text-[9px] uppercase px-2 py-0.5 rounded-sm border transition-all ${
                        p[field]
                          ? field === "view" ? "bg-blue-500/20 text-blue-400 border-blue-500/30"
                          : field === "edit" ? "bg-amber-500/20 text-amber-400 border-amber-500/30"
                          : "bg-primary/20 text-primary border-primary/30"
                          : "border-border text-muted-foreground/30 hover:text-muted-foreground"
                      }`}
                    >
                      {field}
                    </button>
                  ))}
                  {isCustom && (
                    <span className="font-mono text-[8px] text-primary/60 ml-1">custom</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── User Form Dialog ── */
function UserDialog({
  editing, presets, token, onClose, onSaved,
}: {
  editing: UserRow | null;
  presets: RolePreset[];
  token: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [username, setUsername] = useState(editing?.username ?? "");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState<RoleName>(editing?.role ?? "frontDesk");
  const [custom, setCustom] = useState<UserPermissions>(editing?.customPermissions ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!name.trim() || (!editing && (!username.trim() || !password))) {
      setError("Name, username and password are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const url = editing ? `/api/users/${editing.id}` : "/api/users";
      const method = editing ? "PUT" : "POST";
      const body = editing
        ? { name, role, customPermissions: custom }
        : { name, username: username.trim().toLowerCase(), password, role, customPermissions: custom };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify(body),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-sm w-full max-w-xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h3 className="font-mono text-sm font-bold text-foreground uppercase tracking-wider">
            {editing ? "Edit User" : "Add User"}
          </h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        <ScrollArea className="flex-1">
          <div className="px-5 py-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Full Name</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Maria Santos" className="font-mono text-sm" />
              </div>
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Username</label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. maria.santos"
                  disabled={!!editing}
                  className="font-mono text-sm disabled:opacity-50"
                />
              </div>
            </div>

            {!editing && (
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Password</label>
                <div className="relative">
                  <Input
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Temporary password"
                    className="font-mono text-sm pr-9"
                  />
                  <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                    {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Role</label>
              <div className="flex flex-wrap gap-2">
                {ROLES.map((r) => (
                  <button
                    key={r}
                    onClick={() => { setRole(r); setCustom({}); }}
                    className={`font-mono text-xs px-3 py-1.5 rounded-sm border transition-all ${
                      role === r ? ROLE_BADGE_COLORS[r] : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Permissions — <span className="text-primary/60">customise per-tab access</span>
              </label>
              <PermEditor role={role} custom={custom} presets={presets} onChange={setCustom} />
            </div>

            {error && (
              <div className="font-mono text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-sm px-3 py-2">
                {error}
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="flex gap-2 px-5 py-4 border-t border-border flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1 font-mono text-xs rounded-none">Cancel</Button>
          <Button onClick={() => void handleSave()} disabled={saving} className="flex-1 font-mono text-xs rounded-none bg-primary text-black hover:bg-primary/90">
            {saving ? <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Saving…</> : <><Check className="h-3.5 w-3.5 mr-2" />Save User</>}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Reset Password Dialog ── */
function ResetPwDialog({
  user, token, onClose,
}: { user: UserRow; token: string | null; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleReset() {
    if (pw.length < 4) { setError("Min 4 characters"); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ password: pw }),
      });
      if (!res.ok) { const d = await res.json() as { error?: string }; throw new Error(d.error); }
      setDone(true);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-sm w-full max-w-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-mono text-sm font-bold uppercase tracking-wider">Reset Password</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <p className="font-mono text-xs text-muted-foreground">Set a new password for <span className="text-foreground font-bold">{user.name}</span></p>
        {done ? (
          <div className="font-mono text-xs text-primary bg-primary/10 border border-primary/20 rounded-sm px-3 py-2 flex items-center gap-2">
            <Check className="h-3.5 w-3.5" /> Password updated successfully
          </div>
        ) : (
          <>
            <div className="relative">
              <Input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" className="font-mono text-sm pr-9" />
              <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {error && <p className="font-mono text-xs text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose} className="flex-1 font-mono text-xs rounded-none">Cancel</Button>
              <Button onClick={() => void handleReset()} disabled={saving} className="flex-1 font-mono text-xs rounded-none bg-primary text-black hover:bg-primary/90">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Reset"}
              </Button>
            </div>
          </>
        )}
        {done && <Button onClick={onClose} className="w-full font-mono text-xs rounded-none">Close</Button>}
      </div>
    </div>
  );
}

/* ── Main Tab ── */
export default function UsersTab() {
  const { token } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [presets, setPresets] = useState<RolePreset[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialog, setDialog] = useState<"add" | UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);

  function load() {
    setLoading(true);
    Promise.all([
      fetch("/api/users", { headers: { Authorization: `Bearer ${token ?? ""}` } }).then((r) => r.json()),
      fetch("/api/users/roles", { headers: { Authorization: `Bearer ${token ?? ""}` } }).then((r) => r.json()),
    ])
      .then(([ud, rd]: [{ users?: UserRow[] }, { roles?: RolePreset[] }]) => {
        setUsers(ud.users ?? []);
        setPresets(rd.roles ?? []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [token]);

  async function toggleStatus(u: UserRow) {
    const status = u.status === "active" ? "inactive" : "active";
    await fetch(`/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ status }),
    });
    load();
  }

  async function handleDelete(u: UserRow) {
    if (!confirm(`Delete ${u.name}? This cannot be undone.`)) return;
    await fetch(`/api/users/${u.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token ?? ""}` },
    });
    load();
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">User Management</h2>
          <p className="text-muted-foreground font-mono text-sm">Manage logins, roles &amp; permissions for all staff</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="text-muted-foreground hover:text-primary">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <Button
            onClick={() => setDialog("add")}
            className="bg-primary text-black hover:bg-primary/90 font-mono text-xs uppercase tracking-wider rounded-none h-9 px-4"
          >
            <Plus className="h-3.5 w-3.5 mr-2" /> Add User
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3">
        {(["admin","manager","frontDesk","cashier"] as RoleName[]).map((role) => {
          const count = users.filter((u) => u.role === role && u.status === "active").length;
          return (
            <div key={role} className="border border-border bg-card rounded-sm p-3 text-center">
              <div className="text-2xl font-display font-bold text-foreground">{count}</div>
              <div className={`text-[10px] font-mono uppercase tracking-wider mt-1 ${ROLE_BADGE_COLORS[role].split(" ")[1]}`}>
                {ROLE_LABELS[role]}
              </div>
            </div>
          );
        })}
      </div>

      {/* Table */}
      <div className="border border-border rounded-sm bg-card overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-0 divide-y divide-border">
          {/* Header */}
          <div className="contents">
            {["User","Role","Status","Last Login","Actions"].map((h) => (
              <div key={h} className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground/60 bg-card/50">
                {h}
              </div>
            ))}
          </div>

          {/* Rows */}
          {loading ? (
            <div className="col-span-5 flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : users.length === 0 ? (
            <div className="col-span-5 flex flex-col items-center justify-center py-12 gap-2">
              <ShieldCheck className="h-10 w-10 text-muted-foreground/20" />
              <p className="font-mono text-xs text-muted-foreground">No users yet</p>
            </div>
          ) : (
            users.map((u) => (
              <>
                <div key={`${u.id}-user`} className="px-4 py-3 flex items-center gap-3">
                  <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center flex-shrink-0">
                    <span className="font-mono font-bold text-primary text-[10px]">{u.name.charAt(0).toUpperCase()}</span>
                  </div>
                  <div>
                    <div className="font-mono text-sm text-foreground font-bold">{u.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">@{u.username}</div>
                  </div>
                </div>
                <div key={`${u.id}-role`} className="px-4 py-3 flex items-center">
                  <span className={`font-mono text-[10px] px-2 py-0.5 rounded-sm border ${ROLE_BADGE_COLORS[u.role]}`}>
                    {ROLE_LABELS[u.role]}
                  </span>
                </div>
                <div key={`${u.id}-status`} className="px-4 py-3 flex items-center">
                  <span className={`font-mono text-[10px] uppercase ${u.status === "active" ? "text-primary" : "text-muted-foreground"}`}>
                    {u.status}
                  </span>
                </div>
                <div key={`${u.id}-login`} className="px-4 py-3 flex items-center">
                  <span className="font-mono text-[10px] text-muted-foreground">{fmt(u.lastLogin)}</span>
                </div>
                <div key={`${u.id}-actions`} className="px-4 py-3 flex items-center gap-1.5">
                  <button
                    onClick={() => setDialog(u)}
                    title="Edit"
                    className="p-1.5 text-muted-foreground hover:text-primary transition-colors"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setResetTarget(u)}
                    title="Reset password"
                    className="p-1.5 text-muted-foreground hover:text-amber-400 transition-colors"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void toggleStatus(u)}
                    title={u.status === "active" ? "Deactivate" : "Activate"}
                    className={`p-1.5 transition-colors ${u.status === "active" ? "text-muted-foreground hover:text-destructive" : "text-muted-foreground hover:text-primary"}`}
                  >
                    {u.status === "active"
                      ? <ToggleRight className="h-3.5 w-3.5" />
                      : <ToggleLeft className="h-3.5 w-3.5" />
                    }
                  </button>
                  <button
                    onClick={() => void handleDelete(u)}
                    title="Delete"
                    className="p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            ))
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-[10px] font-mono text-muted-foreground">
        <span><span className="text-blue-400">View</span> — can open the tab</span>
        <span><span className="text-amber-400">Edit</span> — can create &amp; update records</span>
        <span><span className="text-primary">Manage</span> — can delete, bulk ops &amp; settings</span>
      </div>

      {/* Dialogs */}
      {dialog !== null && (
        <UserDialog
          editing={dialog === "add" ? null : dialog}
          presets={presets}
          token={token}
          onClose={() => setDialog(null)}
          onSaved={() => { setDialog(null); load(); }}
        />
      )}
      {resetTarget && (
        <ResetPwDialog user={resetTarget} token={token} onClose={() => { setResetTarget(null); }} />
      )}
    </div>
  );
}
