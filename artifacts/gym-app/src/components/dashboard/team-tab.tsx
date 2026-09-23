import { useState, useMemo, useEffect } from "react";
import {
  ShieldCheck, Plus, UserMinus, Search, X, ChevronDown,
  Edit2, CheckCircle, AlertTriangle, RefreshCw, Users,
  Phone, Mail, Key, Wand2, Shield, Clock,
  UserX, UserCheck, Eye, EyeOff, Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import type { RoleName } from "@/lib/permissions";

// ─── Types ────────────────────────────────────────────────────────────────────

type Role = "Super Admin" | "Manager" | "Trainer" | "Front Desk" | "Cashier";
type StaffStatus = "active" | "inactive";

interface StaffMember {
  id: string;
  username: string;
  name: string;
  employeeNo: string;
  role: Role;
  phone: string;
  email: string;
  status: StaffStatus;
  createdAt: string;
  lastLogin: string | null;
}

interface ApiUser {
  id: string;
  username: string;
  name: string;
  role: RoleName;
  status: StaffStatus;
  employeeNo: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  lastLogin: string | null;
}

// ─── Role config ──────────────────────────────────────────────────────────────

const ROLE_CONFIG: Record<Role, {
  color: string; bgColor: string; borderColor: string;
  permissions: string[];
  desc: string;
}> = {
  "Super Admin": {
    color: "text-secondary", bgColor: "bg-secondary/10", borderColor: "border-secondary/40",
    desc: "Full system control",
    permissions: ["All access", "Staff management", "System settings", "Financial reports", "Access hardware", "Audit logs"],
  },
  "Manager": {
    color: "text-primary", bgColor: "bg-primary/10", borderColor: "border-primary/40",
    desc: "Operations oversight",
    permissions: ["Member management", "Attendance reports", "Package management", "Access control", "Change requests", "Marketing"],
  },
  "Trainer": {
    color: "text-amber-400", bgColor: "bg-amber-400/10", borderColor: "border-amber-400/40",
    desc: "Member & session tracking",
    permissions: ["Member lookup", "Attendance view", "Check-in desk", "Schedule management"],
  },
  "Front Desk": {
    color: "text-blue-400", bgColor: "bg-blue-400/10", borderColor: "border-blue-400/40",
    desc: "Reception & check-ins",
    permissions: ["Onboarding", "QR Studio", "Expenses", "Local member sync", "Member Management (view only)", "Group Linker", "Face ID & Fingerprint", "Marketing"],
  },
  "Cashier": {
    color: "text-green-400", bgColor: "bg-green-400/10", borderColor: "border-green-400/40",
    desc: "Finance & transactions",
    permissions: ["Cash audit", "Financials view", "Transaction entry", "Package payments"],
  },
};

const ROLES = Object.keys(ROLE_CONFIG) as Role[];

const ROLE_TO_BACKEND: Record<Role, RoleName> = {
  "Super Admin": "admin",
  "Manager": "manager",
  "Trainer": "trainer",
  "Front Desk": "frontDesk",
  "Cashier": "cashier",
};

const BACKEND_TO_ROLE: Record<RoleName, Role> = {
  admin: "Super Admin",
  manager: "Manager",
  trainer: "Trainer",
  frontDesk: "Front Desk",
  cashier: "Cashier",
};

function toStaffMember(u: ApiUser): StaffMember {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    employeeNo: u.employeeNo ?? "",
    role: BACKEND_TO_ROLE[u.role] ?? "Front Desk",
    phone: u.phone ?? "",
    email: u.email ?? "",
    status: u.status,
    createdAt: u.createdAt,
    lastLogin: u.lastLogin,
  };
}

// ─── Generate employee no ─────────────────────────────────────────────────────

