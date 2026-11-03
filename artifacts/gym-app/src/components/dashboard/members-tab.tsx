import { useState, useRef, useCallback, useEffect } from "react";
import {
  useListMembers,
  useUpsertMember,
  useDeleteMember,
  useImportMembers,
  getListMembersQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Search,
  Plus,
  Trash2,
  Save,
  Upload,
  Download,
  FileText,
  AlertTriangle,
  CheckCircle,
  X,
  ChevronDown,
  Users,
  History,
  Clock,
  Filter,
  Key,
  CreditCard,
  Camera,
  Fingerprint,
  QrCode,
  Wifi,
  Pencil,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { MemberHistorySheet, type HistoryTarget } from "@/components/dashboard/member-history-sheet";
import CredentialEnrollmentDialog from "@/components/dashboard/credential-enrollment-dialog";
import { RenewDialog } from "@/components/dashboard/renewal-dialog";
import { pushMemberToLocalTerminal } from "@/lib/local-sync-client";
import { toast } from "sonner";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  email?: string;
  packageName?: string;
  startDate?: string;
  endDate?: string;
  computedStatus?: string;
  credentialType?: string;
  cardNo?: string;
  hasFaceEnrolled?: boolean;
  lastSyncedAt?: string;
  photoUrl?: string;
  groupId?: string | null;
  primaryPayerId?: string | null;
}

interface CsvRow {
  [key: string]: string;
}

type FieldKey = "employeeNo" | "name" | "phone" | "email" | "packageName" | "startDate" | "endDate";

const FIELDS: { key: FieldKey; label: string; required: boolean }[] = [
  { key: "employeeNo", label: "Employee No. / ID", required: true },
  { key: "name", label: "Full Name", required: true },
  { key: "phone", label: "Phone", required: false },
  { key: "email", label: "Email", required: false },
  { key: "packageName", label: "Package", required: false },
  { key: "startDate", label: "Start Date", required: false },
  { key: "endDate", label: "Expiry Date", required: false },
];

// ─── CSV Parsing ──────────────────────────────────────────────────────────────

function parseCsv(text: string): { headers: string[]; rows: CsvRow[] } {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { headers: [], rows: [] };
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const rows = lines.slice(1).map((line) => {
    const vals = line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
    const row: CsvRow = {};
    headers.forEach((h, i) => { row[h] = vals[i] ?? ""; });
    return row;
  });
  return { headers, rows };
}

function autoMap(headers: string[]): Partial<Record<FieldKey, string>> {
  const mapping: Partial<Record<FieldKey, string>> = {};
  const lower = headers.map((h) => h.toLowerCase());
  const guess = (candidates: string[]): string | undefined => {
    for (const c of candidates) {
      const idx = lower.findIndex((l) => l.includes(c));
      if (idx !== -1) return headers[idx];
    }
    return undefined;
  };
  mapping.employeeNo = guess(["employee", "empno", "emp_no", "id", "member_id", "memberid", "no"]);
  mapping.name = guess(["name", "fullname", "full_name", "member_name"]);
  mapping.phone = guess(["phone", "mobile", "contact", "tel"]);
  mapping.email = guess(["email", "e-mail", "mail"]);
  mapping.packageName = guess(["package", "plan", "membership", "tier"]);
  mapping.startDate = guess(["start", "from", "join", "enrolled"]);
  mapping.endDate = guess(["end", "expir", "until", "to"]);
  return mapping;
}

