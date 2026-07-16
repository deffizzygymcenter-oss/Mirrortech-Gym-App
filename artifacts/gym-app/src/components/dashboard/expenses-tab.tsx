import { useState, useRef, useCallback, useEffect } from "react";
import { useAuth } from "@/contexts/auth-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Plus, Receipt, Trash2, Camera, Upload, X, Eye,
  TrendingDown, Calendar, Tag, AlertCircle, Loader2,
  ImageIcon, ChevronDown, ChevronUp, ZoomIn,
} from "lucide-react";
import { toast } from "sonner";

const BASE = "/api";

const CATEGORIES = [
  "Utilities", "Equipment", "Supplies", "Maintenance",
  "Staff & Wages", "Rent", "Marketing", "Insurance", "Other",
];

const CATEGORY_COLORS: Record<string, string> = {
  Utilities:      "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Equipment:      "bg-purple-500/10 text-purple-400 border-purple-500/20",
  Supplies:       "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Maintenance:    "bg-orange-500/10 text-orange-400 border-orange-500/20",
  "Staff & Wages":"bg-green-500/10 text-green-400 border-green-500/20",
  Rent:           "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Marketing:      "bg-pink-500/10 text-pink-400 border-pink-500/20",
  Insurance:      "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  Other:          "bg-muted text-muted-foreground border-border",
};

interface Expense {
  id: string;
  date: string;
  category: string;
  amount: number;
  description: string;
  notes?: string;
  hasReceipt?: boolean;
  recordedBy: string;
  recordedByName: string;
  createdAt: string;
}

interface ExpenseSummary {
  expenses: Expense[];
  total: number;
  byCategory: Record<string, number>;
  count: number;
}

// ── Receipt thumbnail — fetches with auth on mount, shows inline preview ──────
function ReceiptThumbnail({ id, onClick }: { id: string; onClick: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    const token = localStorage.getItem("deffizzy_token");
    fetch(`${BASE}/expenses/${id}/receipt`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((blob) => { url = URL.createObjectURL(blob); setSrc(url); })
      .catch(() => setErr(true));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [id]);

  if (err) return null;
  if (!src) {
    return (
      <div className="w-14 h-14 rounded-sm border border-border bg-muted flex items-center justify-center flex-shrink-0">
        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground/50" />
      </div>
    );
  }
  return (
    <button
      onClick={onClick}
      title="View receipt"
      className="w-14 h-14 rounded-sm border border-border overflow-hidden flex-shrink-0 hover:border-primary/60 hover:ring-1 hover:ring-primary/40 transition-all group relative"
    >
      <img src={src} alt="Receipt" className="w-full h-full object-cover" />
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-all">
        <Eye className="h-4 w-4 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
      </div>
    </button>
  );
}

function fmt(n: number) {
  return `GHS ${n.toLocaleString("en-GH", { minimumFractionDigits: 2 })}`;
}

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  return new Date(Number(y), Number(m) - 1).toLocaleDateString("en-GH", { month: "long", year: "numeric" });
}

function useExpenses(month: string) {
  const [data, setData] = useState<ExpenseSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`${BASE}/expenses?month=${month}`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error(await r.text());
      const json = await r.json();
      setData({
        ...json,
        expenses: json.expenses.map((e: Expense & { receipt?: string; hasReceipt?: boolean }) => ({
          ...e,
          hasReceipt: e.hasReceipt ?? !!e.receipt,
        })),
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load expenses");
    } finally {
      setLoading(false);
    }
  }, [month]);

  return { data, loading, error, load };
}