function autoId(existing: string[]): string {
  const nums = existing
    .map((s) => parseInt(s.replace(/\D/g, ""), 10))
    .filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;
  return `STF${String(max + 1).padStart(4, "0")}`;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "Never";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

// ─── Staff form ───────────────────────────────────────────────────────────────

interface FormState {
  name: string; username: string; password: string; employeeNo: string;
  role: Role; phone: string; email: string;
}

const EMPTY_FORM: FormState = { name: "", username: "", password: "", employeeNo: "", role: "Front Desk", phone: "", email: "" };

function StaffForm({
  initial, existingNos, onSave, onCancel, saving, error,
}: {
  initial?: FormState & { id?: string };
  existingNos: string[];
  onSave: (f: FormState) => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  const [f, setF] = useState<FormState>(initial ? { ...initial } : { ...EMPTY_FORM });
  const [showPw, setShowPw] = useState(false);

  const editing = !!initial?.id;
  const set = (k: keyof FormState, v: string) => setF((p) => ({ ...p, [k]: v }));

  const isDuplicate = !editing && f.employeeNo && existingNos.includes(f.employeeNo);
  const canSave = f.name.trim() && f.role && !isDuplicate
    && (editing || (f.username.trim() && f.password.length >= 4));
  const roleCfg = ROLE_CONFIG[f.role];

  return (
    <div className="border border-primary/30 bg-card rounded-sm p-6 space-y-5">
      <div className="flex items-center gap-2">
        <div className={`w-7 h-7 rounded-sm flex items-center justify-center ${roleCfg.bgColor} border ${roleCfg.borderColor}`}>
          <ShieldCheck className={`h-4 w-4 ${roleCfg.color}`} />
        </div>
        <span className="font-display font-bold text-foreground tracking-wide">
          {editing ? "Edit Staff Account" : "Add Staff Account"}
        </span>
        <button onClick={onCancel} className="ml-auto text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Name */}
        <div className="md:col-span-2 space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Full Name *</label>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)}
            placeholder="Maria Santos" className="bg-background border-border font-mono text-sm focus-visible:border-primary"
            data-testid="input-staff-name" />
        </div>

        {/* Username */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Login Username {!editing && "*"}</label>
          <Input
            value={f.username}
            onChange={(e) => set("username", e.target.value)}
            placeholder="maria.santos"
            disabled={editing}
            className="bg-background border-border font-mono text-sm focus-visible:border-primary disabled:opacity-50"
            data-testid="input-staff-username"
          />
        </div>

        {/* Password (create only) */}
        {!editing && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Login Password *</label>
            <div className="relative">
              <Input
                value={f.password}
                onChange={(e) => set("password", e.target.value)}
                type={showPw ? "text" : "password"}
                placeholder="Min 4 characters"
                className="bg-background border-border font-mono text-sm focus-visible:border-primary pr-9"
                data-testid="input-staff-password"
              />
              <button type="button" onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground">
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        {/* Employee No */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Employee No.</label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                value={f.employeeNo}
                onChange={(e) => set("employeeNo", e.target.value)}
                placeholder="STF0001"
                className={`bg-background font-mono text-sm focus-visible:border-primary ${isDuplicate ? "border-destructive" : "border-border"}`}
                data-testid="input-staff-empno"
              />
              {f.employeeNo && (
                <div className={`absolute right-3 top-2.5 ${isDuplicate ? "text-destructive" : "text-primary"}`}>
                  {isDuplicate ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
                </div>
              )}
            </div>
            {!editing && (
              <Button variant="outline" onClick={() => set("employeeNo", autoId(existingNos))}
                className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs flex-shrink-0"
                data-testid="button-auto-staff-id">
                <Wand2 className="h-3.5 w-3.5 mr-1" /> Auto
              </Button>
            )}
          </div>
          {isDuplicate && <p className="text-[10px] font-mono text-destructive">ID already in use</p>}
        </div>

        {/* Role */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Role *</label>
          <div className="relative">
            <select
              value={f.role}
              onChange={(e) => set("role", e.target.value as Role)}
              className="w-full h-9 px-3 pr-8 bg-background border border-border rounded-sm font-mono text-sm text-foreground focus:outline-none focus:border-primary appearance-none"
              data-testid="select-staff-role"
            >
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          </div>
        </div>

        {/* Phone */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Phone</label>
          <Input value={f.phone} onChange={(e) => set("phone", e.target.value)}
            type="tel" placeholder="09171234567"
            className="bg-background border-border font-mono text-sm focus-visible:border-primary"
            data-testid="input-staff-phone" />
        </div>

        {/* Email */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Email</label>
          <Input value={f.email} onChange={(e) => set("email", e.target.value)}
            type="email" placeholder="staff@deffizzygym.com"
            className="bg-background border-border font-mono text-sm focus-visible:border-primary"
            data-testid="input-staff-email" />
        </div>
      </div>

      {/* Role permissions preview */}
      <div className={`p-3 rounded-sm border ${roleCfg.borderColor} ${roleCfg.bgColor} flex items-start gap-3`}>
        <Shield className={`h-4 w-4 flex-shrink-0 mt-0.5 ${roleCfg.color}`} />
        <div>
          <div className={`text-xs font-mono font-bold ${roleCfg.color}`}>{f.role} — {ROLE_CONFIG[f.role].desc}</div>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {ROLE_CONFIG[f.role].permissions.map((p) => (
              <span key={p} className={`text-[10px] font-mono px-1.5 py-0.5 rounded-sm border ${roleCfg.borderColor} ${roleCfg.color} opacity-70`}>{p}</span>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="font-mono text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-sm px-3 py-2">
          {error}
        </div>
      )}

      {/* Actions */}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={onCancel}
          className="rounded-none border-border text-muted-foreground hover:text-foreground font-mono text-xs">
          Cancel
        </Button>
        <Button onClick={() => canSave && onSave(f)} disabled={!canSave || saving}
          className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
          data-testid="button-save-staff">
          {saving
            ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Saving…</>
            : <><CheckCircle className="h-3.5 w-3.5 mr-1.5" />{editing ? "Save Changes" : "Create Account"}</>}
        </Button>
      </div>
    </div>
  );
}

// ─── Confirm dialog ───────────────────────────────────────────────────────────

function ConfirmDialog({ name, action, onConfirm, onCancel }: {
  name: string; action: "remove" | "deactivate" | "activate";
  onConfirm: () => void; onCancel: () => void;
}) {
  const isDestructive = action === "remove" || action === "deactivate";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="border border-border bg-card rounded-sm p-6 w-80 space-y-4 shadow-2xl">
        <div className="flex items-center gap-3">
          {isDestructive
            ? <AlertTriangle className="h-5 w-5 text-destructive flex-shrink-0" />
            : <CheckCircle className="h-5 w-5 text-primary flex-shrink-0" />}
          <div>
            <div className="font-display font-bold text-foreground">
              {action === "remove" ? "Remove Staff" : action === "deactivate" ? "Deactivate Staff" : "Activate Staff"}
            </div>
            <div className="text-xs font-mono text-muted-foreground mt-0.5">
              {action === "remove"
                ? `Permanently delete ${name}'s account?`
                : action === "deactivate"
                ? `Block ${name} from accessing the system?`
                : `Re-enable ${name}'s account?`}
            </div>
          </div>
        </div>
        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={onCancel}
            className="rounded-none border-border text-muted-foreground hover:text-foreground font-mono text-xs">
            Cancel
          </Button>
          <Button size="sm" onClick={onConfirm}
            className={`rounded-none font-mono text-xs ${isDestructive ? "bg-destructive text-white hover:bg-destructive/90" : "bg-primary text-black hover:bg-primary/90"}`}
            data-testid="button-confirm-action">
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Main tab ─────────────────────────────────────────────────────────────────

export default function TeamTab() {
  const { token } = useAuth();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StaffStatus | "all">("all");
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffMember | null>(null);
  const [confirm, setConfirm] = useState<{ staff: StaffMember; action: "remove" | "deactivate" | "activate" } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    fetch("/api/users", { headers: { Authorization: `Bearer ${token ?? ""}` } })
      .then((r) => r.json())
      .then((d: { users?: ApiUser[] }) => setStaff((d.users ?? []).map(toStaffMember)))
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [token]);

  const existingNos = staff.map((s) => s.employeeNo).filter(Boolean);

  // Filtered list
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return staff.filter((s) => {
      if (roleFilter !== "all" && s.role !== roleFilter) return false;
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.employeeNo.toLowerCase().includes(q) && !s.email.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [staff, search, roleFilter, statusFilter]);

  // Stats
  const activeCount = staff.filter((s) => s.status === "active").length;

  const handleAdd = async (f: FormState) => {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({
          name: f.name.trim(),
          username: f.username.trim().toLowerCase(),
          password: f.password,
          role: ROLE_TO_BACKEND[f.role],
          employeeNo: f.employeeNo.trim(),
          phone: f.phone.trim(),
          email: f.email.trim(),
        }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to create staff account");
      setShowForm(false);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (f: FormState) => {
    if (!editTarget) return;
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/users/${editTarget.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({
          name: f.name.trim(),
          role: ROLE_TO_BACKEND[f.role],
          employeeNo: f.employeeNo.trim(),
          phone: f.phone.trim(),
          email: f.email.trim(),
        }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to update staff account");
      setEditTarget(null);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    const { staff: target, action } = confirm;
    try {
      if (action === "remove") {
        await fetch(`/api/users/${target.id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token ?? ""}` },
        });
      } else {
        await fetch(`/api/users/${target.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
          body: JSON.stringify({ status: action === "deactivate" ? "inactive" : "active" }),
        });
      }
      load();
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Confirm dialog */}
      {confirm && (
        <ConfirmDialog
          name={confirm.staff.name}
          action={confirm.action}
          onConfirm={() => void handleConfirm()}
          onCancel={() => setConfirm(null)}
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Team / RBAC</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Staff accounts and role-based access control</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="text-muted-foreground hover:text-primary">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {!showForm && !editTarget && (
            <Button
              onClick={() => { setFormError(null); setShowForm(true); }}
              className="rounded-none bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase font-bold text-xs"
              data-testid="button-add-staff"
            >
              <Plus className="h-4 w-4 mr-1.5" /> Add Staff
            </Button>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="border border-border bg-card rounded-sm p-4 flex items-center gap-3">
          <Users className="h-4 w-4 text-muted-foreground" />
          <div>
            <div className="text-2xl font-display font-bold text-foreground">{staff.length}</div>
            <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Total Staff</div>
          </div>
        </div>
        <div className="border border-border bg-card rounded-sm p-4 flex items-center gap-3">
          <UserCheck className="h-4 w-4 text-primary" />
          <div>
            <div className="text-2xl font-display font-bold text-primary">{activeCount}</div>
            <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Active</div>
          </div>
        </div>
        <div className="border border-border bg-card rounded-sm p-4 flex items-center gap-3">
          <UserX className="h-4 w-4 text-destructive" />
          <div>
            <div className="text-2xl font-display font-bold text-destructive">{staff.length - activeCount}</div>
            <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Inactive</div>
          </div>
        </div>
        <div className="border border-border bg-card rounded-sm p-4 flex items-center gap-3">
          <ShieldCheck className="h-4 w-4 text-secondary" />
          <div>
            <div className="text-2xl font-display font-bold text-secondary">
              {staff.filter((s) => s.role === "Super Admin").length}
            </div>
            <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Admins</div>
          </div>
        </div>
      </div>

      {/* Add/Edit form */}
      {showForm && (
        <StaffForm
          existingNos={existingNos}
          onSave={(f) => void handleAdd(f)}
          onCancel={() => setShowForm(false)}
          saving={saving}
          error={formError}
        />
      )}
      {editTarget && (
        <StaffForm
          initial={{
            id: editTarget.id,
            name: editTarget.name,
            username: editTarget.username,
            password: "",
            employeeNo: editTarget.employeeNo,
            role: editTarget.role,
            phone: editTarget.phone,
            email: editTarget.email,
          }}
          existingNos={existingNos.filter((n) => n !== editTarget.employeeNo)}
          onSave={(f) => void handleEdit(f)}
          onCancel={() => setEditTarget(null)}
          saving={saving}
          error={formError}
        />
      )}

      {/* Role cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {ROLES.map((role) => {
          const cfg = ROLE_CONFIG[role];
          const count = staff.filter((s) => s.role === role).length;
          return (
            <button
              key={role}
              onClick={() => setRoleFilter((r) => r === role ? "all" : role)}
              className={`p-3 rounded-sm border text-left transition-all ${roleFilter === role ? `${cfg.bgColor} ${cfg.borderColor}` : "border-border bg-card hover:bg-primary/3"}`}
            >
              <div className="flex items-center justify-between gap-1 mb-2">
                <div className={`flex items-center gap-1.5 ${cfg.color}`}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span className="text-xs font-display font-bold">{role}</span>
                </div>
                <span className={`text-lg font-display font-bold ${cfg.color}`}>{count}</span>
              </div>
              <div className="text-[10px] font-mono text-muted-foreground/60">{cfg.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Roster */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        {/* Table header / filters */}
        <div className="p-4 border-b border-border flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Staff Roster</span>
          </div>

          {/* Search */}
          <div className="relative ml-2 flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or ID…"
              className="pl-8 h-8 bg-background border-border font-mono text-xs focus-visible:border-primary"
              data-testid="input-staff-search"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2 top-2 text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Status filter */}
          <div className="flex gap-1 ml-auto">
            {(["all", "active", "inactive"] as const).map((s) => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1 text-[10px] font-mono rounded-sm border transition-all ${statusFilter === s ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>

          {/* Clear filters */}
          {(roleFilter !== "all" || statusFilter !== "all" || search) && (
            <button onClick={() => { setSearch(""); setRoleFilter("all"); setStatusFilter("all"); }}
              className="text-[10px] font-mono text-muted-foreground hover:text-primary flex items-center gap-1">
              <X className="h-3 w-3" /> Clear
            </button>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-background/30">
                {["Staff Member", "Employee No.", "Role", "Contact", "Last Login", "Status", "Actions"].map((h) => (
                  <th key={h} className="text-left px-4 py-3 text-[10px] font-mono text-muted-foreground tracking-widest uppercase whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mx-auto" />
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground font-mono text-sm">
                    {search || roleFilter !== "all" || statusFilter !== "all"
                      ? "No staff match the current filters"
                      : "No staff accounts yet — click Add Staff to create one"}
                  </td>
                </tr>
              ) : filtered.map((s) => {
                const cfg = ROLE_CONFIG[s.role];
                const isAdmin = s.role === "Super Admin";
                return (
                  <tr key={s.id} className="border-b border-border/50 hover:bg-primary/3 transition-colors group">
                    {/* Name + avatar */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-sm flex items-center justify-center text-xs font-bold flex-shrink-0 ${cfg.bgColor} border ${cfg.borderColor} ${cfg.color}`}>
                          {s.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="text-sm font-bold text-foreground">{s.name}</div>
                          <div className="text-[10px] font-mono text-muted-foreground">@{s.username}</div>
                        </div>
                      </div>
                    </td>
                    {/* ID */}
                    <td className="px-4 py-3 font-mono text-xs text-primary">{s.employeeNo || "—"}</td>
                    {/* Role */}
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-sm border ${cfg.color} ${cfg.bgColor} ${cfg.borderColor}`}>
                        {s.role}
                      </span>
                    </td>
                    {/* Contact */}
                    <td className="px-4 py-3">
                      <div className="space-y-0.5">
                        {s.phone && (
                          <div className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
                            <Phone className="h-3 w-3" /> {s.phone}
                          </div>
                        )}
                        {s.email && (
                          <div className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
                            <Mail className="h-3 w-3" /> {s.email}
                          </div>
                        )}
                        {!s.phone && !s.email && <span className="text-[10px] font-mono text-muted-foreground/30">—</span>}
                      </div>
                    </td>
                    {/* Last login */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        {timeAgo(s.lastLogin)}
                      </div>
                    </td>
                    {/* Status */}
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-sm border ${
                        s.status === "active"
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "bg-destructive/10 text-destructive border-destructive/30"
                      }`}>
                        {s.status.toUpperCase()}
                      </span>
                    </td>
                    {/* Actions */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => { setFormError(null); setEditTarget(s); }}
                          className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary text-muted-foreground font-mono text-[10px]"
                          data-testid={`button-edit-${s.id}`}
                        >
                          <Edit2 className="h-3 w-3 mr-1" /> Edit
                        </Button>
                        {s.status === "active" && !isAdmin ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirm({ staff: s, action: "deactivate" })}
                            className="h-7 px-2 rounded-none border-border hover:border-amber-400 hover:text-amber-400 text-muted-foreground font-mono text-[10px]"
                            data-testid={`button-deactivate-${s.id}`}
                          >
                            <UserX className="h-3 w-3 mr-1" /> Suspend
                          </Button>
                        ) : !isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirm({ staff: s, action: "activate" })}
                            className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary text-muted-foreground font-mono text-[10px]"
                            data-testid={`button-activate-${s.id}`}
                          >
                            <UserCheck className="h-3 w-3 mr-1" /> Activate
                          </Button>
                        )}
                        {!isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirm({ staff: s, action: "remove" })}
                            className="h-7 px-2 rounded-none border-border hover:border-destructive hover:text-destructive text-muted-foreground font-mono text-[10px]"
                            data-testid={`button-remove-${s.id}`}
                          >
                            <UserMinus className="h-3 w-3 mr-1" /> Remove
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer count */}
        {filtered.length > 0 && (
          <div className="px-4 py-2.5 border-t border-border/50 bg-background/20">
            <span className="text-[10px] font-mono text-muted-foreground/50">
              Showing {filtered.length} of {staff.length} staff accounts
            </span>
          </div>
        )}
      </div>

      {/* Permission matrix */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="p-4 border-b border-border flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Permission Matrix</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-background/30">
                <th className="text-left px-4 py-2.5 text-[10px] font-mono text-muted-foreground tracking-widest uppercase">Permission</th>
                {ROLES.map((r) => {
                  const cfg = ROLE_CONFIG[r];
                  return (
                    <th key={r} className={`px-4 py-2.5 text-[10px] font-mono tracking-widest uppercase text-center ${cfg.color}`}>
                      {r.replace(" ", "\u00A0")}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Dashboard Overview",   perms: [true,  false, false, false, false] },
                { label: "Onboarding",           perms: [true,  true,  false, true,  false] },
                { label: "QR Studio",            perms: [true,  true,  false, true,  false] },
                { label: "Face ID / Fingerprint", perms: [true,  true,  false, true,  false] },
                { label: "Member Management",    perms: [true,  true,  true,  false, false] },
                { label: "Attendance",           perms: [true,  true,  true,  false, false] },
                { label: "Local member sync",     perms: [true,  true,  false, true,  false] },
                { label: "Financials View",      perms: [true,  true,  false, false, true]  },
                { label: "Cash Audit",           perms: [true,  true,  false, false, true]  },
                { label: "Expenses",             perms: [true,  false, false, true,  true]  },
                { label: "Marketing",            perms: [true,  true,  false, true,  false] },
                { label: "Staff Management",     perms: [true,  false, false, false, false] },
                { label: "System Logs",          perms: [true,  false, false, false, false] },
              ].map((row, i) => (
                <tr key={row.label} className={`border-b border-border/40 ${i % 2 === 0 ? "" : "bg-background/20"}`}>
                  <td className="px-4 py-2.5 text-xs font-mono text-muted-foreground">{row.label}</td>
                  {row.perms.map((has, j) => (
                    <td key={j} className="px-4 py-2.5 text-center">
                      {has
                        ? <CheckCircle className={`h-4 w-4 mx-auto ${ROLE_CONFIG[ROLES[j]].color}`} />
                        : <X className="h-3.5 w-3.5 mx-auto text-muted-foreground/20" />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-border/50 bg-background/20">
          <span className="text-[10px] font-mono text-muted-foreground/50">
            This is a summary view. Fine-grained view/edit/manage permissions per staff member can be customised in User Management.
          </span>
        </div>
      </div>
    </div>
  );
}
