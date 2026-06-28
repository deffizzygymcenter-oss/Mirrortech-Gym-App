import { useState, useEffect, useRef } from "react";
import { Package, Plus, Pencil, Trash2, RefreshCw, Check, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

interface Pkg {
  id: string;
  name: string;
  price: number;
  duration: number;
  months: number;
  features: string[];
  active: boolean;
  enrolled?: number;
}

const EMPTY: Omit<Pkg, "id" | "enrolled"> = {
  name: "", price: 0, duration: 30, months: 1, features: [], active: true,
};

function token() { return localStorage.getItem("ishield_token") ?? ""; }
function authHeader() { const t = token(); return t ? { Authorization: `Bearer ${t}` } : {}; }

async function apiFetch(path: string, opts?: RequestInit) {
  const t = token();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (t) headers["Authorization"] = `Bearer ${t}`;
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

/* ── Feature list editor ─────────────────────────────────────────────────── */
function FeaturesEditor({ features, onChange }: { features: string[]; onChange: (f: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const commit = (currentDraft: string) => {
    const v = currentDraft.trim();
    if (v && !features.includes(v)) onChange([...features, v]);
    setDraft("");
    inputRef.current?.focus();
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              commit(draft);
            }
          }}
          placeholder="Type a feature, then press Enter or +"
          className="flex h-9 w-full rounded-none border border-border bg-background px-3 py-1 text-xs font-mono shadow-sm transition-colors placeholder:text-muted-foreground/50 focus-visible:outline-none focus-visible:border-primary"
        />
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault(); // keep input focused, prevent blur before commit
            commit(draft);
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-none border border-border bg-background text-muted-foreground hover:text-primary hover:border-primary transition-colors shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {features.map((f) => (
          <span key={f} className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[11px] px-2 py-0.5 rounded-sm">
            {f}
            <button
              type="button"
              onClick={() => onChange(features.filter((x) => x !== f))}
              className="hover:text-destructive leading-none"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}
        {features.length === 0 && (
          <span className="text-[11px] font-mono text-muted-foreground/50">No features added yet</span>
        )}
      </div>
    </div>
  );
}

/* ── Package form dialog ─────────────────────────────────────────────────── */
function PackageDialog({
  open, onClose, initial, onSave,
}: {
  open: boolean;
  onClose: () => void;
  initial: Omit<Pkg, "id" | "enrolled"> | Pkg;
  onSave: (data: Omit<Pkg, "id" | "enrolled">) => Promise<void>;
}) {
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setForm({ name: initial.name, price: initial.price, duration: initial.duration, months: initial.months, features: [...initial.features], active: initial.active }); setError(null); }
  }, [open, initial]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!form.name.trim()) { setError("Package name is required"); return; }
    if (!form.price || form.price <= 0) { setError("Price must be greater than 0"); return; }
    setSaving(true); setError(null);
    try { await onSave(form); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg bg-card border-primary/20">
        <DialogHeader>
          <DialogTitle className="font-display text-primary tracking-wide">
            {"id" in initial ? "Edit Package" : "New Package"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Package Name *</label>
              <Input value={form.name} onChange={(e) => set("name", e.target.value)}
                placeholder="e.g. Monthly Basic" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Price (GH₵) *</label>
              <Input type="number" value={form.price || ""} onChange={(e) => set("price", Number(e.target.value))}
                placeholder="e.g. 2500" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Duration (days) *</label>
              <Input type="number" value={form.duration || ""} onChange={(e) => { const d = Number(e.target.value); set("duration", d); set("months", Math.round(d / 30) || 1); }}
                placeholder="e.g. 30" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Features</label>
            <FeaturesEditor features={form.features} onChange={(f) => set("features", f)} />
          </div>

          <div className="flex items-center gap-3">
            <button onClick={() => set("active", !form.active)}
              className={`w-9 h-5 rounded-full transition-colors relative ${form.active ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${form.active ? "left-4" : "left-0.5"}`} />
            </button>
            <span className="font-mono text-xs text-muted-foreground">{form.active ? "Active — visible to members" : "Inactive — hidden from new sign-ups"}</span>
          </div>

          {error && (
            <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving} className="rounded-none border-border text-muted-foreground font-mono text-xs">
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}
            className="rounded-none bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase text-xs">
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1.5" />}
            {saving ? "Saving…" : "Save Package"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Main component ──────────────────────────────────────────────────────── */
export default function PackagesTab() {
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editPkg, setEditPkg] = useState<Pkg | null>(null);
  const [deletePkg, setDeletePkg] = useState<Pkg | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch("/api/packages");
      setPackages(data.packages ?? []);
    } catch { /* silent */ }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleCreate = async (form: Omit<Pkg, "id" | "enrolled">) => {
    await apiFetch("/api/packages", { method: "POST", body: JSON.stringify(form) });
    await load();
  };

  const handleEdit = async (form: Omit<Pkg, "id" | "enrolled">) => {
    if (!editPkg) return;
    await apiFetch(`/api/packages/${editPkg.id}`, { method: "PUT", body: JSON.stringify(form) });
    await load();
  };

  const handleDelete = async () => {
    if (!deletePkg) return;
    setDeleting(true); setDeleteError(null);
    try {
      await apiFetch(`/api/packages/${deletePkg.id}`, { method: "DELETE" });
      setDeletePkg(null);
      await load();
    } catch (e) { setDeleteError((e as Error).message); }
    finally { setDeleting(false); }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Package Studio</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Define and manage membership tiers</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={load} disabled={loading}
            className="rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
            <RefreshCw className={`h-3 w-3 mr-1.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button onClick={() => setAddOpen(true)}
            className="bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase rounded-none text-xs">
            <Plus className="h-4 w-4 mr-2" /> New Package
          </Button>
        </div>
      </div>

      {/* Package cards */}
      {loading ? (
        <div className="flex items-center justify-center h-40 gap-2 text-xs font-mono text-muted-foreground">
          <RefreshCw className="h-4 w-4 animate-spin" /> Loading packages…
        </div>
      ) : packages.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 gap-3 border border-dashed border-border rounded-sm bg-background/30">
          <Package className="h-10 w-10 text-muted-foreground/20" />
          <div className="text-sm font-mono text-muted-foreground">No packages yet</div>
          <Button size="sm" onClick={() => setAddOpen(true)}
            className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Create First Package
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {packages.map((pkg) => (
            <div key={pkg.id}
              className={`border rounded-sm p-5 space-y-3 transition-opacity ${pkg.active ? "border-border bg-card" : "border-border/40 bg-card/50 opacity-60"}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-primary" />
                  <span className="font-display font-bold text-foreground">{pkg.name}</span>
                </div>
                <Badge variant={pkg.active ? "default" : "secondary"}
                  className={`rounded-none text-xs font-mono ${pkg.active ? "bg-primary/20 text-primary border border-primary/40" : ""}`}>
                  {pkg.active ? "ACTIVE" : "INACTIVE"}
                </Badge>
              </div>

              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-display font-bold text-secondary">GH₵{pkg.price.toLocaleString()}</span>
                <span className="text-xs text-muted-foreground font-mono">/ {pkg.duration}d</span>
              </div>

              {pkg.features.length > 0 && (
                <ul className="space-y-1">
                  {pkg.features.map((f) => (
                    <li key={f} className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
                      <div className="w-1 h-1 rounded-full bg-primary/60 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="text-xs font-mono text-muted-foreground">
                  {pkg.enrolled ?? 0} member{pkg.enrolled !== 1 ? "s" : ""} enrolled
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditPkg(pkg)}
                    className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary">
                    <Pencil className="h-3 w-3 mr-1" /> Edit
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setDeletePkg(pkg); setDeleteError(null); }}
                    className="h-7 px-2 rounded-none border-border hover:border-destructive hover:text-destructive">
                    <Trash2 className="h-3 w-3 mr-1" /> Delete
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add dialog */}
      <PackageDialog open={addOpen} onClose={() => setAddOpen(false)} initial={EMPTY} onSave={handleCreate} />

      {/* Edit dialog */}
      {editPkg && (
        <PackageDialog open={!!editPkg} onClose={() => setEditPkg(null)} initial={editPkg} onSave={handleEdit} />
      )}

      {/* Delete confirmation dialog */}
      <Dialog open={!!deletePkg} onOpenChange={(v) => { if (!v) setDeletePkg(null); }}>
        <DialogContent className="max-w-sm bg-card border-destructive/20">
          <DialogHeader>
            <DialogTitle className="font-display text-destructive tracking-wide">Delete Package?</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <p className="text-sm font-mono text-muted-foreground">
              You are about to delete <span className="text-foreground font-bold">{deletePkg?.name}</span>.
              This does not affect existing members already on this package.
            </p>
            {deletePkg && (deletePkg.enrolled ?? 0) > 0 && (
              <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 text-xs font-mono text-amber-400 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {deletePkg.enrolled} member{deletePkg.enrolled !== 1 ? "s" : ""} currently enrolled in this package.
              </div>
            )}
            {deleteError && (
              <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 text-xs font-mono text-destructive flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" /> {deleteError}
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeletePkg(null)} disabled={deleting}
              className="rounded-none border-border text-muted-foreground font-mono text-xs">
              Cancel
            </Button>
            <Button onClick={handleDelete} disabled={deleting}
              className="rounded-none bg-destructive text-white hover:bg-destructive/90 font-mono text-xs">
              {deleting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
