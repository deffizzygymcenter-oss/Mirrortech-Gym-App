import { useState, useEffect, useRef } from "react";
import {
  Package, Plus, Pencil, Trash2, RefreshCw, Check, X,
  AlertTriangle, Settings2, Percent, Banknote, Tag, ToggleLeft, ToggleRight, Snowflake,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

/* ── Types ───────────────────────────────────────────────────────────────── */
interface Pkg {
  id: string; name: string; price: number; renewalPrice?: number | null; duration: number;
  months: number; features: string[]; active: boolean; frozen: boolean; enrolled?: number;
  packageType: "individual" | "group" | "walkin"; minMembers: number; maxMembers: number | null;
}
interface DiscountDef {
  id: string; name: string; type: "percent" | "fixed"; value: number; active: boolean;
  startDate?: string | null; endDate?: string | null; appliesTo?: string[];
}
interface FeeSettings {
  registrationFee: number;
  taxRate: number;
  discounts: DiscountDef[];
}

const EMPTY_PKG: Omit<Pkg, "id" | "enrolled"> = {
  name: "", price: 0, renewalPrice: null, duration: 30, months: 1, features: [], active: true,
  packageType: "individual", minMembers: 1, maxMembers: null, frozen: false,
};
const EMPTY_DISCOUNT: Omit<DiscountDef, "id"> = {
  name: "", type: "percent", value: 0, active: true, startDate: null, endDate: null, appliesTo: [],
};

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function token() { return localStorage.getItem("deffizzy_token") ?? ""; }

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
        <input ref={inputRef} type="text" value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); commit(draft); } }}
          placeholder="Type a feature, then press Enter or +"
          className="flex h-9 w-full rounded-none border border-border bg-background px-3 py-1 text-xs font-mono shadow-sm transition-colors placeholder:text-muted-foreground/50 focus-visible:outline-none focus-visible:border-primary" />
        <button type="button" onMouseDown={(e) => { e.preventDefault(); commit(draft); }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-none border border-border bg-background text-muted-foreground hover:text-primary hover:border-primary transition-colors shrink-0">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {features.map((f) => (
          <span key={f} className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[11px] px-2 py-0.5 rounded-sm">
            {f}
            <button type="button" onClick={() => onChange(features.filter((x) => x !== f))} className="hover:text-destructive leading-none">
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}
        {features.length === 0 && <span className="text-[11px] font-mono text-muted-foreground/50">No features added yet</span>}
      </div>
    </div>
  );
}