function exportCsv(members: Member[]) {
  const headers = ["employeeNo", "name", "phone", "email", "packageName", "startDate", "endDate", "status"];
  const rows = members.map((m) =>
    [m.employeeNo, m.name, m.phone || "", m.email || "", m.packageName || "", m.startDate || "", m.endDate || "", m.computedStatus || ""]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `deffizzy_members_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Import Dialog ────────────────────────────────────────────────────────────

interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  existingNos: Set<string>;
  onImported: () => void;
}

function ImportDialog({ open, onClose, existingNos, onImported }: ImportDialogProps) {
  const [step, setStep] = useState<"upload" | "map" | "preview" | "done">("upload");
  const [dragging, setDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, string>>>({});
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importMembers = useImportMembers();

  const reset = () => {
    setStep("upload");
    setHeaders([]);
    setRows([]);
    setMapping({});
    setResult(null);
  };

  const handleClose = () => { reset(); onClose(); };

  const loadFile = (file: File) => {
    if (!file.name.endsWith(".csv")) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const { headers: h, rows: r } = parseCsv(text);
      setHeaders(h);
      setRows(r);
      setMapping(autoMap(h));
      setStep("map");
    };
    reader.readAsText(file);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) loadFile(file);
  }, []);

  // Build preview rows from mapping
  const previewRows = rows.slice(0, 5).map((row) => {
    const mapped: Partial<Record<FieldKey, string>> = {};
    FIELDS.forEach(({ key }) => { if (mapping[key]) mapped[key] = row[mapping[key]!] ?? ""; });
    return mapped;
  });

  const allRows = rows.map((row) => {
    const mapped: Partial<Record<FieldKey, string>> = {};
    FIELDS.forEach(({ key }) => { if (mapping[key]) mapped[key] = row[mapping[key]!] ?? ""; });
    return mapped;
  });

  const duplicates = new Set(
    allRows.filter((r) => r.employeeNo && existingNos.has(r.employeeNo)).map((r) => r.employeeNo!)
  );
  const missingRequired = allRows.filter((r) => !r.employeeNo || !r.name).length;
  const validCount = allRows.filter((r) => r.employeeNo && r.name && !existingNos.has(r.employeeNo)).length;

  const handleImport = () => {
    const members = allRows
      .filter((r) => r.employeeNo && r.name)
      .map((r) => ({
        employeeNo: r.employeeNo!,
        name: r.name!,
        phone: r.phone || "",
        email: r.email || "",
        packageName: r.packageName || "",
        startDate: r.startDate || "",
        endDate: r.endDate || "",
      }));
    importMembers.mutate(
      { data: { members } },
      {
        onSuccess: (res) => {
          const r = res as { imported?: number; errors?: number };
          setResult({ added: r.imported ?? 0, skipped: r.errors ?? 0 });
          setStep("done");
          onImported();
        },
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-card border border-primary/40 text-foreground max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary flex items-center gap-2">
            <Upload className="h-5 w-5" /> CSV MEMBER IMPORT
          </DialogTitle>
        </DialogHeader>

        {/* Step indicator */}
        <div className="flex items-center gap-2 py-1">
          {(["upload", "map", "preview", "done"] as const).map((s, i) => (
            <div key={s} className="flex items-center gap-2">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold border ${step === s ? "bg-primary text-black border-primary" : ["done", "preview", "map"].indexOf(s) < ["done", "preview", "map", "upload"].indexOf(step) ? "bg-primary/20 text-primary border-primary/30" : "border-border text-muted-foreground"}`}>
                {i + 1}
              </div>
              <span className={`text-[10px] font-mono tracking-wider uppercase hidden sm:block ${step === s ? "text-primary" : "text-muted-foreground/40"}`}>
                {s === "upload" ? "File" : s === "map" ? "Map" : s === "preview" ? "Review" : "Done"}
              </span>
              {i < 3 && <div className="w-6 h-px bg-border" />}
            </div>
          ))}
        </div>

        {/* ── Step 1: Upload ── */}
        {step === "upload" && (
          <div className="space-y-4 py-2">
            <div
              className={`border-2 border-dashed rounded-sm p-10 flex flex-col items-center gap-4 cursor-pointer transition-all ${dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/40 hover:bg-primary/5"}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              data-testid="dropzone-csv"
            >
              <div className={`w-16 h-16 rounded-sm border flex items-center justify-center transition-all ${dragging ? "border-primary bg-primary/20" : "border-border bg-card"}`}>
                <FileText className={`h-8 w-8 ${dragging ? "text-primary" : "text-muted-foreground"}`} />
              </div>
              <div className="text-center">
                <div className="font-display font-bold text-foreground">Drop your CSV file here</div>
                <div className="text-xs font-mono text-muted-foreground mt-1">or click to browse — .csv files only</div>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => { if (e.target.files?.[0]) loadFile(e.target.files[0]); }}
                data-testid="input-file-csv"
              />
            </div>

            {/* Template download */}
            <div className="border border-border rounded-sm p-4 flex items-center justify-between bg-background/40">
              <div>
                <div className="text-sm font-mono font-bold text-foreground">Download Template</div>
                <div className="text-xs font-mono text-muted-foreground mt-0.5">Start with the correct column headers</div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs"
                onClick={() => {
                  const template = "employeeNo,name,phone,email,packageName,startDate,endDate\nEMP001,Juan dela Cruz,09171234567,juan@email.com,Monthly Premium,2024-01-01,2025-01-01";
                  const blob = new Blob([template], { type: "text/csv" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url; a.download = "deffizzy_import_template.csv"; a.click();
                  URL.revokeObjectURL(url);
                }}
                data-testid="button-download-template"
              >
                <Download className="h-3 w-3 mr-1.5" /> Template
              </Button>
            </div>
          </div>
        )}

        {/* ── Step 2: Column Mapping ── */}
        {step === "map" && (
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-2 p-3 bg-primary/5 border border-primary/20 rounded-sm">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="text-xs font-mono text-muted-foreground">
                Detected <span className="text-primary font-bold">{rows.length}</span> rows with <span className="text-primary font-bold">{headers.length}</span> columns. Map each field below:
              </span>
            </div>

            <div className="space-y-2">
              {FIELDS.map(({ key, label, required }) => (
                <div key={key} className="flex items-center gap-3">
                  <div className="w-40 flex-shrink-0">
                    <span className="text-xs font-mono text-foreground">{label}</span>
                    {required && <span className="text-destructive text-xs ml-1">*</span>}
                  </div>
                  <div className="relative flex-1">
                    <select
                      value={mapping[key] ?? ""}
                      onChange={(e) => setMapping((m) => ({ ...m, [key]: e.target.value || undefined }))}
                      className="w-full bg-background border border-border rounded-sm px-3 py-2 text-sm font-mono text-foreground appearance-none pr-8 focus:border-primary outline-none"
                      data-testid={`select-map-${key}`}
                    >
                      <option value="">— skip —</option>
                      {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                    <ChevronDown className="absolute right-2 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                  </div>
                  {mapping[key] && (
                    <div className="text-xs font-mono text-muted-foreground w-24 truncate">
                      e.g. {rows[0]?.[mapping[key]!] ?? "—"}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep("upload")} className="rounded-none font-mono text-xs">Back</Button>
              <Button
                onClick={() => setStep("preview")}
                disabled={!mapping.employeeNo || !mapping.name}
                className="bg-primary text-black hover:bg-primary/90 rounded-none font-mono text-xs"
                data-testid="button-preview"
              >
                Preview Data
              </Button>
            </DialogFooter>
          </div>
        )}

        {/* ── Step 3: Preview ── */}
        {step === "preview" && (
          <div className="space-y-4 py-2">
            {/* Summary badges */}
            <div className="flex flex-wrap gap-2">
              <span className="flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-sm border bg-primary/10 text-primary border-primary/30">
                <CheckCircle className="h-3 w-3" /> {validCount} will be imported
              </span>
              {duplicates.size > 0 && (
                <span className="flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-sm border bg-amber-400/10 text-amber-400 border-amber-400/30">
                  <AlertTriangle className="h-3 w-3" /> {duplicates.size} duplicates (will skip)
                </span>
              )}
              {missingRequired > 0 && (
                <span className="flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-sm border bg-destructive/10 text-destructive border-destructive/30">
                  <X className="h-3 w-3" /> {missingRequired} missing required fields
                </span>
              )}
            </div>

            {/* Preview table */}
            <div className="border border-border rounded-sm overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full text-xs font-mono">
                <thead className="sticky top-0 bg-card z-10">
                  <tr className="border-b border-border">
                    <th className="p-2 text-left text-muted-foreground">#</th>
                    {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                      <th key={f.key} className="p-2 text-left text-muted-foreground whitespace-nowrap">{f.label}</th>
                    ))}
                    <th className="p-2 text-left text-muted-foreground">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {allRows.slice(0, 50).map((row, i) => {
                    const isDup = row.employeeNo ? duplicates.has(row.employeeNo) : false;
                    const isMissing = !row.employeeNo || !row.name;
                    return (
                      <tr key={i} className={`border-b border-border/50 ${isDup ? "bg-amber-400/5" : isMissing ? "bg-destructive/5" : "hover:bg-primary/5"}`}>
                        <td className="p-2 text-muted-foreground/40">{i + 1}</td>
                        {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                          <td key={f.key} className={`p-2 max-w-32 truncate ${f.required && !row[f.key] ? "text-destructive" : "text-foreground"}`}>
                            {row[f.key] || <span className="text-muted-foreground/30">—</span>}
                          </td>
                        ))}
                        <td className="p-2">
                          {isDup ? (
                            <span className="text-amber-400 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Duplicate</span>
                          ) : isMissing ? (
                            <span className="text-destructive flex items-center gap-1"><X className="h-3 w-3" /> Invalid</span>
                          ) : (
                            <span className="text-primary flex items-center gap-1"><CheckCircle className="h-3 w-3" /> Ready</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {allRows.length > 50 && (
                <div className="p-3 text-center text-xs font-mono text-muted-foreground border-t border-border">
                  Showing first 50 of {allRows.length} rows
                </div>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep("map")} className="rounded-none font-mono text-xs">Back</Button>
              <Button
                onClick={handleImport}
                disabled={importMembers.isPending || validCount === 0}
                className="bg-primary text-black hover:bg-primary/90 rounded-none font-mono text-xs"
                data-testid="button-confirm-import"
              >
                {importMembers.isPending ? (
                  <span className="flex items-center gap-1.5"><Upload className="h-3 w-3 animate-pulse" /> Importing…</span>
                ) : (
                  <span className="flex items-center gap-1.5"><Upload className="h-3 w-3" /> Import {validCount} Members</span>
                )}
              </Button>
            </DialogFooter>
          </div>
        )}

        {/* ── Step 4: Done ── */}
        {step === "done" && result && (
          <div className="py-6 flex flex-col items-center gap-6 text-center">
            <div className="w-20 h-20 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
              <CheckCircle className="h-10 w-10 text-primary" />
            </div>
            <div>
              <div className="text-2xl font-display font-bold text-foreground">Import Complete</div>
              <div className="text-muted-foreground font-mono text-sm mt-1">Batch operation finished</div>
            </div>
            <div className="flex gap-4">
              <div className="border border-primary/30 bg-primary/10 rounded-sm p-4 min-w-28">
                <div className="text-3xl font-display font-bold text-primary">{result.added}</div>
                <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mt-1">Added</div>
              </div>
              <div className="border border-amber-400/30 bg-amber-400/10 rounded-sm p-4 min-w-28">
                <div className="text-3xl font-display font-bold text-amber-400">{result.skipped}</div>
                <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mt-1">Skipped</div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset} className="rounded-none font-mono text-xs" data-testid="button-import-again">
                Import Another File
              </Button>
              <Button onClick={handleClose} className="bg-primary text-black hover:bg-primary/90 rounded-none font-mono text-xs" data-testid="button-done-import">
                Done
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Add Member Dialog ────────────────────────────────────────────────────────

interface MemberFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  editMember?: Member;
  phoneOnlyEdit?: boolean;
}

function MemberFormDialog({ open, onClose, onSaved, editMember, phoneOnlyEdit = false }: MemberFormDialogProps) {
  const isEdit = !!editMember;
  const upsertMember = useUpsertMember();
  const [form, setForm] = useState({
    employeeNo: "", name: "", phone: "", email: "",
    packageName: "", startDate: "", endDate: "",
    emergencyName: "", emergencyPhone: "", dateOfBirth: "",
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (open && editMember) {
      const ext = editMember as unknown as Record<string, string>;
      setForm({
        employeeNo: editMember.employeeNo,
        name: editMember.name,
        phone: editMember.phone ?? "",
        email: editMember.email ?? "",
        packageName: editMember.packageName ?? "",
        startDate: editMember.startDate ?? "",
        endDate: editMember.endDate ?? "",
        emergencyName: ext.emergencyName ?? "",
        emergencyPhone: ext.emergencyPhone ?? "",
        dateOfBirth: ext.dateOfBirth ?? "",
      });
    } else if (open && !editMember) {
      setForm({ employeeNo: "", name: "", phone: "", email: "", packageName: "", startDate: "", endDate: "", emergencyName: "", emergencyPhone: "", dateOfBirth: "" });
    }
    setSaveError(null);
  }, [open, editMember]);

  const handleClose = () => { setSaveError(null); onClose(); };

  const handleSave = async () => {
    if (!form.name) return;
    if (isEdit && editMember) {
      setSaving(true);
      setSaveError(null);
      try {
        const token = localStorage.getItem("deffizzy_token");
        const res = await fetch(`/api/members/${editMember.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(
            phoneOnlyEdit
              ? { phone: form.phone }
              : {
                  name: form.name, phone: form.phone, email: form.email,
                  packageName: form.packageName, startDate: form.startDate || undefined, endDate: form.endDate || undefined,
                  emergencyName: form.emergencyName, emergencyPhone: form.emergencyPhone,
                  dateOfBirth: form.dateOfBirth || undefined,
                },
          ),
        });
        if (!res.ok) { const d = await res.json(); throw new Error((d as { error?: string }).error || "Save failed"); }
        handleClose();
        onSaved();
      } catch (e) {
        setSaveError((e as Error).message);
      } finally {
        setSaving(false);
      }
    } else {
      if (!form.employeeNo) return;
      upsertMember.mutate(
        { data: { employeeNo: form.employeeNo, name: form.name, phone: form.phone, email: form.email, packageName: form.packageName, startDate: form.startDate || undefined, endDate: form.endDate || undefined, dateOfBirth: form.dateOfBirth || undefined } },
        { onSuccess: () => { handleClose(); onSaved(); } }
      );
    }
  };

  const field = (key: keyof typeof form, label: string, type = "text", placeholder = "") => (
    <div className="space-y-1.5">
      <label className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground">{label}</label>
      <Input
        type={type}
        value={form[key]}
        placeholder={placeholder}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="bg-background border-border font-mono text-sm [color-scheme:dark]"
        data-testid={`input-${key}`}
      />
    </div>
  );

  const isBusy = saving || upsertMember.isPending;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-card border border-primary/40 text-foreground max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary flex items-center gap-2">
            {phoneOnlyEdit
              ? <><Pencil className="h-5 w-5" /> UPDATE PHONE NUMBER</>
              : isEdit ? <><Pencil className="h-5 w-5" /> EDIT MEMBER</> : <><Plus className="h-5 w-5" /> NEW PERSONNEL</>}
          </DialogTitle>
        </DialogHeader>
        {phoneOnlyEdit && editMember ? (
          <div className="space-y-4 py-2">
            <div className="border border-border/60 bg-background/40 p-3">
              <div className="font-display font-bold text-foreground">{editMember.name}</div>
              <div className="mt-1 font-mono text-xs text-muted-foreground">{editMember.employeeNo}</div>
            </div>
            {field("phone", "Phone number", "tel", "+233 XX XXX XXXX")}
            <p className="text-xs font-mono text-muted-foreground">
              Front Desk can update this member’s phone number only.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-3 py-2">
          <div className="col-span-1">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground">Employee No. {!isEdit && "*"}</label>
              <Input
                type="text"
                value={form.employeeNo}
                placeholder="EMP001"
                readOnly={isEdit}
                onChange={(e) => !isEdit && setForm((f) => ({ ...f, employeeNo: e.target.value }))}
                className={`bg-background border-border font-mono text-sm [color-scheme:dark] ${isEdit ? "opacity-50 cursor-not-allowed" : ""}`}
                data-testid="input-employeeNo"
              />
            </div>
          </div>
          <div className="col-span-1">{field("name", "Full Name *", "text", "Full Name")}</div>
          <div className="col-span-1">{field("phone", "Phone", "text", "+233 XX XXX XXXX")}</div>
          <div className="col-span-1">{field("email", "Email", "email", "email@example.com")}</div>
          {isEdit && (
            <>
              <div className="col-span-1">{field("emergencyName", "Emergency Contact", "text", "Name")}</div>
              <div className="col-span-1">{field("emergencyPhone", "Emergency Phone", "text", "+233 XX XXX XXXX")}</div>
            </>
          )}
          <div className="col-span-2">
            <label className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground block mb-1.5">Package</label>
            <select
              value={form.packageName}
              onChange={(e) => setForm((f) => ({ ...f, packageName: e.target.value }))}
              className="w-full bg-background border border-border rounded-sm px-3 py-2 text-sm font-mono text-foreground focus:border-primary outline-none"
              data-testid="select-package"
            >
              <option value="">— select package —</option>
              <option>Monthly Basic</option>
              <option>Monthly Premium</option>
              <option>Quarterly</option>
              <option>Annual</option>
            </select>
          </div>
          <div className="col-span-1">{field("dateOfBirth", "Date of Birth", "date")}</div>
          <div className="col-span-1">{field("startDate", "Start Date", "date")}</div>
          <div className="col-span-1">{field("endDate", "Expiry Date", "date")}</div>
        </div>
        )}
        {saveError && (
          <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-2 flex items-center gap-2 text-xs font-mono text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" /> {saveError}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={handleClose} className="rounded-none font-mono text-xs">Cancel</Button>
          <Button
            onClick={handleSave}
            disabled={isBusy || !form.name || (!isEdit && !form.employeeNo)}
            className="bg-primary text-black hover:bg-primary/90 rounded-none font-mono text-xs"
            data-testid="button-save-member"
          >
            <Save className="h-3 w-3 mr-1.5" />
            {isBusy ? "Saving…" : isEdit ? "Save Changes" : "Save Record"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Tab ─────────────────────────────────────────────────────────────────

export default function MembersTab({ readOnly = false, phoneOnlyEdit = false }: { readOnly?: boolean; phoneOnlyEdit?: boolean }) {
  const fingerprintOnly = readOnly && phoneOnlyEdit;
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "expired">("all");
  const [packageFilter, setPackageFilter] = useState<string>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<HistoryTarget | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [credentialMember, setCredentialMember] = useState<Member | null>(null);
  const [credentialOpen, setCredentialOpen] = useState(false);
  const [editMember, setEditMember] = useState<Member | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [renewMember, setRenewMember] = useState<Member | null>(null);
  const [renewOpen, setRenewOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [localPushMember, setLocalPushMember] = useState<Member | null>(null);
  const [localPushError, setLocalPushError] = useState<string | null>(null);
  const [localPushingId, setLocalPushingId] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const {
    data,
    isLoading,
    isError: membersLoadFailed,
    error: membersLoadError,
    refetch: refetchMembers,
  } = useListMembers({ query: { queryKey: getListMembersQueryKey(), staleTime: 5 * 60_000 } });
  const deleteMember = useDeleteMember();

  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];
  const existingNos = new Set(members.map((m) => m.employeeNo));

  const uniquePackages = Array.from(
    new Set(members.map((m) => m.packageName).filter(Boolean))
  ).sort() as string[];

  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const filtered = members.filter((m) => {
    const q = search.toLowerCase();
    const matchSearch =
      m.name.toLowerCase().includes(q) ||
      m.employeeNo.toLowerCase().includes(q) ||
      (m.phone || "").includes(q) ||
      (m.email || "").toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || m.computedStatus === statusFilter;
    const matchPackage = packageFilter === "all" || m.packageName === packageFilter;
    return matchSearch && matchStatus && matchPackage;
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });
  const confirmLocalPush = (member: Member) => {
    setLocalPushError(null);
    setLocalPushMember(member);
  };
  const handleLocalPush = async () => {
    if (!localPushMember || localPushingId) return;
    const member = localPushMember;
    setLocalPushingId(member.id);
    setLocalPushError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const result = await pushMemberToLocalTerminal(
        member.id,
        token,
        Boolean(member.photoUrl?.trim()),
      );
      const userPushes = result.results.filter((device) => device.userPush).length;
      const cardPushes = result.results.filter((device) => device.cardPush).length;
      const facePushes = result.results.filter((device) => device.facePush).length;
      const syncedDetails = [
        `${userPushes} member record${userPushes === 1 ? "" : "s"}`,
        ...(cardPushes ? [`${cardPushes} card${cardPushes === 1 ? "" : "s"}`] : []),
        ...(facePushes ? [`${facePushes} face photo${facePushes === 1 ? "" : "s"}`] : []),
      ];
      toast.success(`${member.name} synced locally: ${syncedDetails.join(", ")}.`);
      setLocalPushMember(null);
      refresh();
    } catch (error) {
      setLocalPushError((error as Error).message);
    } finally {
      setLocalPushingId(null);
    }
  };
  const retryMembers = () => { void refetchMembers(); };
  const membersLoadErrorMessage =
    membersLoadError instanceof Error && membersLoadError.message
      ? membersLoadError.message
      : "The member service is unavailable. Your saved member data has not been deleted.";
  const hasCachedMembers = Array.isArray((data as { members?: unknown } | undefined)?.members);

  const handleDelete = (id: string) => {
    if (!confirm("Remove this member from the roster?")) return;
    deleteMember.mutate({ id }, { onSuccess: refresh });
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (packageFilter !== "all") params.set("package", packageFilter);
      if (search) params.set("search", search);
      const token = typeof window !== "undefined" ? localStorage.getItem("deffizzy_token") : null;
      const r = await fetch(`/api/members/bulk?${params.toString()}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Delete failed");
      setDeleteAllOpen(false);
      refresh();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setDeletingAll(false);
    }
  };

  function openHistory(m: Member) {
    setHistoryTarget({ employeeNo: m.employeeNo, name: m.name, id: m.id });
    setHistoryOpen(true);
  }

  const activeCount = members.filter((m) => m.computedStatus === "active").length;
  const expiredCount = members.filter((m) => m.computedStatus === "expired").length;
  const expiringSoonCount = members.filter((m) => {
    if (!m.endDate || m.computedStatus !== "active") return false;
    const exp = new Date(m.endDate);
    return exp >= now && exp <= in7Days;
  }).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Member Management</h2>
          <p className="text-muted-foreground font-mono text-sm">
            Roster · search, filter, and view attendance history
          </p>
          {phoneOnlyEdit ? (
            <p className="mt-1 text-xs font-mono uppercase tracking-wider text-amber-400">
              Phone-only edit access · all other member details are locked
            </p>
          ) : readOnly && (
            <p className="mt-1 text-xs font-mono uppercase tracking-wider text-amber-400">
              View only · use Onboarding, QR Studio, or Face ID for changes
            </p>
          )}
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportCsv(members)}
            className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary"
            data-testid="button-export-members"
            disabled={members.length === 0}
          >
            <Download className="h-3 w-3 mr-1.5" /> Export CSV
          </Button>
          {!readOnly && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setImportOpen(true)}
                className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs"
                data-testid="button-open-import"
              >
                <Upload className="h-3 w-3 mr-1.5" /> Import CSV
              </Button>
              <Button
                size="sm"
                onClick={() => setAddOpen(true)}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs"
                data-testid="button-add-member"
              >
                <Plus className="h-3 w-3 mr-1.5" /> Add Member
              </Button>
            </>
          )}
        </div>
      </div>

      {membersLoadFailed && (
        <div
          className="border border-destructive/40 bg-destructive/10 rounded-sm p-4 flex flex-col sm:flex-row sm:items-center gap-3"
          role="alert"
        >
          <AlertTriangle className="h-5 w-5 text-destructive flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-destructive">Member data could not be loaded</div>
            <div className="text-xs font-mono text-destructive/80 mt-1">
              {membersLoadErrorMessage}. The screen is not showing an empty roster as real data.
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={retryMembers}
            disabled={isLoading}
            className="rounded-none border-destructive/40 text-destructive hover:bg-destructive/10 font-mono text-xs flex-shrink-0"
          >
            <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
            Retry
          </Button>
        </div>
      )}

      {/* Stats cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total Members", value: membersLoadFailed && !hasCachedMembers ? "—" : members.length, color: "text-foreground", border: "border-border" },
          { label: "Active", value: membersLoadFailed && !hasCachedMembers ? "—" : activeCount, color: "text-primary", border: "border-primary/20" },
          { label: "Expired", value: membersLoadFailed && !hasCachedMembers ? "—" : expiredCount, color: "text-destructive", border: "border-destructive/20" },
          { label: "Expiring (7d)", value: membersLoadFailed && !hasCachedMembers ? "—" : expiringSoonCount, color: "text-amber-400", border: "border-amber-400/20" },
        ].map(({ label, value, color, border }) => (
          <div key={label} className={`border ${border} bg-card rounded-sm p-3`}>
            <div className={`text-2xl font-display font-bold ${color}`}>{value}</div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1">{label}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3">
        {/* Search + package dropdown */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, ID, phone, or email…"
              className="pl-9 bg-card border-border font-mono text-sm focus-visible:border-primary"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="input-search-members"
            />
          </div>
          {uniquePackages.length > 0 && (
            <div className="relative w-full sm:w-52">
              <Filter className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
              <select
                value={packageFilter}
                onChange={(e) => setPackageFilter(e.target.value)}
                className="w-full bg-card border border-border rounded-sm pl-9 pr-8 py-2 text-sm font-mono text-foreground appearance-none focus:border-primary outline-none"
                data-testid="select-package-filter"
              >
                <option value="all">All Packages</option>
                {uniquePackages.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            </div>
          )}
        </div>
        {/* Status chips */}
        <div className="flex gap-1 flex-wrap">
          {(["all", "active", "expired"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              data-testid={`filter-${s}`}
              className={`px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border transition-all ${statusFilter === s ? s === "active" ? "bg-primary/10 text-primary border-primary/40" : s === "expired" ? "bg-destructive/10 text-destructive border-destructive/40" : "bg-foreground/10 text-foreground border-foreground/20" : "border-border text-muted-foreground hover:text-foreground"}`}
            >
              {s}
              {s !== "all" && (
                <span className="ml-1 opacity-60">{s === "active" ? activeCount : expiredCount}</span>
              )}
            </button>
          ))}
          {(search || statusFilter !== "all" || packageFilter !== "all") && (
            <button
              onClick={() => { setSearch(""); setStatusFilter("all"); setPackageFilter("all"); }}
              className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-all"
            >
              <X className="h-3 w-3 inline mr-1" />Clear
            </button>
          )}
          {filtered.length !== members.length && (
            <span className="px-3 py-1.5 text-xs font-mono text-muted-foreground/60">
              {filtered.length} of {members.length}
            </span>
          )}
          {filtered.length > 0 && !readOnly && (
            <button
              onClick={() => setDeleteAllOpen(true)}
              className="ml-auto px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border border-destructive/30 text-destructive/60 hover:text-destructive hover:border-destructive/60 hover:bg-destructive/5 transition-all"
              title={`Delete all ${filtered.length} member${filtered.length === 1 ? "" : "s"} matching current filters`}
            >
              <Trash2 className="h-3 w-3 inline mr-1" />
              Delete {filtered.length === members.length ? "All" : `Filtered (${filtered.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Bulk delete confirmation dialog */}
      <Dialog open={deleteAllOpen} onOpenChange={setDeleteAllOpen}>
        <DialogContent className="bg-card border-border rounded-sm max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-foreground flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-destructive" />
              Delete {filtered.length} Member{filtered.length === 1 ? "" : "s"}?
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <p className="text-sm font-mono text-muted-foreground">
              This will permanently remove{" "}
              <span className="font-bold text-destructive">{filtered.length} member{filtered.length === 1 ? "" : "s"}</span>{" "}
              from the roster.
            </p>
            {(statusFilter !== "all" || packageFilter !== "all" || search) && (
              <div className="bg-muted/30 border border-border rounded-sm p-2 text-[11px] font-mono text-muted-foreground space-y-0.5">
                {statusFilter !== "all" && <div>Status: <span className="text-foreground">{statusFilter}</span></div>}
                {packageFilter !== "all" && <div>Package: <span className="text-foreground">{packageFilter}</span></div>}
                {search && <div>Search: <span className="text-foreground">"{search}"</span></div>}
              </div>
            )}
            <p className="text-xs font-mono text-destructive/70">This action cannot be undone.</p>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-none font-mono text-xs"
              onClick={() => setDeleteAllOpen(false)}
              disabled={deletingAll}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="rounded-none font-mono text-xs"
              onClick={handleDeleteAll}
              disabled={deletingAll}
            >
              {deletingAll ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> Deleting…</> : <>Delete {filtered.length}</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Member grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-36 bg-card border border-border rounded-sm" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 flex flex-col items-center gap-4 text-center border border-dashed border-border rounded-sm bg-card/30">
          <Users className="h-12 w-12 text-muted-foreground/30" />
          <div>
            <div className="font-display font-bold text-foreground">No members found</div>
            <div className="text-xs font-mono text-muted-foreground mt-1">
              {members.length === 0 ? "Import a CSV or add members manually to get started" : "Try adjusting your search or filter"}
            </div>
          </div>
          {members.length === 0 && !readOnly && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} className="rounded-none border-primary/40 text-primary font-mono text-xs">
                <Upload className="h-3 w-3 mr-1.5" /> Import CSV
              </Button>
              <Button size="sm" onClick={() => setAddOpen(true)} className="rounded-none bg-primary text-black font-mono text-xs">
                <Plus className="h-3 w-3 mr-1.5" /> Add Member
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => (
            <div
              key={m.id}
              className="border border-border bg-card rounded-sm p-4 hover:border-primary/40 transition-colors relative group"
              data-testid={`card-member-${m.id}`}
            >
              {/* Delete remains unavailable to Front Desk; phone edit is granted separately below. */}
              {!readOnly && (
                <button
                  onClick={() => handleDelete(m.id)}
                  className="absolute top-3 right-3 w-6 h-6 rounded-sm border border-transparent opacity-0 group-hover:opacity-100 hover:border-destructive hover:bg-destructive/10 flex items-center justify-center transition-all text-muted-foreground hover:text-destructive"
                  data-testid={`button-delete-${m.id}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}

              <div className="flex items-start gap-3 pr-8">
                {/* Avatar */}
                <div className={`w-10 h-10 rounded-sm flex items-center justify-center flex-shrink-0 font-display font-bold text-sm overflow-hidden ${m.computedStatus === "active" ? "bg-primary/10 text-primary border border-primary/30" : "bg-destructive/10 text-destructive border border-destructive/30"}`}>
                  {m.photoUrl
                    ? <img src={m.photoUrl} alt={m.name} className="w-full h-full object-cover" />
                    : (m.name || "?").slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-foreground truncate">{m.name}</div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <span className="font-mono text-xs text-primary/70">{m.employeeNo}</span>
                    {m.primaryPayerId
                      ? <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400/80">Joiner</span>
                      : m.groupId
                        ? <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary/80">Primary Payer</span>
                        : null
                    }
                  </div>
                </div>
              </div>

              {/* History button */}
              <button
                onClick={() => openHistory(m)}
                className="absolute top-3 right-10 w-6 h-6 rounded-sm border border-transparent opacity-0 group-hover:opacity-100 hover:border-primary/40 hover:bg-primary/10 flex items-center justify-center transition-all text-muted-foreground hover:text-primary"
                title="View attendance history"
                data-testid={`button-history-${m.id}`}
              >
                <History className="h-3 w-3" />
              </button>

              {(!readOnly || phoneOnlyEdit) && (
                <>
                  {/* Credential button */}
                  {(!readOnly || fingerprintOnly) && <button
                    onClick={() => { setCredentialMember(m); setCredentialOpen(true); }}
                    className="absolute top-3 right-[68px] w-6 h-6 rounded-sm border border-transparent opacity-0 group-hover:opacity-100 hover:border-amber-400/40 hover:bg-amber-400/10 flex items-center justify-center transition-all text-muted-foreground hover:text-amber-400"
                    title="Enroll credentials"
                    data-testid={`button-credential-${m.id}`}
                  >
                    <Key className="h-3 w-3" />
                  </button>}

                  {/* Edit button */}
                  <button
                    onClick={() => { setEditMember(m); setEditOpen(true); }}
                    className="absolute top-3 right-[102px] w-6 h-6 rounded-sm border border-transparent opacity-0 group-hover:opacity-100 hover:border-primary/40 hover:bg-primary/10 flex items-center justify-center transition-all text-muted-foreground hover:text-primary"
                    title="Edit member"
                    data-testid={`button-edit-${m.id}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2 pt-3 border-t border-border">
                <div>
                  <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Package</div>
                  <div className="text-xs font-mono text-foreground truncate mt-0.5">{m.packageName || "—"}</div>
                </div>
                <div>
                  <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Expiry</div>
                  <div className="text-xs font-mono text-foreground mt-0.5">
                    {m.endDate ? new Date(m.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "2-digit" }) : "—"}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                <Badge
                  className={`text-[10px] font-mono tracking-widest rounded-sm border px-2 ${m.computedStatus === "active" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}
                >
                  {(m.computedStatus ?? "").toUpperCase()}
                </Badge>
                {!readOnly && (
                  <button
                    onClick={() => { setRenewMember(m); setRenewOpen(true); }}
                    title="Renew membership"
                    data-testid={`button-renew-${m.id}`}
                    className="flex items-center gap-1 px-2 py-1 rounded-sm border border-primary/20 text-primary/70 hover:border-primary/50 hover:text-primary hover:bg-primary/5 transition-colors font-mono text-[9px] font-bold"
                  >
                    <RefreshCw className="h-2.5 w-2.5" /> RENEW
                  </button>
                )}
                <div className="flex items-center gap-1">
                  {/* Credential type badge */}
                  {m.credentialType === "rfid" && (
                    <span title={m.cardNo ? `Card: ${m.cardNo}` : "RFID — no card enrolled"} className={`flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border ${m.cardNo ? "border-primary/30 text-primary bg-primary/5" : "border-border text-muted-foreground/40"}`}>
                      <CreditCard className="h-2.5 w-2.5" /> RFID
                    </span>
                  )}
                  {m.credentialType === "face" && (
                    <span title={m.hasFaceEnrolled ? "Face enrolled & synced" : "Face — not yet enrolled"} className={`flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border ${m.hasFaceEnrolled ? "border-secondary/30 text-secondary bg-secondary/5" : "border-border text-muted-foreground/40"}`}>
                      <Camera className="h-2.5 w-2.5" /> FACE
                    </span>
                  )}
                  {m.credentialType === "fingerprint" && (
                    <span title="Fingerprint" className="flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground/40">
                      <Fingerprint className="h-2.5 w-2.5" /> FP
                    </span>
                  )}
                  {(m.credentialType === "qr" || !m.credentialType) && (
                    <span title="QR Code" className="flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground/40">
                      <QrCode className="h-2.5 w-2.5" /> QR
                    </span>
                  )}
                  {/* Synced indicator */}
                  {m.lastSyncedAt && (
                    <span title={`Last synced ${new Date(m.lastSyncedAt).toLocaleDateString("en-GH")}`} className="flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border border-primary/20 text-primary/60 bg-primary/3">
                      <Wifi className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                className="mt-3 w-full rounded-none border-primary/30 text-primary hover:bg-primary/10 font-mono text-[10px]"
                onClick={() => confirmLocalPush(m)}
                disabled={localPushingId === m.id}
                title="Push the available details for this member to the configured local terminal"
                data-testid={`button-local-push-${m.id}`}
              >
                {localPushingId === m.id
                  ? <><Loader2 className="mr-1.5 h-3 w-3 animate-spin" />Pushing locally…</>
                  : <><Wifi className="mr-1.5 h-3 w-3" />{m.photoUrl?.trim() ? "Push member and face locally" : "Push member locally"}</>}
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Dialogs */}
      {(!readOnly || phoneOnlyEdit) && (
        <>
          {!readOnly && <MemberFormDialog open={addOpen} onClose={() => setAddOpen(false)} onSaved={refresh} />}
          <MemberFormDialog
            open={editOpen}
            editMember={editMember ?? undefined}
            phoneOnlyEdit={phoneOnlyEdit}
            onClose={() => { setEditOpen(false); setEditMember(null); }}
            onSaved={refresh}
          />
          {!readOnly && <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} existingNos={existingNos} onImported={refresh} />}
           {(!readOnly || fingerprintOnly) && <CredentialEnrollmentDialog
              member={credentialMember}
              open={credentialOpen}
              fingerprintOnly={fingerprintOnly}
              onClose={() => { setCredentialOpen(false); setCredentialMember(null); }}
            />}
          {!readOnly && renewMember && (
              <Dialog open={renewOpen} onOpenChange={(v) => { if (!v) { setRenewOpen(false); setRenewMember(null); } }}>
                <RenewDialog
                  member={renewMember}
                  onClose={() => { setRenewOpen(false); setRenewMember(null); }}
                  onRenewed={refresh}
                />
              </Dialog>
            )}
        </>
      )}

      {/* History Sheet */}
      <MemberHistorySheet
        target={historyTarget}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />

      <Dialog
        open={!!localPushMember}
        onOpenChange={(open) => {
          if (!open && !localPushingId) {
            setLocalPushMember(null);
            setLocalPushError(null);
          }
        }}
      >
        <DialogContent className="bg-card border border-primary/40 text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-lg tracking-wider text-primary flex items-center gap-2">
              <Wifi className="h-4 w-4" />
              Push {localPushMember?.name ?? "member"} locally?
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="font-mono text-xs text-muted-foreground">
              This action requires the gym staff PC and its local sync helper. It updates the member on the configured
              LAN terminal, sends the saved card if present, and pushes an available face photo. If no face photo is available,
              the member details and saved card are still synced. It does not use cloud terminals.
            </p>
            {localPushMember?.photoUrl && (
              <img
                src={localPushMember.photoUrl}
                alt={`Saved profile photo for ${localPushMember.name}`}
                className="mx-auto max-h-48 rounded-sm object-contain"
              />
            )}
            {localPushError && (
              <p role="alert" className="rounded-sm border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive">
                {localPushError}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setLocalPushMember(null)}
              disabled={!!localPushingId}
              className="font-mono text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleLocalPush()}
              disabled={!localPushMember || !!localPushingId}
              className="font-mono text-xs"
              data-testid="button-confirm-member-local-push"
            >
              {localPushingId
                ? <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />Pushing…</>
                : "Confirm local push"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