export default function ExpensesTab() {
  const { canEdit, canManage } = useAuth();
  const canAdd = canEdit("expenses");
  const canDelete = canManage("expenses");

  const [month, setMonth] = useState(thisMonth());
  const [showForm, setShowForm] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<string | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data, loading, error, load } = useExpenses(month);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Camera modal ──────────────────────────────────────────────────────────
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraReady(false);
  }, []);

  const openCamera = useCallback(async () => {
    setCameraError(null);
    setCameraReady(false);
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      const msg = (err as Error).name === "NotAllowedError"
        ? "Camera access denied. Please allow camera permission and try again."
        : "Could not open camera: " + (err as Error).message;
      setCameraError(msg);
    }
  }, []);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `receipt-${Date.now()}.jpg`, { type: "image/jpeg" });
      handleFileChange(file);
      stopStream();
      setCameraOpen(false);
    }, "image/jpeg", 0.92);
  }, [stopStream]); // handleFileChange defined below, stable ref

  useEffect(() => {
    if (!cameraOpen) stopStream();
  }, [cameraOpen, stopStream]);

  const [form, setForm] = useState({
    date: new Date().toISOString().split("T")[0],
    category: "",
    amount: "",
    description: "",
    notes: "",
  });
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const resetForm = () => {
    setForm({ date: new Date().toISOString().split("T")[0], category: "", amount: "", description: "", notes: "" });
    setReceiptFile(null);
    setReceiptPreview(null);
  };

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    setReceiptFile(file);
    const reader = new FileReader();
    reader.onload = (e) => setReceiptPreview(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (!form.date || !form.category || !form.amount || !form.description) {
      toast.error("Please fill in all required fields");
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("date", form.date);
      fd.append("category", form.category);
      fd.append("amount", form.amount);
      fd.append("description", form.description);
      if (form.notes) fd.append("notes", form.notes);
      if (receiptFile) fd.append("receipt", receiptFile);

      const r = await fetch(`${BASE}/expenses`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(err.error ?? "Failed to save");
      }
      toast.success("Expense recorded successfully");
      setShowForm(false);
      resetForm();
      load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to save expense");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const r = await fetch(`${BASE}/expenses/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok) throw new Error("Failed to delete");
      toast.success("Expense deleted");
      load();
    } catch {
      toast.error("Failed to delete expense");
    } finally {
      setDeletingId(null);
    }
  };

  const [receiptLoading, setReceiptLoading] = useState(false);

  const viewReceipt = async (id: string) => {
    setReceiptLoading(true);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const r = await fetch(`${BASE}/expenses/${id}/receipt`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!r.ok) { toast.error("Receipt not found"); return; }
      const blob = await r.blob();
      // Revoke any previous blob URL to avoid memory leaks
      if (viewingReceipt?.startsWith("blob:")) URL.revokeObjectURL(viewingReceipt);
      setViewingReceipt(URL.createObjectURL(blob));
    } catch {
      toast.error("Failed to load receipt");
    } finally {
      setReceiptLoading(false);
    }
  };

  if (!data && !loading) {
    load();
  }

  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-mono text-lg font-bold text-foreground tracking-wide flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" />
            EXPENSE TRACKER
          </h2>
          <p className="text-xs text-muted-foreground font-mono mt-0.5">
            Record and manage gym operational expenses
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={month} onValueChange={(v) => { setMonth(v); }}>
            <SelectTrigger className="w-44 h-8 font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m} value={m} className="font-mono text-xs">
                  {monthLabel(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canAdd && (
            <Button
              size="sm"
              className="h-8 font-mono text-xs gap-1.5"
              onClick={() => { setShowForm(true); load(); }}
            >
              <Plus className="h-3.5 w-3.5" />
              ADD EXPENSE
            </Button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Total Expenses
                </p>
                <p className="font-mono text-xl font-bold text-destructive mt-1">
                  {loading ? "—" : fmt(data?.total ?? 0)}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground mt-0.5">
                  {monthLabel(month)}
                </p>
              </div>
              <TrendingDown className="h-5 w-5 text-destructive/60 mt-0.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Transactions
                </p>
                <p className="font-mono text-xl font-bold text-foreground mt-1">
                  {loading ? "—" : data?.count ?? 0}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground mt-0.5">
                  recorded this month
                </p>
              </div>
              <Calendar className="h-5 w-5 text-primary/60 mt-0.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Top Category
                </p>
                {loading ? (
                  <p className="font-mono text-xl font-bold text-foreground mt-1">—</p>
                ) : (() => {
                  const entries = Object.entries(data?.byCategory ?? {}).sort(([,a],[,b]) => b-a);
                  const top = entries[0];
                  return top ? (
                    <>
                      <p className="font-mono text-sm font-bold text-foreground mt-1">{top[0]}</p>
                      <p className="font-mono text-[10px] text-muted-foreground mt-0.5">{fmt(top[1])}</p>
                    </>
                  ) : (
                    <p className="font-mono text-sm text-muted-foreground mt-1">No data</p>
                  );
                })()}
              </div>
              <Tag className="h-5 w-5 text-primary/60 mt-0.5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Category Breakdown */}
      {data && Object.keys(data.byCategory).length > 0 && (
        <Card className="border-border bg-card">
          <CardHeader className="py-3 px-4">
            <button
              className="flex items-center justify-between w-full"
              onClick={() => setShowBreakdown((p) => !p)}
            >
              <CardTitle className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                Breakdown by Category
              </CardTitle>
              {showBreakdown ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
            </button>
          </CardHeader>
          {showBreakdown && (
            <CardContent className="px-4 pb-4 pt-0">
              <div className="space-y-2">
                {Object.entries(data.byCategory)
                  .sort(([, a], [, b]) => b - a)
                  .map(([cat, amt]) => {
                    const pct = data.total > 0 ? (amt / data.total) * 100 : 0;
                    return (
                      <div key={cat} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs text-foreground">{cat}</span>
                          <span className="font-mono text-xs text-muted-foreground">{fmt(amt)} <span className="text-[10px] text-muted-foreground/60">({pct.toFixed(0)}%)</span></span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary/60 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {/* Expense List */}
      <Card className="border-border bg-card">
        <CardHeader className="py-3 px-4 border-b border-border">
          <CardTitle className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Expense Records — {monthLabel(month)}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-16 gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="font-mono text-xs">Loading...</span>
            </div>
          ) : error ? (
            <div className="flex items-center justify-center py-12 gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span className="font-mono text-xs">{error}</span>
            </div>
          ) : !data?.expenses.length ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
              <Receipt className="h-8 w-8 opacity-20" />
              <p className="font-mono text-xs">No expenses recorded for {monthLabel(month)}</p>
              {canAdd && (
                <Button size="sm" variant="outline" className="font-mono text-xs h-7 gap-1" onClick={() => setShowForm(true)}>
                  <Plus className="h-3 w-3" /> Record First Expense
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {data.expenses.map((exp) => (
                <div key={exp.id} className="flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors">
                  {/* Receipt thumbnail — shown when receipt exists, otherwise date block */}
                  {exp.hasReceipt ? (
                    <ReceiptThumbnail id={exp.id} onClick={() => viewReceipt(exp.id)} />
                  ) : (
                    <div className="flex-shrink-0 text-center w-10 pt-0.5">
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {new Date(exp.date).toLocaleDateString("en-GH", { month: "short" })}
                      </div>
                      <div className="font-mono text-sm font-bold text-foreground leading-none">
                        {new Date(exp.date).getDate()}
                      </div>
                    </div>
                  )}

                  {/* Body */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span className="font-mono text-sm font-semibold text-foreground">{exp.description}</span>
                      <Badge className={`text-[9px] px-1.5 py-0 h-4 border font-mono ${CATEGORY_COLORS[exp.category] ?? CATEGORY_COLORS.Other}`}>
                        {exp.category}
                      </Badge>
                    </div>
                    {exp.hasReceipt && (
                      <div className="font-mono text-[10px] text-muted-foreground mb-0.5">
                        {new Date(exp.date).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}
                      </div>
                    )}
                    {exp.notes && (
                      <p className="font-mono text-[11px] text-muted-foreground truncate mb-0.5">{exp.notes}</p>
                    )}
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono text-[10px] text-muted-foreground">by {exp.recordedByName}</span>
                    </div>
                  </div>

                  {/* Amount + actions */}
                  <div className="flex-shrink-0 text-right">
                    <div className="font-mono text-sm font-bold text-destructive">{fmt(exp.amount)}</div>
                    {canDelete && (
                      <div className="flex items-center justify-end gap-1 mt-1">
                        <button
                          title="Delete"
                          onClick={() => handleDelete(exp.id)}
                          disabled={deletingId === exp.id}
                          className="text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40"
                        >
                          {deletingId === exp.id
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Trash2 className="h-3.5 w-3.5" />
                          }
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Expense Dialog */}
      <Dialog open={showForm} onOpenChange={(o) => { if (!o) { setShowForm(false); resetForm(); } }}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm tracking-wider flex items-center gap-2">
              <Receipt className="h-4 w-4 text-primary" />
              RECORD EXPENSE
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            {/* Date + Category row */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="date"
                  value={form.date}
                  max={new Date().toISOString().split("T")[0]}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  className="font-mono text-xs h-8"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Category <span className="text-destructive">*</span>
                </Label>
                <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                  <SelectTrigger className="h-8 font-mono text-xs">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c} className="font-mono text-xs">{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Amount */}
            <div className="space-y-1.5">
              <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Amount (GHS) <span className="text-destructive">*</span>
              </Label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                className="font-mono text-xs h-8"
              />
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Description <span className="text-destructive">*</span>
              </Label>
              <Input
                placeholder="What was this expense for?"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                className="font-mono text-xs h-8"
              />
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Notes (optional)
              </Label>
              <Textarea
                placeholder="Additional details…"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={2}
                className="font-mono text-xs resize-none"
              />
            </div>

            {/* Receipt Upload */}
            <div className="space-y-1.5">
              <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Receipt (optional)
              </Label>

              {receiptPreview ? (
                <div className="relative inline-block">
                  <img
                    src={receiptPreview}
                    alt="Receipt preview"
                    className="max-h-32 rounded-md border border-border object-contain bg-muted"
                  />
                  <button
                    onClick={() => { setReceiptFile(null); setReceiptPreview(null); }}
                    className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-0.5 hover:bg-destructive/80"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {/* Camera capture — uses getUserMedia so it works on desktop & mobile */}
                  <button
                    type="button"
                    onClick={openCamera}
                    className="flex-1 flex flex-col items-center justify-center gap-1.5 border border-dashed border-border rounded-md py-3 hover:border-primary hover:bg-primary/5 transition-colors"
                  >
                    <Camera className="h-5 w-5 text-muted-foreground" />
                    <span className="font-mono text-[10px] text-muted-foreground">Take Photo</span>
                  </button>
                  {/* File upload */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 flex flex-col items-center justify-center gap-1.5 border border-dashed border-border rounded-md py-3 hover:border-primary hover:bg-primary/5 transition-colors"
                  >
                    <Upload className="h-5 w-5 text-muted-foreground" />
                    <span className="font-mono text-[10px] text-muted-foreground">Upload File</span>
                  </button>
                </div>
              )}

              {/* Hidden file-picker input (gallery / file system) */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
              {/* Hidden canvas used for photo capture */}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {/* Actions */}
            <div className="flex gap-2 pt-1">
              <Button
                variant="outline"
                className="flex-1 font-mono text-xs h-8"
                onClick={() => { setShowForm(false); resetForm(); }}
                disabled={submitting}
              >
                CANCEL
              </Button>
              <Button
                className="flex-1 font-mono text-xs h-8 gap-1.5"
                onClick={handleSubmit}
                disabled={submitting}
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Receipt className="h-3.5 w-3.5" />}
                {submitting ? "SAVING…" : "SAVE EXPENSE"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Camera Dialog ─────────────────────────────────────────────────── */}
      <Dialog open={cameraOpen} onOpenChange={(o) => { if (!o) { stopStream(); setCameraOpen(false); } }}>
        <DialogContent className="sm:max-w-lg bg-card border-border p-0 overflow-hidden">
          <DialogHeader className="px-4 pt-4 pb-2">
            <DialogTitle className="font-mono text-sm tracking-wider flex items-center gap-2">
              <Camera className="h-4 w-4 text-primary" />
              TAKE RECEIPT PHOTO
            </DialogTitle>
          </DialogHeader>

          <div className="relative bg-black">
            {/* Live camera feed */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full max-h-[55vh] object-contain"
              onCanPlay={() => setCameraReady(true)}
            />
            {/* Loading overlay */}
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white">
                <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                <span className="font-mono text-xs opacity-60">Starting camera…</span>
              </div>
            )}
          </div>

          {/* Error state */}
          {cameraError && (
            <div className="mx-4 my-3 border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-start gap-2 text-xs font-mono text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2 px-4 py-3">
            <Button
              variant="outline"
              className="flex-1 font-mono text-xs h-9 rounded-none border-border"
              onClick={() => { stopStream(); setCameraOpen(false); }}
            >
              <X className="h-3.5 w-3.5 mr-1.5" /> CANCEL
            </Button>
            <Button
              className="flex-1 font-mono text-xs h-9 rounded-none gap-1.5"
              onClick={capturePhoto}
              disabled={!cameraReady || !!cameraError}
            >
              <ZoomIn className="h-3.5 w-3.5" /> CAPTURE
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Receipt Viewer Dialog ──────────────────────────────────────────── */}
      <Dialog open={!!viewingReceipt || receiptLoading} onOpenChange={(o) => {
        if (!o) {
          if (viewingReceipt?.startsWith("blob:")) URL.revokeObjectURL(viewingReceipt);
          setViewingReceipt(null);
        }
      }}>
        <DialogContent className="sm:max-w-lg bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm tracking-wider flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-primary" />
              RECEIPT
            </DialogTitle>
          </DialogHeader>
          {receiptLoading ? (
            <div className="flex items-center justify-center min-h-48 gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="font-mono text-xs">Loading receipt…</span>
            </div>
          ) : viewingReceipt ? (
            <div className="flex items-center justify-center bg-muted rounded-md overflow-hidden min-h-48">
              <img
                src={viewingReceipt}
                alt="Receipt"
                className="max-w-full max-h-[65vh] object-contain"
                onError={() => { toast.error("Failed to load receipt image"); setViewingReceipt(null); }}
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