/* ── Package dialog ──────────────────────────────────────────────────────── */
function PackageDialog({ open, onClose, initial, onSave }: {
  open: boolean; onClose: () => void;
  initial: Omit<Pkg, "id" | "enrolled"> | Pkg;
  onSave: (data: Omit<Pkg, "id" | "enrolled">) => Promise<void>;
}) {
  const [form, setForm] = useState({ ...EMPTY_PKG });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm({
        name: initial.name, price: initial.price,
        renewalPrice: initial.renewalPrice ?? null,
        duration: initial.duration,
        months: initial.months, features: [...initial.features], active: initial.active,
        frozen: initial.frozen ?? false,
        packageType: initial.packageType ?? "individual",
        minMembers: initial.minMembers ?? 1,
        maxMembers: initial.maxMembers ?? null,
      });
      setError(null);
    }
  }, [open, initial]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!form.name.trim()) { setError("Package name is required"); return; }
    if (!form.price || form.price <= 0) { setError("Price must be greater than 0"); return; }
    if (!form.duration || form.duration <= 0) { setError("Duration must be at least 1 day"); return; }
    if (form.packageType === "group" && (!form.minMembers || form.minMembers < 2)) {
      setError("Group packages require at least 2 minimum members"); return;
    }
    setSaving(true); setError(null);
    try { await onSave(form); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  const isEdit = "id" in initial;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg bg-card border-primary/20">
        <DialogHeader>
          <DialogTitle className="font-display text-primary tracking-wide">
            {isEdit ? "Edit Package" : form.packageType === "group" ? "New Group Package" : "New Individual Package"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-1">

          {/* Package type selector — always shown so existing packages can be reclassified */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Package Type</label>
            <div className="grid grid-cols-3 gap-1">
              {([
                { key: "individual", label: "👤 Individual" },
                { key: "group",      label: "👥 Group / Family" },
                { key: "walkin",     label: "🚶 Walk-in" },
              ] as const).map(({ key, label }) => (
                <button key={key} onClick={() => {
                  set("packageType", key);
                  if (key === "group") { set("minMembers", 2); set("maxMembers", null); }
                  else { set("minMembers", 1); set("maxMembers", key === "individual" ? 1 : null); }
                  if (key !== "walkin") set("renewalPrice", null);
                }}
                  className={`h-9 rounded-none border text-xs font-mono transition-colors ${form.packageType === key ? "bg-primary/10 border-primary text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Package Name *</label>
              <Input value={form.name} onChange={(e) => set("name", e.target.value)}
                placeholder={form.packageType === "group" ? "e.g. Family of Two" : form.packageType === "walkin" ? "e.g. Walk-In" : "e.g. Monthly Basic"}
                className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {form.packageType === "walkin" ? "New Member Price (GH₵) *" : "Price (GH₵) *"}
              </label>
              <Input type="number" value={form.price || ""} onChange={(e) => set("price", Number(e.target.value))}
                placeholder={form.packageType === "walkin" ? "e.g. 80" : "e.g. 2500"} className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Duration (days) *</label>
              <Input type="number" value={form.duration || ""}
                onChange={(e) => { const d = Number(e.target.value); set("duration", d); set("months", Math.round(d / 30)); }}
                placeholder="e.g. 30" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
          </div>

          {/* Walk-in renewal price */}
          {form.packageType === "walkin" && (
            <div className="space-y-1.5 border border-sky-400/20 bg-sky-400/5 rounded-sm p-3">
              <label className="text-[10px] font-mono uppercase tracking-widest text-sky-400/80">Renewal Price (GH₵)</label>
              <Input type="number" value={form.renewalPrice ?? ""} onChange={(e) => set("renewalPrice", e.target.value ? Number(e.target.value) : null)}
                placeholder="e.g. 70 (leave blank to use new member price)"
                className="bg-background border-sky-400/20 font-mono text-sm focus-visible:border-sky-400" />
              <p className="text-[10px] font-mono text-muted-foreground">Walk-in renewals use this price instead of the new member price.</p>
              <p className="text-[10px] font-mono text-amber-400/80">⚠ Walk-in members are never charged a registration fee and are excluded from discounts.</p>
            </div>
          )}

          {/* Group-specific fields */}
          {form.packageType === "group" && (
            <div className="grid grid-cols-2 gap-4 border border-amber-400/20 bg-amber-400/5 rounded-sm p-3">
              <div className="col-span-2">
                <p className="text-[10px] font-mono text-amber-400/80 uppercase tracking-widest">Group Size</p>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Min Members *</label>
                <Input type="number" min={2} value={form.minMembers || ""} onChange={(e) => set("minMembers", Number(e.target.value))}
                  placeholder="e.g. 2" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Max Members (blank = unlimited)</label>
                <Input type="number" value={form.maxMembers ?? ""} onChange={(e) => set("maxMembers", e.target.value ? Number(e.target.value) : null)}
                  placeholder="e.g. 4 or leave blank" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
              </div>
            </div>
          )}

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
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => set("frozen", !form.frozen)}
              className={`w-9 h-5 rounded-full transition-colors relative ${form.frozen ? "bg-amber-400" : "bg-muted"}`}
              aria-label={form.frozen ? "Unfreeze package" : "Freeze package"}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${form.frozen ? "left-4" : "left-0.5"}`} />
            </button>
            <span className="font-mono text-xs text-muted-foreground flex items-center gap-1.5">
              <Snowflake className="h-3 w-3 text-amber-400" />
              {form.frozen ? "Pending — visible but unavailable for selection" : "Available — selectable at registration and renewal"}
            </span>
          </div>
          {error && (
            <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving} className="rounded-none border-border text-muted-foreground font-mono text-xs">Cancel</Button>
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

/* ── Discount dialog ─────────────────────────────────────────────────────── */
function DiscountDialog({ open, onClose, initial, onSave, packages = [] }: {
  open: boolean; onClose: () => void;
  initial: Omit<DiscountDef, "id"> | DiscountDef;
  onSave: (data: Omit<DiscountDef, "id">) => Promise<void>;
  packages?: Pkg[];
}) {
  const [form, setForm] = useState({ ...EMPTY_DISCOUNT });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm({
        name: initial.name, type: initial.type, value: initial.value, active: initial.active,
        startDate: initial.startDate ?? null, endDate: initial.endDate ?? null,
        appliesTo: initial.appliesTo ?? [],
      });
      setError(null);
    }
  }, [open, initial]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const togglePkg = (id: string) => {
    const cur = form.appliesTo ?? [];
    set("appliesTo", cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { setError("Discount name is required"); return; }
    if (!form.value || form.value <= 0) { setError("Value must be greater than 0"); return; }
    if (form.type === "percent" && form.value > 100) { setError("Percentage cannot exceed 100%"); return; }
    setSaving(true); setError(null);
    try { await onSave(form); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  const isEdit = "id" in initial;
  const pkgOptions = packages.filter((p) => p.packageType !== "walkin" && p.active !== false);
  const appliesToAll = !form.appliesTo || form.appliesTo.length === 0;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md bg-card border-primary/20 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-primary tracking-wide flex items-center gap-2">
            <Tag className="h-4 w-4" /> {isEdit ? "Edit Discount" : "New Discount"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Discount Name *</label>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Student Discount, Early Bird" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Type *</label>
              <div className="grid grid-cols-2 gap-1">
                {(["percent", "fixed"] as const).map((t) => (
                  <button key={t} onClick={() => set("type", t)}
                    className={`h-9 rounded-none border text-xs font-mono transition-colors ${form.type === t ? "bg-primary/10 border-primary text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}>
                    {t === "percent" ? "% Percent" : "GH₵ Fixed"}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                Value * {form.type === "percent" ? "(%)" : "(GH₵)"}
              </label>
              <Input type="number" value={form.value || ""} onChange={(e) => set("value", Number(e.target.value))}
                placeholder={form.type === "percent" ? "e.g. 10" : "e.g. 50"}
                className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
          </div>

          {/* Validity window */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Validity Window (optional)</label>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <p className="text-[10px] font-mono text-muted-foreground/70">From</p>
                <Input type="date" value={form.startDate ?? ""} onChange={(e) => set("startDate", e.target.value || null)}
                  className="bg-background border-border font-mono text-xs [color-scheme:dark] focus-visible:border-primary" />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-mono text-muted-foreground/70">Until</p>
                <Input type="date" value={form.endDate ?? ""} onChange={(e) => set("endDate", e.target.value || null)}
                  className="bg-background border-border font-mono text-xs [color-scheme:dark] focus-visible:border-primary" />
              </div>
            </div>
            <p className="text-[10px] font-mono text-muted-foreground/60">Leave blank for no expiry.</p>
          </div>

          {/* Package applicability */}
          {pkgOptions.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Applies To</label>
              <div className="border border-border rounded-sm divide-y divide-border/50">
                <button onClick={() => set("appliesTo", [])}
                  className={`w-full h-8 text-left px-3 text-xs font-mono transition-colors ${appliesToAll ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-primary/5"}`}>
                  {appliesToAll ? "✓ " : ""}All non-walk-in packages
                </button>
                {pkgOptions.map((p) => {
                  const sel = (form.appliesTo ?? []).includes(p.id ?? "");
                  return (
                    <button key={p.id} onClick={() => togglePkg(p.id ?? "")}
                      className={`w-full h-8 text-left px-3 text-xs font-mono transition-colors ${sel ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-primary/5"}`}>
                      {sel ? "✓ " : ""}{p.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] font-mono text-muted-foreground/60">Walk-in packages are always excluded.</p>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button onClick={() => set("active", !form.active)}
              className={`w-9 h-5 rounded-full transition-colors relative ${form.active ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${form.active ? "left-4" : "left-0.5"}`} />
            </button>
            <span className="font-mono text-xs text-muted-foreground">{form.active ? "Active — available during checkout" : "Inactive — not shown at checkout"}</span>
          </div>

          {error && (
            <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving} className="rounded-none border-border text-muted-foreground font-mono text-xs">Cancel</Button>
          <Button onClick={handleSave} disabled={saving}
            className="rounded-none bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase text-xs">
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1.5" />}
            {saving ? "Saving…" : isEdit ? "Update" : "Add Discount"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Fees & Discounts panel ──────────────────────────────────────────────── */
function FeesPanel() {
  const [fees, setFees] = useState<FeeSettings>({ registrationFee: 200, taxRate: 0, discounts: [] });
  const [pkgList, setPkgList] = useState<Pkg[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [editRegFee, setEditRegFee] = useState(false);
  const [editTax, setEditTax] = useState(false);
  const [regFeeVal, setRegFeeVal] = useState("");
  const [taxVal, setTaxVal] = useState("");
  const [discountOpen, setDiscountOpen] = useState(false);
  const [editDiscount, setEditDiscount] = useState<DiscountDef | null>(null);
  const [deleteDiscount, setDeleteDiscount] = useState<DiscountDef | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [data, pkgData] = await Promise.all([apiFetch("/api/settings"), apiFetch("/api/packages")]);
      setFees({ registrationFee: data.registrationFee ?? 200, taxRate: data.taxRate ?? 0, discounts: data.discounts ?? [] });
      setPkgList(pkgData.packages ?? []);
    } catch { /* silent */ }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const patchFees = async (patch: Partial<FeeSettings>) => {
    const updated = await apiFetch("/api/settings", { method: "PUT", body: JSON.stringify(patch) });
    setFees({ registrationFee: updated.registrationFee ?? 200, taxRate: updated.taxRate ?? 0, discounts: updated.discounts ?? [] });
  };

  const saveRegFee = async () => {
    setSaving("regfee");
    try { await patchFees({ registrationFee: Number(regFeeVal) }); setEditRegFee(false); }
    catch { /* keep editing */ }
    finally { setSaving(null); }
  };

  const saveTax = async () => {
    setSaving("tax");
    try { await patchFees({ taxRate: Number(taxVal) }); setEditTax(false); }
    catch { /* keep editing */ }
    finally { setSaving(null); }
  };

  const handleAddDiscount = async (form: Omit<DiscountDef, "id">) => {
    const newDiscount: DiscountDef = { ...form, id: `disc_${Date.now()}` };
    await patchFees({ discounts: [...fees.discounts, newDiscount] });
  };

  const handleEditDiscount = async (form: Omit<DiscountDef, "id">) => {
    if (!editDiscount) return;
    const updated = fees.discounts.map((d) => d.id === editDiscount.id ? { ...d, ...form } : d);
    await patchFees({ discounts: updated });
  };

  const toggleDiscount = async (id: string) => {
    const updated = fees.discounts.map((d) => d.id === id ? { ...d, active: !d.active } : d);
    await patchFees({ discounts: updated });
  };

  const confirmDeleteDiscount = async () => {
    if (!deleteDiscount) return;
    await patchFees({ discounts: fees.discounts.filter((d) => d.id !== deleteDiscount.id) });
    setDeleteDiscount(null);
  };

  if (loading) return (
    <div className="flex items-center justify-center h-24 gap-2 text-xs font-mono text-muted-foreground">
      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading fee settings…
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Registration Fee & Tax Rate */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Registration Fee */}
        <div className="border border-border bg-card rounded-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Banknote className="h-4 w-4 text-primary" />
              <span className="font-display font-bold text-sm text-foreground">Registration Fee</span>
            </div>
            <Badge className="rounded-none text-[10px] font-mono bg-primary/10 text-primary border border-primary/30">One-time</Badge>
          </div>
          <p className="text-[11px] font-mono text-muted-foreground">Charged once when a new member registers, on top of the package price.</p>
          {editRegFee ? (
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">GH₵</span>
                <Input type="number" value={regFeeVal} onChange={(e) => setRegFeeVal(e.target.value)}
                  className="pl-10 bg-background border-primary font-mono text-sm focus-visible:border-primary" autoFocus />
              </div>
              <Button size="sm" onClick={saveRegFee} disabled={saving === "regfee"}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs px-3">
                {saving === "regfee" ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditRegFee(false)}
                className="rounded-none border-border text-muted-foreground font-mono text-xs px-3">
                <X className="h-3 w-3" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-2xl font-display font-bold text-secondary">GH₵{fees.registrationFee.toLocaleString()}</span>
              <Button size="sm" variant="outline" onClick={() => { setRegFeeVal(String(fees.registrationFee)); setEditRegFee(true); }}
                className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary">
                <Pencil className="h-3 w-3 mr-1" /> Edit
              </Button>
            </div>
          )}
        </div>

        {/* Tax Rate */}
        <div className="border border-border bg-card rounded-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Percent className="h-4 w-4 text-primary" />
              <span className="font-display font-bold text-sm text-foreground">Tax Rate</span>
            </div>
            <Badge className="rounded-none text-[10px] font-mono bg-amber-400/10 text-amber-400 border border-amber-400/30">
              {fees.taxRate > 0 ? "Applied" : "None"}
            </Badge>
          </div>
          <p className="text-[11px] font-mono text-muted-foreground">Percentage added on top of the total amount at checkout. Set to 0 to disable.</p>
          {editTax ? (
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input type="number" value={taxVal} onChange={(e) => setTaxVal(e.target.value)}
                  className="pr-8 bg-background border-primary font-mono text-sm focus-visible:border-primary" autoFocus />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">%</span>
              </div>
              <Button size="sm" onClick={saveTax} disabled={saving === "tax"}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs px-3">
                {saving === "tax" ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditTax(false)}
                className="rounded-none border-border text-muted-foreground font-mono text-xs px-3">
                <X className="h-3 w-3" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-2xl font-display font-bold text-secondary">{fees.taxRate}%</span>
              <Button size="sm" variant="outline" onClick={() => { setTaxVal(String(fees.taxRate)); setEditTax(true); }}
                className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary">
                <Pencil className="h-3 w-3 mr-1" /> Edit
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Discounts */}
      <div className="border border-border bg-card rounded-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-primary" />
            <div>
              <div className="font-display font-bold text-sm text-foreground">Discounts</div>
              <div className="text-[11px] font-mono text-muted-foreground mt-0.5">Reusable discounts applied during member registration or renewal</div>
            </div>
          </div>
          <Button onClick={() => setDiscountOpen(true)}
            className="bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase rounded-none text-xs">
            <Plus className="h-3.5 w-3.5 mr-1.5" /> New Discount
          </Button>
        </div>

        {fees.discounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 gap-3">
            <Tag className="h-8 w-8 text-muted-foreground/20" />
            <div className="text-xs font-mono text-muted-foreground">No discounts yet — click New Discount to create one</div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {fees.discounts.map((d) => (
              <div key={d.id} className={`flex items-center gap-4 px-5 py-3.5 transition-opacity ${d.active ? "" : "opacity-50"}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-foreground truncate">{d.name}</span>
                    <Badge className={`rounded-none text-[10px] font-mono shrink-0 ${d.active ? "bg-primary/10 text-primary border border-primary/30" : "bg-muted text-muted-foreground"}`}>
                      {d.active ? "ACTIVE" : "OFF"}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className="text-xs font-mono text-muted-foreground">
                      {d.type === "percent" ? `${d.value}% off` : `GH₵${d.value.toLocaleString()} off`}
                    </span>
                    {(d.startDate || d.endDate) && (
                      <>
                        <span className="text-muted-foreground/30 text-xs">·</span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {d.startDate && d.endDate ? `${d.startDate} → ${d.endDate}` : d.startDate ? `from ${d.startDate}` : `until ${d.endDate}`}
                        </span>
                      </>
                    )}
                    {d.appliesTo && d.appliesTo.length > 0 && (
                      <>
                        <span className="text-muted-foreground/30 text-xs">·</span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {d.appliesTo.length} pkg{d.appliesTo.length !== 1 ? "s" : ""}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => toggleDiscount(d.id)}
                    className="h-7 w-7 flex items-center justify-center rounded-none border border-border text-muted-foreground hover:text-primary hover:border-primary transition-colors"
                    title={d.active ? "Deactivate" : "Activate"}>
                    {d.active ? <ToggleRight className="h-3.5 w-3.5" /> : <ToggleLeft className="h-3.5 w-3.5" />}
                  </button>
                  <Button size="sm" variant="outline" onClick={() => setEditDiscount(d)}
                    className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary">
                    <Pencil className="h-3 w-3 mr-1" /> Edit
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDeleteDiscount(d)}
                    className="h-7 px-2 rounded-none border-border hover:border-destructive hover:text-destructive">
                    <Trash2 className="h-3 w-3 mr-1" /> Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Discount dialogs */}
      <DiscountDialog open={discountOpen} onClose={() => setDiscountOpen(false)} initial={EMPTY_DISCOUNT} onSave={handleAddDiscount} packages={pkgList} />
      {editDiscount && (
        <DiscountDialog open={!!editDiscount} onClose={() => setEditDiscount(null)} initial={editDiscount} onSave={handleEditDiscount} packages={pkgList} />
      )}

      {/* Delete discount confirmation */}
      <Dialog open={!!deleteDiscount} onOpenChange={(v) => { if (!v) setDeleteDiscount(null); }}>
        <DialogContent className="max-w-sm bg-card border-destructive/20">
          <DialogHeader>
            <DialogTitle className="font-display text-destructive tracking-wide">Delete Discount?</DialogTitle>
          </DialogHeader>
          <p className="text-sm font-mono text-muted-foreground py-2">
            Remove <span className="text-foreground font-bold">{deleteDiscount?.name}</span>? This won't affect past transactions.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteDiscount(null)} className="rounded-none border-border text-muted-foreground font-mono text-xs">Cancel</Button>
            <Button onClick={confirmDeleteDiscount} className="rounded-none bg-destructive text-white hover:bg-destructive/90 font-mono text-xs">
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ── Package card ────────────────────────────────────────────────────────── */
function PkgCard({ pkg, onEdit, onDelete, isGroup }: {
  pkg: Pkg; onEdit: () => void; onDelete: () => void; isGroup?: boolean;
}) {
  const isWalkInPkg = pkg.packageType === "walkin";
  const sizeLabel = isGroup
    ? pkg.maxMembers
      ? pkg.minMembers === pkg.maxMembers ? `${pkg.minMembers} members` : `${pkg.minMembers}–${pkg.maxMembers} members`
      : `${pkg.minMembers}+ members`
    : null;

  const accentCls = isWalkInPkg ? "border-sky-400/30 bg-sky-400/5"
    : isGroup ? "border-amber-400/30 bg-amber-400/5"
    : "border-border bg-card";
  const textCls = isWalkInPkg ? "text-sky-400" : isGroup ? "text-amber-400" : "text-primary";

  return (
    <div className={`border rounded-sm p-5 space-y-3 transition-opacity ${pkg.active ? accentCls : "border-border/40 bg-card/50 opacity-60"} ${pkg.frozen ? "border-amber-400/40 bg-amber-400/5" : ""}`}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          <Package className={`h-4 w-4 ${textCls}`} />
          <span className="font-display font-bold text-foreground">{pkg.name}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {isWalkInPkg && (
            <Badge className="rounded-none text-[10px] font-mono bg-sky-400/10 text-sky-400 border border-sky-400/30">WALK-IN</Badge>
          )}
          {sizeLabel && (
            <Badge className="rounded-none text-[10px] font-mono bg-amber-400/10 text-amber-400 border border-amber-400/30">{sizeLabel}</Badge>
          )}
          <Badge variant={pkg.active && !pkg.frozen ? "default" : "secondary"}
            className={`rounded-none text-xs font-mono ${pkg.frozen ? "bg-amber-400/20 text-amber-400 border border-amber-400/40" : pkg.active ? (isWalkInPkg ? "bg-sky-400/20 text-sky-400 border border-sky-400/40" : isGroup ? "bg-amber-400/20 text-amber-400 border border-amber-400/40" : "bg-primary/20 text-primary border border-primary/40") : ""}`}>
            {pkg.frozen ? "PENDING" : pkg.active ? "ACTIVE" : "INACTIVE"}
          </Badge>
        </div>
      </div>
      <div className="flex items-baseline gap-1">
        <span className={`text-2xl font-display font-bold ${isWalkInPkg ? "text-sky-400" : isGroup ? "text-amber-400" : "text-secondary"}`}>
          GH₵{pkg.price.toLocaleString()}
        </span>
        <span className="text-xs text-muted-foreground font-mono">/ {pkg.duration}d</span>
        {isWalkInPkg && pkg.renewalPrice != null && (
          <span className="text-xs font-mono text-sky-400/60 ml-2">renewal: GH₵{pkg.renewalPrice}</span>
        )}
      </div>
      {pkg.features.length > 0 && (
        <ul className="space-y-1">
          {pkg.features.map((f) => (
            <li key={f} className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
              <div className={`w-1 h-1 rounded-full shrink-0 ${isGroup ? "bg-amber-400/60" : "bg-primary/60"}`} />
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
          <Button size="sm" variant="outline" onClick={onEdit}
            className="h-7 px-2 rounded-none border-border hover:border-primary hover:text-primary">
            <Pencil className="h-3 w-3 mr-1" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={onDelete}
            className="h-7 px-2 rounded-none border-border hover:border-destructive hover:text-destructive">
            <Trash2 className="h-3 w-3 mr-1" /> Delete
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Main component ──────────────────────────────────────────────────────── */
export default function PackagesTab() {
  const [tab, setTab] = useState<"packages" | "fees">("packages");
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [loading, setLoading] = useState(true);
  const [addPkgType, setAddPkgType] = useState<"individual" | "group" | "walkin" | null>(null);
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
    try { await apiFetch(`/api/packages/${deletePkg.id}`, { method: "DELETE" }); setDeletePkg(null); await load(); }
    catch (e) { setDeleteError((e as Error).message); }
    finally { setDeleting(false); }
  };

  const individualPkgs = packages.filter((p) => p.packageType === "individual");
  const walkInPkgs = packages.filter((p) => p.packageType === "walkin");
  const groupPkgs = packages.filter((p) => p.packageType === "group");

  const newIndividualBase: Omit<Pkg, "id" | "enrolled"> = { ...EMPTY_PKG, packageType: "individual", minMembers: 1, maxMembers: 1 };
  const newGroupBase: Omit<Pkg, "id" | "enrolled"> = { ...EMPTY_PKG, packageType: "group", minMembers: 2, maxMembers: null };
  const newWalkInBase: Omit<Pkg, "id" | "enrolled"> = { ...EMPTY_PKG, packageType: "walkin", duration: 1, months: 0, minMembers: 1, maxMembers: 1 };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Package Studio</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Manage membership tiers, fees, taxes & discounts</p>
        </div>
        {tab === "packages" && (
          <Button size="sm" variant="outline" onClick={load} disabled={loading}
            className="rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
            <RefreshCw className={`h-3 w-3 mr-1.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        )}
      </div>

      {/* Tab switcher */}
      <div className="flex border-b border-border">
        {([
          { key: "packages", label: "Packages", Icon: Package },
          { key: "fees", label: "Fees & Discounts", Icon: Settings2 },
        ] as const).map(({ key, label, Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-mono border-b-2 transition-colors ${tab === key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Packages tab */}
      {tab === "packages" && (
        <>
          {loading ? (
            <div className="flex items-center justify-center h-40 gap-2 text-xs font-mono text-muted-foreground">
              <RefreshCw className="h-4 w-4 animate-spin" /> Loading packages…
            </div>
          ) : (
            <div className="space-y-8">

              {/* ── Individual Packages ────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-primary" /> Individual Packages
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground/60 mt-0.5">Standard plans for single members shown on the registration form</p>
                  </div>
                  <Button size="sm" onClick={() => setAddPkgType("individual")}
                    className="bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase rounded-none text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> New Individual
                  </Button>
                </div>
                {individualPkgs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-32 gap-3 border border-dashed border-border rounded-sm bg-background/30">
                    <Package className="h-8 w-8 text-muted-foreground/20" />
                    <div className="text-xs font-mono text-muted-foreground">No individual packages yet</div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {individualPkgs.map((pkg) => (
                      <PkgCard key={pkg.id} pkg={pkg}
                        onEdit={() => setEditPkg(pkg)}
                        onDelete={() => { setDeletePkg(pkg); setDeleteError(null); }} />
                    ))}
                  </div>
                )}
              </div>

              {/* ── Walk-in Packages ───────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-sky-400" />
                      <span className="text-sky-400">Walk-in Packages</span>
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground/60 mt-0.5">
                      Daily or short-term passes — zero registration fee, excluded from discounts
                    </p>
                  </div>
                  <Button size="sm" onClick={() => setAddPkgType("walkin")}
                    className="bg-sky-400 text-black hover:bg-sky-400/90 font-display tracking-wider uppercase rounded-none text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> New Walk-in
                  </Button>
                </div>
                {walkInPkgs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-32 gap-3 border border-dashed border-sky-400/20 rounded-sm bg-sky-400/5">
                    <Package className="h-8 w-8 text-sky-400/20" />
                    <div className="text-xs font-mono text-muted-foreground">No walk-in packages yet</div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {walkInPkgs.map((pkg) => (
                      <PkgCard key={pkg.id} pkg={pkg}
                        onEdit={() => setEditPkg(pkg)}
                        onDelete={() => { setDeletePkg(pkg); setDeleteError(null); }} />
                    ))}
                  </div>
                )}
              </div>

              {/* ── Group & Family Packages ────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-amber-400" />
                      <span className="text-amber-400">Group & Family Packages</span>
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground/60 mt-0.5">Plans covering multiple members — managed by staff via Group Linker</p>
                  </div>
                  <Button size="sm" onClick={() => setAddPkgType("group")}
                    className="bg-amber-400 text-black hover:bg-amber-400/90 font-display tracking-wider uppercase rounded-none text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> New Group Plan
                  </Button>
                </div>
                {groupPkgs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-32 gap-3 border border-dashed border-amber-400/20 rounded-sm bg-amber-400/5">
                    <Package className="h-8 w-8 text-amber-400/20" />
                    <div className="text-xs font-mono text-muted-foreground">No group packages yet</div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {groupPkgs.map((pkg) => (
                      <PkgCard key={pkg.id} pkg={pkg} isGroup
                        onEdit={() => setEditPkg(pkg)}
                        onDelete={() => { setDeletePkg(pkg); setDeleteError(null); }} />
                    ))}
                  </div>
                )}
              </div>

            </div>
          )}

          {/* Dialogs */}
          <PackageDialog
            open={addPkgType !== null}
            onClose={() => setAddPkgType(null)}
            initial={addPkgType === "group" ? newGroupBase : addPkgType === "walkin" ? newWalkInBase : newIndividualBase}
            onSave={handleCreate}
          />
          {editPkg && (
            <PackageDialog open={!!editPkg} onClose={() => setEditPkg(null)} initial={editPkg} onSave={handleEdit} />
          )}
          <Dialog open={!!deletePkg} onOpenChange={(v) => { if (!v) setDeletePkg(null); }}>
            <DialogContent className="max-w-sm bg-card border-destructive/20">
              <DialogHeader>
                <DialogTitle className="font-display text-destructive tracking-wide">Delete Package?</DialogTitle>
              </DialogHeader>
              <div className="py-2 space-y-3">
                <p className="text-sm font-mono text-muted-foreground">
                  You are about to delete <span className="text-foreground font-bold">{deletePkg?.name}</span>. This does not affect existing members already on this package.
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
                  className="rounded-none border-border text-muted-foreground font-mono text-xs">Cancel</Button>
                <Button onClick={handleDelete} disabled={deleting}
                  className="rounded-none bg-destructive text-white hover:bg-destructive/90 font-mono text-xs">
                  {deleting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                  {deleting ? "Deleting…" : "Delete"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* Fees & Discounts tab */}
      {tab === "fees" && <FeesPanel />}
    </div>
  );
}
