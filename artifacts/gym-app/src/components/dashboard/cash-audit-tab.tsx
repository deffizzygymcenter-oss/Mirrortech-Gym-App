import { useState, useEffect, useMemo, useRef } from "react";
import {
  Wallet,
  ShieldCheck,
  AlertTriangle,
  Plus,
  Minus,
  Download,
  Lock,
  Unlock,
  CheckCircle,
  XCircle,
  Trash2,
  TrendingUp,
  TrendingDown,
  ClipboardList,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

// ─── Types ────────────────────────────────────────────────────────────────────

type TxType = "in" | "out";

const CATEGORIES_IN = ["Membership Fee", "Registration Fee", "Day Pass", "Locker Rental", "Merchandise", "Personal Training", "Other Income"];
const CATEGORIES_OUT = ["Petty Cash", "Supplies", "Refund", "Maintenance", "Utilities", "Other Expense"];

interface Transaction {
  id: string;
  ts: string;       // ISO timestamp
  type: TxType;
  category: string;
  description: string;
  amount: number;
  cashier: string;
}

interface DayRecord {
  date: string;
  openingBalance: number | null;
  closingBalance: number | null;
  transactions: Transaction[];
  locked: boolean;
}

// ─── Persistence helpers ──────────────────────────────────────────────────────

const STORAGE_KEY = "deffizzy_cash_audit";

function loadAll(): Record<string, DayRecord> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveAll(data: Record<string, DayRecord>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function loadDay(date: string): DayRecord {
  const all = loadAll();
  return all[date] ?? { date, openingBalance: null, closingBalance: null, transactions: [], locked: false };
}

function saveDay(record: DayRecord) {
  const all = loadAll();
  all[record.date] = record;
  saveAll(all);
}

// ─── Export ───────────────────────────────────────────────────────────────────

function exportDay(record: DayRecord) {
  const header = ["Time", "Type", "Category", "Description", "Amount", "Cashier", "Running Total"];
  let running = record.openingBalance ?? 0;
  const rows = record.transactions.map((t) => {
    running += t.type === "in" ? t.amount : -t.amount;
    return [
      new Date(t.ts).toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" }),
      t.type.toUpperCase(),
      t.category,
      t.description,
      t.type === "in" ? `+${t.amount}` : `-${t.amount}`,
      t.cashier,
      running.toString(),
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",");
  });
  const expected = (record.openingBalance ?? 0) +
    record.transactions.filter((t) => t.type === "in").reduce((s, t) => s + t.amount, 0) -
    record.transactions.filter((t) => t.type === "out").reduce((s, t) => s + t.amount, 0);
  const discrepancy = record.closingBalance !== null ? record.closingBalance - expected : null;

  const summary = [
    `"Date","${record.date}"`,
    `"Opening Balance","GH₵${(record.openingBalance ?? 0).toLocaleString()}"`,
    `"Total Cash In","GH₵${record.transactions.filter((t) => t.type === "in").reduce((s, t) => s + t.amount, 0).toLocaleString()}"`,
    `"Total Cash Out","GH₵${record.transactions.filter((t) => t.type === "out").reduce((s, t) => s + t.amount, 0).toLocaleString()}"`,
    `"Expected Closing","GH₵${expected.toLocaleString()}"`,
    `"Actual Closing","${record.closingBalance !== null ? `GH₵${record.closingBalance.toLocaleString()}` : "Not set"}"`,
    `"Discrepancy","${discrepancy !== null ? `GH₵${discrepancy.toLocaleString()}` : "N/A"}"`,
    `"Status","${record.locked ? "LOCKED" : "OPEN"}"`,
    "",
    header.map((h) => `"${h}"`).join(","),
    ...rows,
  ].join("\n");

  const blob = new Blob([summary], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `cash_audit_${record.date}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Components ───────────────────────────────────────────────────────────────

interface AddTxDialogProps {
  open: boolean;
  type: TxType;
  cashier: string;
  onClose: () => void;
  onAdd: (tx: Omit<Transaction, "id" | "ts">) => void;
}

function AddTxDialog({ open, type, cashier, onClose, onAdd }: AddTxDialogProps) {
  const [form, setForm] = useState({ category: "", description: "", amount: "", cashier });
  const categories = type === "in" ? CATEGORIES_IN : CATEGORIES_OUT;

  useEffect(() => {
    if (open) setForm({ category: categories[0], description: "", amount: "", cashier });
  }, [open, type, cashier]);

  const valid = form.category && Number(form.amount) > 0;

  const handleSubmit = () => {
    if (!valid) return;
    onAdd({ type, category: form.category, description: form.description, amount: Number(form.amount), cashier: form.cashier || "Admin" });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="bg-card border border-primary/40 text-foreground max-w-md">
        <DialogHeader>
          <DialogTitle className={`font-display font-bold text-xl tracking-wider flex items-center gap-2 ${type === "in" ? "text-primary" : "text-destructive"}`}>
            {type === "in" ? <Plus className="h-5 w-5" /> : <Minus className="h-5 w-5" />}
            {type === "in" ? "Record Cash In" : "Record Cash Out"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Category</label>
            <div className="relative">
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full bg-background border border-border rounded-sm px-3 py-2 text-sm font-mono text-foreground appearance-none pr-8 focus:border-primary outline-none"
                data-testid="select-category"
              >
                {categories.map((c) => <option key={c}>{c}</option>)}
              </select>
              <ChevronDown className="absolute right-2 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Description / Member Name</label>
            <Input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="e.g. Juan dela Cruz — monthly renewal"
              className="bg-background border-border font-mono text-sm"
              data-testid="input-description"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Amount (GH₵) *</label>
            <Input
              type="number"
              min={1}
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="0"
              className="bg-background border-border font-mono text-sm"
              data-testid="input-amount"
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Cashier</label>
            <Input
              value={form.cashier}
              onChange={(e) => setForm((f) => ({ ...f, cashier: e.target.value }))}
              placeholder="Admin"
              className="bg-background border-border font-mono text-sm"
              data-testid="input-cashier"
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} className="rounded-none font-mono text-xs">Cancel</Button>
          <Button
            onClick={handleSubmit}
            disabled={!valid}
            className={`rounded-none font-mono text-xs ${type === "in" ? "bg-primary text-black hover:bg-primary/90" : "bg-destructive text-white hover:bg-destructive/90"}`}
            data-testid="button-add-tx"
          >
            {type === "in" ? <Plus className="h-3 w-3 mr-1.5" /> : <Minus className="h-3 w-3 mr-1.5" />}
            Record GH₵{Number(form.amount || 0).toLocaleString()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Tab ─────────────────────────────────────────────────────────────────

export default function CashAuditTab() {
  const today = todayKey();
  const [record, setRecord] = useState<DayRecord>(() => loadDay(today));
  const [txDialog, setTxDialog] = useState<{ open: boolean; type: TxType }>({ open: false, type: "in" });
  const [openingInput, setOpeningInput] = useState("");
  const [closingInput, setClosingInput] = useState("");
  const [settingOpening, setSettingOpening] = useState(false);
  const [settingClosing, setSettingClosing] = useState(false);
  const [cashierName, setCashierName] = useState("Admin");
  const [confirmLock, setConfirmLock] = useState(false);

  // persist on every change
  useEffect(() => { saveDay(record); }, [record]);

  const mutate = (fn: (r: DayRecord) => DayRecord) => setRecord((r) => fn({ ...r }));

  // ── Computed ──────────────────────────────────────────────────────────────
  const cashIn  = useMemo(() => record.transactions.filter((t) => t.type === "in").reduce((s, t) => s + t.amount, 0), [record.transactions]);
  const cashOut = useMemo(() => record.transactions.filter((t) => t.type === "out").reduce((s, t) => s + t.amount, 0), [record.transactions]);
  const expectedClosing = (record.openingBalance ?? 0) + cashIn - cashOut;
  const discrepancy = record.closingBalance !== null ? record.closingBalance - expectedClosing : null;

  const runningTotals = useMemo(() => {
    let running = record.openingBalance ?? 0;
    return record.transactions.map((t) => {
      running += t.type === "in" ? t.amount : -t.amount;
      return running;
    });
  }, [record.transactions, record.openingBalance]);

  // Category breakdown
  const byCategory = useMemo(() => {
    const map: Record<string, { in: number; out: number }> = {};
    record.transactions.forEach((t) => {
      if (!map[t.category]) map[t.category] = { in: 0, out: 0 };
      map[t.category][t.type] += t.amount;
    });
    return Object.entries(map).sort((a, b) => (b[1].in + b[1].out) - (a[1].in + a[1].out));
  }, [record.transactions]);

  const handleAddTx = (tx: Omit<Transaction, "id" | "ts">) => {
    mutate((r) => ({
      ...r,
      transactions: [
        ...r.transactions,
        { ...tx, id: `${Date.now()}`, ts: new Date().toISOString() },
      ],
    }));
  };

  const handleDeleteTx = (id: string) => {
    mutate((r) => ({ ...r, transactions: r.transactions.filter((t) => t.id !== id) }));
  };

  const handleSetOpening = () => {
    const val = Number(openingInput);
    if (isNaN(val) || val < 0) return;
    mutate((r) => ({ ...r, openingBalance: val }));
    setSettingOpening(false);
    setOpeningInput("");
  };

  const handleSetClosing = () => {
    const val = Number(closingInput);
    if (isNaN(val) || val < 0) return;
    mutate((r) => ({ ...r, closingBalance: val }));
    setSettingClosing(false);
    setClosingInput("");
  };

  const handleLock = () => {
    mutate((r) => ({ ...r, locked: true }));
    setConfirmLock(false);
  };

  const isLocked = record.locked;

  // ── Status badge ──────────────────────────────────────────────────────────
  let statusBadge = { label: "OPEN", color: "text-primary", border: "border-primary/30", bg: "bg-primary/10" };
  if (isLocked) {
    if (discrepancy !== null && discrepancy !== 0) {
      statusBadge = { label: "LOCKED — DISCREPANCY", color: "text-destructive", border: "border-destructive/30", bg: "bg-destructive/10" };
    } else {
      statusBadge = { label: "LOCKED — BALANCED", color: "text-primary", border: "border-primary/30", bg: "bg-primary/10" };
    }
  } else if (record.openingBalance === null) {
    statusBadge = { label: "AWAITING OPENING", color: "text-amber-400", border: "border-amber-400/30", bg: "bg-amber-400/10" };
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Cash Audit</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            Daily till reconciliation — <span className="text-foreground font-medium">{new Date().toLocaleDateString("en-GH", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <span className={`text-[10px] font-mono px-2.5 py-1 rounded-sm border ${statusBadge.bg} ${statusBadge.color} ${statusBadge.border} tracking-wider font-bold`}>
            {statusBadge.label}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportDay(record)}
            className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary"
            data-testid="button-export-audit"
          >
            <Download className="h-3 w-3 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Opening Balance */}
        <div className="border border-border bg-card rounded-sm p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">Opening Balance</span>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </div>
          {record.openingBalance !== null ? (
            <>
              <div className="text-2xl font-display font-bold text-foreground">GH₵{record.openingBalance.toLocaleString()}</div>
              {!isLocked && (
                <button onClick={() => { setOpeningInput(String(record.openingBalance)); setSettingOpening(true); }} className="text-[10px] font-mono text-muted-foreground/50 hover:text-primary mt-1 transition-colors">
                  Edit
                </button>
              )}
            </>
          ) : settingOpening ? (
            <div className="flex gap-1 mt-1">
              <Input
                type="number"
                min={0}
                autoFocus
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSetOpening()}
                className="h-8 bg-background border-primary text-sm font-mono px-2"
                placeholder="0"
                data-testid="input-opening"
              />
              <Button size="sm" onClick={handleSetOpening} className="h-8 rounded-none bg-primary text-black px-2 text-xs">Set</Button>
            </div>
          ) : (
            <button
              onClick={() => setSettingOpening(true)}
              className="mt-1 text-[10px] font-mono text-primary hover:text-primary/80 underline underline-offset-2 transition-colors"
              data-testid="button-set-opening"
            >
              + Set opening balance
            </button>
          )}
        </div>

        {/* Cash In */}
        <div className="border border-border bg-card rounded-sm p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">Cash In</span>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-display font-bold text-primary">GH₵{cashIn.toLocaleString()}</div>
          <div className="text-[10px] font-mono text-muted-foreground/60 mt-1">{record.transactions.filter((t) => t.type === "in").length} transactions</div>
        </div>

        {/* Cash Out */}
        <div className="border border-border bg-card rounded-sm p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">Cash Out</span>
            <TrendingDown className="h-4 w-4 text-destructive" />
          </div>
          <div className="text-2xl font-display font-bold text-destructive">GH₵{cashOut.toLocaleString()}</div>
          <div className="text-[10px] font-mono text-muted-foreground/60 mt-1">{record.transactions.filter((t) => t.type === "out").length} transactions</div>
        </div>

        {/* Discrepancy */}
        <div className={`border bg-card rounded-sm p-5 ${discrepancy !== null && discrepancy !== 0 ? "border-destructive/40" : "border-border"}`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">Discrepancy</span>
            {discrepancy !== null && discrepancy !== 0
              ? <AlertTriangle className="h-4 w-4 text-destructive" />
              : <ShieldCheck className="h-4 w-4 text-primary" />}
          </div>
          {discrepancy !== null ? (
            <>
              <div className={`text-2xl font-display font-bold ${discrepancy !== 0 ? "text-destructive" : "text-primary"}`}>
                {discrepancy > 0 ? "+" : ""}GH₵{discrepancy.toLocaleString()}
              </div>
              <div className="text-[10px] font-mono text-muted-foreground/60 mt-1">
                {discrepancy === 0 ? "Balanced ✓" : discrepancy > 0 ? "Overage" : "Shortage"}
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl font-display font-bold text-muted-foreground">—</div>
              <div className="text-[10px] font-mono text-muted-foreground/60 mt-1">Set closing balance</div>
            </>
          )}
        </div>
      </div>

      {/* Expected / Closing row */}
      <div className="border border-border bg-card rounded-sm p-5 flex flex-wrap items-center gap-6">
        <div>
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1">Expected Closing</div>
          <div className="text-xl font-display font-bold text-foreground">GH₵{expectedClosing.toLocaleString()}</div>
          <div className="text-[10px] font-mono text-muted-foreground/50 mt-0.5">Opening + Cash In − Cash Out</div>
        </div>

        <div className="w-px h-10 bg-border hidden md:block" />

        <div className="flex-1">
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1">Actual Closing Balance</div>
          {record.closingBalance !== null ? (
            <div className="flex items-center gap-3">
              <div className={`text-xl font-display font-bold ${discrepancy !== 0 ? "text-destructive" : "text-primary"}`}>
                GH₵{record.closingBalance.toLocaleString()}
              </div>
              {!isLocked && (
                <button onClick={() => { setClosingInput(String(record.closingBalance)); setSettingClosing(true); }} className="text-[10px] font-mono text-muted-foreground/50 hover:text-primary transition-colors">
                  Edit
                </button>
              )}
              {discrepancy === 0
                ? <CheckCircle className="h-4 w-4 text-primary" />
                : <XCircle className="h-4 w-4 text-destructive" />}
            </div>
          ) : settingClosing ? (
            <div className="flex gap-2 items-center">
              <Input
                type="number"
                min={0}
                autoFocus
                value={closingInput}
                onChange={(e) => setClosingInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSetClosing()}
                className="h-8 w-40 bg-background border-primary text-sm font-mono px-2"
                placeholder="0"
                data-testid="input-closing"
              />
              <Button size="sm" onClick={handleSetClosing} className="h-8 rounded-none bg-primary text-black px-2 text-xs">Set</Button>
              <Button size="sm" variant="outline" onClick={() => setSettingClosing(false)} className="h-8 rounded-none text-xs">Cancel</Button>
            </div>
          ) : (
            <button
              onClick={() => setSettingClosing(true)}
              disabled={isLocked}
              className="text-[10px] font-mono text-primary hover:text-primary/80 underline underline-offset-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="button-set-closing"
            >
              + Set closing balance
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <div className="space-y-1">
            <label className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider block">Cashier on Duty</label>
            <Input
              value={cashierName}
              onChange={(e) => setCashierName(e.target.value)}
              disabled={isLocked}
              className="h-7 w-32 bg-background border-border text-xs font-mono px-2"
              data-testid="input-cashier-name"
            />
          </div>
        </div>
      </div>

      {/* Action row */}
      {!isLocked && (
        <div className="flex flex-wrap gap-2 items-center">
          <Button
            onClick={() => setTxDialog({ open: true, type: "in" })}
            className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs"
            disabled={record.openingBalance === null}
            data-testid="button-cash-in"
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Cash In
          </Button>
          <Button
            onClick={() => setTxDialog({ open: true, type: "out" })}
            variant="outline"
            className="rounded-none border-destructive/40 text-destructive hover:bg-destructive/10 font-mono text-xs"
            disabled={record.openingBalance === null}
            data-testid="button-cash-out"
          >
            <Minus className="h-3.5 w-3.5 mr-1.5" /> Cash Out
          </Button>
          {record.openingBalance !== null && (
            <Button
              onClick={() => setConfirmLock(true)}
              variant="outline"
              className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-amber-400 hover:border-amber-400/40 ml-auto"
              data-testid="button-lock-day"
            >
              <Lock className="h-3.5 w-3.5 mr-1.5" /> Lock Day
            </Button>
          )}
        </div>
      )}
      {isLocked && (
        <div className="flex items-center gap-3 p-3 border border-primary/20 bg-primary/5 rounded-sm">
          <Lock className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-xs font-mono text-muted-foreground">This day's audit is locked and cannot be modified.</span>
          <button
            onClick={() => mutate((r) => ({ ...r, locked: false }))}
            className="ml-auto text-[10px] font-mono text-muted-foreground/40 hover:text-destructive flex items-center gap-1 transition-colors"
            data-testid="button-unlock"
          >
            <Unlock className="h-3 w-3" /> Unlock
          </button>
        </div>
      )}

      {/* Two-column: audit trail + category breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Audit trail */}
        <div className="lg:col-span-2 border border-border bg-card rounded-sm">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Audit Trail</span>
            <span className="ml-auto text-[10px] font-mono text-muted-foreground">{record.transactions.length} entries</span>
          </div>

          <div className="overflow-y-auto max-h-96">
            {record.openingBalance !== null && (
              <div className="px-4 py-3 border-b border-border/50 flex items-center gap-4 bg-primary/3">
                <span className="font-mono text-[10px] text-muted-foreground w-14 flex-shrink-0">OPEN</span>
                <span className="text-xs font-mono text-muted-foreground flex-1">Opening Balance</span>
                <span className="font-mono text-sm font-bold text-foreground">GH₵{record.openingBalance.toLocaleString()}</span>
                <span className="font-mono text-sm font-bold text-primary w-28 text-right">GH₵{record.openingBalance.toLocaleString()}</span>
                <div className="w-6" />
              </div>
            )}

            {record.transactions.length === 0 && record.openingBalance !== null && (
              <div className="py-10 text-center text-muted-foreground font-mono text-sm">
                No transactions yet — use Cash In / Cash Out to record entries
              </div>
            )}

            {record.openingBalance === null && (
              <div className="py-10 text-center">
                <Wallet className="h-8 w-8 text-muted-foreground/20 mx-auto mb-3" />
                <div className="font-mono text-sm text-muted-foreground">Set an opening balance to start recording</div>
              </div>
            )}

            {record.transactions.map((tx, i) => {
              const running = runningTotals[i];
              const isIn = tx.type === "in";
              return (
                <div key={tx.id} className={`px-4 py-3 border-b border-border/50 flex items-center gap-4 group hover:bg-primary/3 transition-colors ${isIn ? "" : "bg-destructive/3"}`}>
                  <span className="font-mono text-[10px] text-muted-foreground w-14 flex-shrink-0">
                    {new Date(tx.ts).toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-mono text-foreground truncate">{tx.category}</div>
                    {tx.description && <div className="text-[10px] font-mono text-muted-foreground/60 truncate">{tx.description}</div>}
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground/40 w-16 text-right hidden sm:block">{tx.cashier}</span>
                  <span className={`font-mono text-sm font-bold w-24 text-right ${isIn ? "text-primary" : "text-destructive"}`}>
                    {isIn ? "+" : "−"}GH₵{tx.amount.toLocaleString()}
                  </span>
                  <span className="font-mono text-sm text-foreground w-28 text-right">GH₵{running.toLocaleString()}</span>
                  {!isLocked && (
                    <button
                      onClick={() => handleDeleteTx(tx.id)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive w-6 flex-shrink-0"
                      data-testid={`button-delete-tx-${tx.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {isLocked && <div className="w-6" />}
                </div>
              );
            })}

            {record.closingBalance !== null && (
              <div className={`px-4 py-3 flex items-center gap-4 border-t border-border ${discrepancy !== 0 ? "bg-destructive/5" : "bg-primary/5"}`}>
                <span className="font-mono text-[10px] text-muted-foreground w-14 flex-shrink-0">CLOSE</span>
                <span className="text-xs font-mono text-muted-foreground flex-1">Closing Balance (Actual)</span>
                <span className="font-mono text-sm font-bold text-foreground w-24 text-right">GH₵{record.closingBalance.toLocaleString()}</span>
                <div className="flex items-center gap-1 w-28 justify-end">
                  {discrepancy !== null && discrepancy !== 0 && (
                    <span className="font-mono text-xs text-destructive font-bold">
                      {discrepancy > 0 ? "+" : ""}GH₵{discrepancy.toLocaleString()} variance
                    </span>
                  )}
                  {discrepancy === 0 && <CheckCircle className="h-4 w-4 text-primary" />}
                </div>
                <div className="w-6" />
              </div>
            )}
          </div>
        </div>

        {/* Category breakdown */}
        <div className="border border-border bg-card rounded-sm">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-xs">Breakdown</span>
          </div>
          <div className="p-4 space-y-3">
            {byCategory.length === 0 ? (
              <div className="py-6 text-center text-muted-foreground font-mono text-xs">No transactions yet</div>
            ) : (
              byCategory.map(([cat, vals]) => {
                const total = vals.in + vals.out;
                const maxTotal = byCategory.reduce((m, [, v]) => Math.max(m, v.in + v.out), 0);
                const pct = maxTotal > 0 ? (total / maxTotal) * 100 : 0;
                return (
                  <div key={cat}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-mono text-muted-foreground truncate flex-1 pr-2">{cat}</span>
                      <span className="text-[10px] font-mono text-foreground font-bold flex-shrink-0">GH₵{total.toLocaleString()}</span>
                    </div>
                    <div className="h-1.5 bg-border rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${vals.in > vals.out ? "bg-primary" : "bg-destructive"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex gap-3 mt-0.5 text-[9px] font-mono text-muted-foreground/50">
                      {vals.in > 0 && <span className="text-primary/60">+GH₵{vals.in.toLocaleString()}</span>}
                      {vals.out > 0 && <span className="text-destructive/60">−GH₵{vals.out.toLocaleString()}</span>}
                    </div>
                  </div>
                );
              })
            )}

            {record.transactions.length > 0 && (
              <div className="pt-3 border-t border-border space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Net Flow</span>
                  <span className={`font-bold ${cashIn - cashOut >= 0 ? "text-primary" : "text-destructive"}`}>
                    {cashIn - cashOut >= 0 ? "+" : ""}GH₵{(cashIn - cashOut).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Expected Close</span>
                  <span className="font-bold text-foreground">GH₵{expectedClosing.toLocaleString()}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dialogs */}
      <AddTxDialog
        open={txDialog.open}
        type={txDialog.type}
        cashier={cashierName}
        onClose={() => setTxDialog((d) => ({ ...d, open: false }))}
        onAdd={handleAddTx}
      />

      {/* Lock confirm */}
      <Dialog open={confirmLock} onOpenChange={setConfirmLock}>
        <DialogContent className="bg-card border border-amber-400/40 text-foreground max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-xl text-amber-400 flex items-center gap-2">
              <Lock className="h-5 w-5" /> Lock Day Audit
            </DialogTitle>
          </DialogHeader>
          <div className="py-3 space-y-3">
            <p className="text-sm font-mono text-muted-foreground">
              This will freeze today's audit trail. You won't be able to add or delete transactions.
            </p>
            {discrepancy !== null && discrepancy !== 0 && (
              <div className="p-3 border border-destructive/30 bg-destructive/10 rounded-sm flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
                <span className="text-xs font-mono text-destructive">
                  Warning: there is a discrepancy of GH₵{Math.abs(discrepancy).toLocaleString()}. This will be locked into the record.
                </span>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmLock(false)} className="rounded-none font-mono text-xs">Cancel</Button>
            <Button onClick={handleLock} className="rounded-none bg-amber-400 text-black hover:bg-amber-400/90 font-mono text-xs" data-testid="button-confirm-lock">
              <Lock className="h-3 w-3 mr-1.5" /> Lock & Finalize
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
