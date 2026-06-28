import { useState, useMemo } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import {
  UserPlus, ClipboardCheck, ChevronRight, ChevronLeft,
  Wand2, Shield, Package, Printer, Download, RefreshCw,
  CheckCircle, AlertTriangle, User, Phone, Mail, Heart,
  Calendar, CreditCard, Zap, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useUpsertMember, useListMembers,
  getListMembersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

// ─── Types ────────────────────────────────────────────────────────────────────

interface FormData {
  // Step 1 — personal
  name: string;
  phone: string;
  email: string;
  emergencyName: string;
  emergencyPhone: string;
  // Step 2 — identity
  employeeNo: string;
  // Step 3 — package
  packageName: string;
  startDate: string;
  endDate: string;
  credentialType: "qr" | "rfid" | "face";
}

const EMPTY: FormData = {
  name: "", phone: "", email: "", emergencyName: "", emergencyPhone: "",
  employeeNo: "", packageName: "", startDate: "", endDate: "", credentialType: "qr",
};

// ─── Packages ────────────────────────────────────────────────────────────────

const PACKAGES = [
  { name: "Monthly Basic",   price: 2500,  months: 1,  color: "border-border",          desc: "Full gym access · 1 month" },
  { name: "Monthly Premium", price: 4500,  months: 1,  color: "border-secondary/50",    desc: "Full access + classes · 1 month" },
  { name: "Quarterly",       price: 10000, months: 3,  color: "border-primary/50",      desc: "Full access + classes · 3 months" },
  { name: "Annual",          price: 35000, months: 12, color: "border-amber-400/50",    desc: "All-in · 12 months · best value" },
];

function addMonths(date: string, months: number): string {
  if (!date) return "";
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

// ─── Auto-ID generator ────────────────────────────────────────────────────────

function generateId(existing: string[]): string {
  const nums = existing
    .map((s) => parseInt(s.replace(/\D/g, ""), 10))
    .filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;
  return `MBR${String(max + 1).padStart(4, "0")}`;
}

// ─── QR payload ──────────────────────────────────────────────────────────────

function qrPayload(f: FormData) {
  return JSON.stringify({ id: f.employeeNo, name: f.name, pkg: f.packageName, exp: f.endDate, iss: "iSHIELD" });
}

function downloadQrPng(employeeNo: string) {
  const canvas = document.getElementById("onboard-qr-canvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `qr_${employeeNo}.png`;
  a.click();
}

function printQrCard(f: FormData) {
  const payload = encodeURIComponent(qrPayload(f));
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><title>iSHIELD Pass</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>
<style>
  body{font-family:monospace;display:flex;justify-content:center;padding:40px;background:#fff}
  .card{width:240px;border:2px solid #000;border-radius:6px;padding:20px;display:flex;flex-direction:column;align-items:center;gap:10px}
  .logo{font-size:11px;font-weight:bold;letter-spacing:.2em}
  .qr{width:180px;height:180px}
  .name{font-size:14px;font-weight:bold;text-align:center}
  .meta{font-size:10px;color:#555;text-align:center}
  .pkg{font-size:10px;background:#f0f0f0;padding:3px 10px;border-radius:3px}
  .exp{font-size:9px;color:#888}
  @media print{body{padding:0}}
</style></head><body>
<div class="card">
  <div class="logo">iSHIELD GYM</div>
  <div class="qr" id="qr"></div>
  <div class="name">${f.name}</div>
  <div class="meta">${f.employeeNo}</div>
  ${f.packageName ? `<div class="pkg">${f.packageName}</div>` : ""}
  ${f.endDate ? `<div class="exp">Expires ${new Date(f.endDate).toLocaleDateString("en-GH",{month:"short",day:"numeric",year:"numeric"})}</div>` : ""}
</div>
<script>new QRCode(document.getElementById("qr"),{text:decodeURIComponent("${payload}"),width:180,height:180,colorDark:"#000",colorLight:"#fff",correctLevel:QRCode.CorrectLevel.M});setTimeout(function(){window.print()},600);<\/script>
</body></html>`);
  win.document.close();
}

// ─── Step indicators ──────────────────────────────────────────────────────────

const STEPS = [
  { num: 1, label: "Member Info",    icon: User },
  { num: 2, label: "Identity",       icon: CreditCard },
  { num: 3, label: "Package",        icon: Package },
  { num: 4, label: "Review",         icon: ClipboardCheck },
  { num: 5, label: "QR Pass",        icon: Zap },
];

// ─── Sub-step components ──────────────────────────────────────────────────────

function Step1({ f, set }: { f: FormData; set: (k: keyof FormData, v: string) => void }) {
  const field = (key: keyof FormData, label: string, type = "text", placeholder = "", icon?: React.ReactNode) => (
    <div className="space-y-1.5">
      <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
        {icon}{label}
      </label>
      <Input
        type={type}
        value={f[key] as string}
        onChange={(e) => set(key, e.target.value)}
        placeholder={placeholder}
        className="bg-background border-border font-mono text-sm focus-visible:border-primary"
        data-testid={`input-${key}`}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2">{field("name", "Full Name *", "text", "Juan dela Cruz", <User className="h-3 w-3" />)}</div>
        {field("phone", "Phone *", "tel", "09171234567", <Phone className="h-3 w-3" />)}
        {field("email", "Email", "email", "juan@email.com", <Mail className="h-3 w-3" />)}
      </div>

      <div className="pt-3 border-t border-border space-y-3">
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
          <Heart className="h-3 w-3 text-destructive" /> Emergency Contact
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {field("emergencyName", "Contact Name", "text", "Maria dela Cruz")}
          {field("emergencyPhone", "Contact Phone", "tel", "09181234567")}
        </div>
      </div>
    </div>
  );
}

function Step2({ f, set, existingNos }: { f: FormData; set: (k: keyof FormData, v: string) => void; existingNos: string[] }) {
  const isDuplicate = f.employeeNo && existingNos.includes(f.employeeNo);
  const auto = generateId(existingNos);

  return (
    <div className="space-y-5">
      <div className="border border-border bg-background/50 rounded-sm p-4 flex items-center gap-4">
        <div className="w-12 h-12 rounded-sm bg-primary/10 border border-primary/30 flex items-center justify-center font-display font-bold text-primary text-lg flex-shrink-0">
          {f.name.slice(0, 2).toUpperCase() || "??"}
        </div>
        <div>
          <div className="font-display font-bold text-foreground">{f.name || "—"}</div>
          <div className="text-xs font-mono text-muted-foreground">{f.phone || "—"}</div>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <CreditCard className="h-3 w-3" /> Employee / Member No. *
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              value={f.employeeNo}
              onChange={(e) => set("employeeNo", e.target.value)}
              placeholder={auto}
              className={`bg-background font-mono text-sm focus-visible:border-primary ${isDuplicate ? "border-destructive" : "border-border"}`}
              data-testid="input-employeeNo"
            />
            {f.employeeNo && (
              <div className={`absolute right-3 top-2.5 ${isDuplicate ? "text-destructive" : "text-primary"}`}>
                {isDuplicate ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
              </div>
            )}
          </div>
          <Button
            variant="outline"
            onClick={() => set("employeeNo", auto)}
            className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs flex-shrink-0"
            data-testid="button-auto-id"
          >
            <Wand2 className="h-3.5 w-3.5 mr-1.5" /> Auto
          </Button>
        </div>
        {isDuplicate && (
          <p className="text-xs font-mono text-destructive flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" /> This ID is already in use — choose another
          </p>
        )}
        {f.employeeNo && !isDuplicate && (
          <p className="text-xs font-mono text-primary flex items-center gap-1">
            <CheckCircle className="h-3 w-3" /> ID available
          </p>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <Shield className="h-3 w-3" /> Credential Type
        </label>
        <div className="grid grid-cols-3 gap-2">
          {(["qr", "rfid", "face"] as const).map((type) => (
            <button
              key={type}
              onClick={() => set("credentialType", type)}
              data-testid={`cred-${type}`}
              className={`p-3 rounded-sm border text-center transition-all ${f.credentialType === type ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}
            >
              <div className="font-mono text-xs font-bold uppercase">{type === "qr" ? "QR Code" : type === "rfid" ? "RFID Card" : "Face ID"}</div>
              <div className="text-[10px] font-mono text-muted-foreground/60 mt-0.5">
                {type === "qr" ? "Printable pass" : type === "rfid" ? "Physical card" : "Biometric"}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Step3({ f, set }: { f: FormData; set: (k: keyof FormData, v: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);

  const handlePackage = (pkg: typeof PACKAGES[0]) => {
    set("packageName", pkg.name);
    const start = f.startDate || today;
    set("startDate", start);
    set("endDate", addMonths(start, pkg.months));
  };

  return (
    <div className="space-y-5">
      {/* Package grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {PACKAGES.map((pkg) => {
          const selected = f.packageName === pkg.name;
          return (
            <button
              key={pkg.name}
              onClick={() => handlePackage(pkg)}
              data-testid={`pkg-${pkg.name}`}
              className={`p-4 rounded-sm border text-left transition-all group ${selected ? `bg-primary/5 border-primary/60 shadow-[0_0_12px_rgba(0,255,255,0.05)]` : `${pkg.color} bg-card hover:bg-primary/3`}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className={`font-display font-bold text-sm ${selected ? "text-primary" : "text-foreground"}`}>{pkg.name}</div>
                  <div className="text-xs font-mono text-muted-foreground mt-0.5">{pkg.desc}</div>
                </div>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${selected ? "border-primary bg-primary/20" : "border-border"}`}>
                  {selected && <div className="w-2 h-2 rounded-full bg-primary" />}
                </div>
              </div>
              <div className={`mt-3 text-2xl font-display font-bold ${selected ? "text-primary" : "text-foreground"}`}>
                GH₵{pkg.price.toLocaleString()}
                <span className="text-xs font-mono font-normal text-muted-foreground ml-1">/ {pkg.months === 1 ? "month" : `${pkg.months} months`}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Date range */}
      <div className="grid grid-cols-2 gap-4 pt-2">
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Calendar className="h-3 w-3" /> Start Date *
          </label>
          <Input
            type="date"
            value={f.startDate}
            min={today}
            onChange={(e) => {
              set("startDate", e.target.value);
              const pkg = PACKAGES.find((p) => p.name === f.packageName);
              if (pkg) set("endDate", addMonths(e.target.value, pkg.months));
            }}
            className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary"
            data-testid="input-startDate"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Calendar className="h-3 w-3" /> Expiry Date *
          </label>
          <Input
            type="date"
            value={f.endDate}
            min={f.startDate || today}
            onChange={(e) => set("endDate", e.target.value)}
            className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary"
            data-testid="input-endDate"
          />
        </div>
      </div>

      {f.packageName && f.startDate && f.endDate && (
        <div className="p-3 border border-primary/20 bg-primary/5 rounded-sm flex items-center gap-3">
          <CheckCircle className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-xs font-mono text-muted-foreground">
            <span className="text-primary font-bold">{f.packageName}</span> — active from{" "}
            {new Date(f.startDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })} to{" "}
            {new Date(f.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })}
          </span>
        </div>
      )}
    </div>
  );
}

function Step4({ f }: { f: FormData }) {
  const pkg = PACKAGES.find((p) => p.name === f.packageName);
  const rows = [
    { label: "Full Name",        value: f.name,          icon: <User className="h-3.5 w-3.5" /> },
    { label: "Phone",            value: f.phone,         icon: <Phone className="h-3.5 w-3.5" /> },
    { label: "Email",            value: f.email || "—",  icon: <Mail className="h-3.5 w-3.5" /> },
    { label: "Emergency",        value: f.emergencyName ? `${f.emergencyName} · ${f.emergencyPhone}` : "—", icon: <Heart className="h-3.5 w-3.5 text-destructive" /> },
    { label: "Employee No.",     value: f.employeeNo,    icon: <CreditCard className="h-3.5 w-3.5" /> },
    { label: "Credential",       value: f.credentialType.toUpperCase(), icon: <Shield className="h-3.5 w-3.5" /> },
    { label: "Package",          value: f.packageName,   icon: <Package className="h-3.5 w-3.5" /> },
    { label: "Price",            value: pkg ? `GH₵${pkg.price.toLocaleString()}` : "—", icon: <Zap className="h-3.5 w-3.5" /> },
    { label: "Start",            value: f.startDate ? new Date(f.startDate).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" }) : "—", icon: <Calendar className="h-3.5 w-3.5" /> },
    { label: "Expiry",           value: f.endDate   ? new Date(f.endDate).toLocaleDateString(  "en-GH", { month: "long", day: "numeric", year: "numeric" }) : "—", icon: <Calendar className="h-3.5 w-3.5 text-destructive" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 flex items-center gap-3">
        <ClipboardCheck className="h-5 w-5 text-primary flex-shrink-0" />
        <div>
          <div className="font-mono text-sm font-bold text-foreground">Review before creating record</div>
          <div className="text-xs font-mono text-muted-foreground">This will register a new member in the system</div>
        </div>
      </div>

      <div className="border border-border rounded-sm overflow-hidden">
        {rows.map((r, i) => (
          <div key={r.label} className={`flex items-center gap-3 px-4 py-3 ${i % 2 === 0 ? "bg-card" : "bg-background/30"} ${i < rows.length - 1 ? "border-b border-border/50" : ""}`}>
            <div className="text-muted-foreground flex-shrink-0">{r.icon}</div>
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider w-28 flex-shrink-0">{r.label}</span>
            <span className="text-sm font-mono text-foreground font-medium">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Step5({ f, onReset }: { f: FormData; onReset: () => void }) {
  const payload = qrPayload(f);

  return (
    <div className="space-y-6">
      {/* Success banner */}
      <div className="border border-primary/40 bg-primary/5 rounded-sm p-5 flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
          <CheckCircle className="h-6 w-6 text-primary" />
        </div>
        <div>
          <div className="font-display font-bold text-lg text-foreground">{f.name} enrolled successfully</div>
          <div className="text-xs font-mono text-muted-foreground mt-0.5">
            {f.employeeNo} · {f.packageName} · expires {f.endDate ? new Date(f.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" }) : "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* QR */}
        <div className="flex flex-col items-center gap-4">
          <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider self-start flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-primary" /> Access QR Pass
          </div>
          <div className="rounded-sm p-5 border border-primary/20 bg-[#0A0A0F] flex flex-col items-center gap-3">
            <QRCodeSVG value={payload} size={180} level="M" fgColor="#00FFFF" bgColor="#0A0A0F" />
            <QRCodeCanvas id="onboard-qr-canvas" value={payload} size={512} level="M" fgColor="#00FFFF" bgColor="#0A0A0F" style={{ display: "none" }} />
            <div className="text-center">
              <div className="font-display font-bold text-sm text-white">{f.name}</div>
              <div className="text-[10px] font-mono text-primary/60 mt-0.5">{f.employeeNo}</div>
            </div>
          </div>
          <div className="flex gap-2 w-full">
            <Button onClick={() => downloadQrPng(f.employeeNo)} className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs" data-testid="button-download-qr">
              <Download className="h-3.5 w-3.5 mr-1.5" /> PNG
            </Button>
            <Button onClick={() => printQrCard(f)} variant="outline" className="flex-1 rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs" data-testid="button-print-qr">
              <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Card
            </Button>
          </div>
        </div>

        {/* Next steps */}
        <div className="space-y-3">
          <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 text-primary" /> Next Steps
          </div>
          {[
            { done: true,  label: "Member record created",       sub: "Saved to member roster" },
            { done: true,  label: "QR pass generated",           sub: "Ready to print or download" },
            { done: f.credentialType === "qr", label: "Credential provisioned", sub: f.credentialType === "qr" ? "QR code issued" : `${f.credentialType.toUpperCase()} — physical setup required` },
            { done: false, label: "Sync to access hardware",     sub: "Push to Hikvision devices via Access Control tab" },
          ].map((step, i) => (
            <div key={i} className={`flex items-start gap-3 p-3 rounded-sm border ${step.done ? "border-primary/20 bg-primary/5" : "border-border bg-card/50"}`}>
              <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${step.done ? "bg-primary/20 border border-primary/40" : "border border-border"}`}>
                {step.done
                  ? <CheckCircle className="h-3 w-3 text-primary" />
                  : <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />}
              </div>
              <div>
                <div className={`text-xs font-mono font-bold ${step.done ? "text-foreground" : "text-muted-foreground"}`}>{step.label}</div>
                <div className="text-[10px] font-mono text-muted-foreground/60">{step.sub}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Onboard another */}
      <div className="pt-2 flex items-center gap-3">
        <Button onClick={onReset} variant="outline" className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary" data-testid="button-onboard-another">
          <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Onboard Another Member
        </Button>
      </div>
    </div>
  );
}

// ─── Main Tab ─────────────────────────────────────────────────────────────────

export default function OnboardingTab() {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(EMPTY);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const { data } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const upsert = useUpsertMember();

  const members = (data as { members?: { id: string; employeeNo: string; startDate?: string }[] } | undefined)?.members ?? [];
  const existingNos = useMemo(() => members.map((m) => m.employeeNo), [members]);

  // Stats
  const today = new Date().toISOString().slice(0, 10);
  const completedToday = members.filter((m) => m.startDate?.startsWith(today)).length;

  const set = (k: keyof FormData, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const canNext = useMemo(() => {
    if (step === 1) return !!(form.name.trim() && form.phone.trim());
    if (step === 2) return !!(form.employeeNo.trim() && !existingNos.includes(form.employeeNo));
    if (step === 3) return !!(form.packageName && form.startDate && form.endDate);
    return true;
  }, [step, form, existingNos]);

  const handleNext = () => {
    if (step < 4) { setStep((s) => s + 1); return; }
    // Step 4 → submit
    setSubmitting(true);
    setError(null);
    upsert.mutate(
      {
        data: {
          employeeNo: form.employeeNo,
          name: form.name,
          phone: form.phone,
          email: form.email,
          packageName: form.packageName,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });
          setStep(5);
          setDone(true);
          setSubmitting(false);
        },
        onError: () => {
          setError("Failed to create member. Please try again.");
          setSubmitting(false);
        },
      }
    );
  };

  const handleReset = () => {
    setForm(EMPTY);
    setStep(1);
    setDone(false);
    setError(null);
  };

  const nextLabel = step === 4 ? (submitting ? "Creating…" : "Create Member") : "Continue";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Member Onboarding</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">New member intake — guided registration wizard</p>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Total Members",     value: members.length,    color: "text-foreground", icon: <Users className="h-4 w-4 text-muted-foreground" /> },
          { label: "Enrolled Today",    value: completedToday,    color: "text-primary",    icon: <CheckCircle className="h-4 w-4 text-primary" /> },
          { label: "Active Members",    value: members.filter((m: { computedStatus?: string } & typeof members[0]) => (m as unknown as { computedStatus?: string }).computedStatus === "active").length, color: "text-secondary", icon: <Shield className="h-4 w-4 text-secondary" /> },
        ].map((s) => (
          <div key={s.label} className="border border-border bg-card rounded-sm p-4 flex items-center gap-3">
            {s.icon}
            <div>
              <div className={`text-2xl font-display font-bold ${s.color}`}>{s.value}</div>
              <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Wizard card */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        {/* Step indicator */}
        <div className="border-b border-border px-6 py-4 bg-background/30">
          <div className="flex items-center gap-0">
            {STEPS.map((s, i) => {
              const isActive = s.num === step;
              const isPast   = s.num < step;
              const Icon = s.icon;
              return (
                <div key={s.num} className="flex items-center flex-1 last:flex-none">
                  <div className={`flex items-center gap-2 transition-all ${isActive ? "opacity-100" : isPast ? "opacity-70" : "opacity-30"}`}>
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 border transition-all ${isActive ? "bg-primary border-primary text-black" : isPast ? "bg-primary/20 border-primary/40 text-primary" : "border-border text-muted-foreground"}`}>
                      {isPast ? <CheckCircle className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                    </div>
                    <span className={`text-[10px] font-mono tracking-wider hidden sm:block ${isActive ? "text-primary font-bold" : "text-muted-foreground"}`}>
                      {s.label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div className={`flex-1 h-px mx-2 transition-all ${isPast ? "bg-primary/40" : "bg-border"}`} />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Step content */}
        <div className="p-6 md:p-8">
          {step === 1 && <Step1 f={form} set={set} />}
          {step === 2 && <Step2 f={form} set={set} existingNos={existingNos} />}
          {step === 3 && <Step3 f={form} set={set} />}
          {step === 4 && <Step4 f={form} />}
          {step === 5 && <Step5 f={form} onReset={handleReset} />}
        </div>

        {/* Footer nav */}
        {step < 5 && (
          <div className="border-t border-border px-6 py-4 flex items-center justify-between bg-background/20">
            <Button
              variant="outline"
              onClick={() => step > 1 ? setStep((s) => s - 1) : undefined}
              disabled={step === 1}
              className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
              data-testid="button-back"
            >
              <ChevronLeft className="h-3.5 w-3.5 mr-1.5" /> Back
            </Button>

            <div className="flex items-center gap-2">
              {error && (
                <span className="text-xs font-mono text-destructive flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> {error}
                </span>
              )}
              <div className="text-[10px] font-mono text-muted-foreground">
                Step {step} of {STEPS.length}
              </div>
              <Button
                onClick={handleNext}
                disabled={!canNext || submitting}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
                data-testid="button-next"
              >
                {nextLabel}
                {step < 4 && <ChevronRight className="h-3.5 w-3.5 ml-1.5" />}
                {step === 4 && !submitting && <CheckCircle className="h-3.5 w-3.5 ml-1.5" />}
                {submitting && <RefreshCw className="h-3.5 w-3.5 ml-1.5 animate-spin" />}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
