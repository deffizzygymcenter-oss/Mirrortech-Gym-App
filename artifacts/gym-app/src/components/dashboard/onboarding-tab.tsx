import { useState, useMemo, useEffect } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import {
  UserPlus, ClipboardCheck, ChevronRight, ChevronLeft,
  Wand2, Shield, Package, Printer, Download, RefreshCw,
  CheckCircle, AlertTriangle, User, Phone, Mail, Heart,
  Calendar, CreditCard, Zap, Users, Wallet, Receipt, Banknote,
  Smartphone, Hash, Key,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useUpsertMember, useListMembers, getListMembersQueryKey,
  useGetSettings,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import CredentialEnrollmentDialog from "@/components/dashboard/credential-enrollment-dialog";
import { PACKAGES, usePackages, packageColor, packageDesc, addDuration, durationLabel } from "@/lib/packages-store";

interface FormData {
  name: string; phone: string; email: string;
  emergencyName: string; emergencyPhone: string;
  employeeNo: string;
  packageName: string; startDate: string; endDate: string;
  credentialType: "qr" | "rfid" | "face" | "fingerprint";
  paymentMethod: "cash" | "momo" | "card" | "bank";
  paymentAmount: string;
  registrationFee: string;
  paymentRef: string;
}

const EMPTY: FormData = {
  name: "", phone: "", email: "", emergencyName: "", emergencyPhone: "",
  employeeNo: "", packageName: "", startDate: "", endDate: "",
  credentialType: "qr",
  paymentMethod: "cash", paymentAmount: "", registrationFee: "", paymentRef: "",
};

const PAYMENT_METHODS = [
  { key: "cash",  label: "Cash",         icon: Banknote,    sub: "Physical notes/coins" },
  { key: "momo",  label: "Mobile Money", icon: Smartphone,  sub: "MTN, Vodafone, AirtelTigo" },
  { key: "card",  label: "Card",         icon: CreditCard,  sub: "Debit / Credit" },
  { key: "bank",  label: "Bank Transfer",icon: Wallet,      sub: "Direct deposit" },
] as const;

const CREDENTIALS = [
  { key: "qr",          label: "QR Code",     sub: "Printable pass" },
  { key: "rfid",        label: "RFID Card",   sub: "Physical card" },
  { key: "face",        label: "Face ID",     sub: "Camera required" },
  { key: "fingerprint", label: "Fingerprint", sub: "Scanner required" },
] as const;

const STEPS = [
  { num: 1, label: "Member Info",  icon: User },
  { num: 2, label: "Identity",     icon: CreditCard },
  { num: 3, label: "Package",      icon: Package },
  { num: 4, label: "Payment",      icon: Wallet },
  { num: 5, label: "Review",       icon: ClipboardCheck },
  { num: 6, label: "Pass & Receipt", icon: Zap },
];


function generateId(existing: string[]): string {
  const nums = existing.map((s) => parseInt(s.replace(/\D/g, ""), 10)).filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;
  return `MBR${String(max + 1).padStart(4, "0")}`;
}

function receiptNo(): string {
  return `RCP-${Date.now().toString(36).toUpperCase()}`;
}

function qrPayload(f: FormData) {
  return JSON.stringify({ id: f.employeeNo, name: f.name, pkg: f.packageName, exp: f.endDate, iss: "DEFFIZZY" });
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
  win.document.write(`<!DOCTYPE html><html><head><title>Deffizzy Pass</title>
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
  @media print{
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    body{padding:0;color:#000000 !important;font-weight:600 !important;text-shadow:none !important}
    *,body,p,span,div{color:#000000 !important;text-shadow:none !important;font-weight:600 !important}
    .meta,.exp,.pkg{color:#000000 !important;font-weight:600 !important}
    .logo,.name{font-weight:900 !important}
  }
</style></head><body>
<div class="card">
  <div class="logo">DEFFIZZY GYM</div>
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

function printReceipt(f: FormData, rno: string) {
  const pkg = PACKAGES.find((p) => p.name === f.packageName);
  const pmLabel = PAYMENT_METHODS.find((p) => p.key === f.paymentMethod)?.label ?? f.paymentMethod;
  const regFee = Number(f.registrationFee) || 0;
  const paid = Number(f.paymentAmount) || (pkg?.price ?? 0) + regFee;
  const balance = paid - (pkg?.price ?? 0) - regFee;
  const now = new Date();
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><title>Receipt ${rno}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:monospace;font-size:12px;width:300px;margin:0 auto;padding:10px;background:#fff;color:#000}
  .center{text-align:center}
  .logo{font-size:18px;font-weight:900;letter-spacing:.3em;margin-bottom:2px}
  .tagline{font-size:9px;letter-spacing:.1em;color:#555}
  hr{border:none;border-top:1px dashed #999;margin:8px 0}
  .row{display:flex;justify-content:space-between;margin:3px 0}
  .label{color:#555}
  .bold{font-weight:bold}
  .total-box{border:1px solid #000;padding:6px;margin:8px 0;text-align:center}
  .total-label{font-size:10px;letter-spacing:.1em}
  .total-value{font-size:22px;font-weight:900;letter-spacing:.05em}
  .footer{font-size:9px;text-align:center;color:#777;margin-top:8px}
  .status{background:#000;color:#fff;text-align:center;padding:4px;font-weight:bold;letter-spacing:.1em;margin:6px 0}
  @media print{
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    body{width:100%;color:#000000 !important;font-weight:600 !important;text-shadow:none !important}
    *,body,p,span,div,td,th,table{color:#000000 !important;text-shadow:none !important;font-weight:600 !important}
    .label,.tagline,.footer{color:#000000 !important;font-weight:600 !important}
    .bold,.logo{font-weight:900 !important}
  }
</style></head><body>
<div class="center">
  <div class="logo">DEFFIZZY</div>
  <div class="tagline">GYM AND FITNESS CENTER</div>
  <div style="font-size:9px;margin-top:2px;color:#777">MEMBERSHIP PAYMENT RECEIPT</div>
</div>
<hr>
<div class="row"><span class="label">Receipt No</span><span class="bold">${rno}</span></div>
<div class="row"><span class="label">Date</span><span>${now.toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"})}</span></div>
<div class="row"><span class="label">Time</span><span>${now.toLocaleTimeString("en-GH",{hour:"2-digit",minute:"2-digit"})}</span></div>
<hr>
<div class="row"><span class="label">Member</span><span class="bold">${f.name}</span></div>
<div class="row"><span class="label">Member No.</span><span>${f.employeeNo}</span></div>
<div class="row"><span class="label">Phone</span><span>${f.phone || "—"}</span></div>
<hr>
<div class="row"><span class="label">Package</span><span class="bold">${f.packageName || "—"}</span></div>
<div class="row"><span class="label">Valid From</span><span>${f.startDate ? new Date(f.startDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">Expires</span><span>${f.endDate ? new Date(f.endDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">Package Price</span><span>GH₵${(pkg?.price ?? 0).toLocaleString()}</span></div>
${regFee > 0 ? `<div class="row"><span class="label">Registration Fee (one-time)</span><span>GH₵${regFee.toLocaleString()}</span></div>` : ""}
<hr>
<div class="row"><span class="label">Payment Method</span><span class="bold">${pmLabel}</span></div>
${f.paymentRef ? `<div class="row"><span class="label">Reference</span><span>${f.paymentRef}</span></div>` : ""}
<div class="total-box">
  <div class="total-label">AMOUNT PAID</div>
  <div class="total-value">GH₵${paid.toLocaleString()}</div>
</div>
${balance > 0 ? `<div class="row"><span class="label">Change</span><span class="bold">GH₵${balance.toLocaleString()}</span></div>` : ""}
${balance < 0 ? `<div class="row"><span class="label" style="color:red">Balance Due</span><span class="bold" style="color:red">GH₵${Math.abs(balance).toLocaleString()}</span></div>` : ""}
<div class="status">PAYMENT CONFIRMED</div>
<div class="footer">
  Thank you for choosing Deffizzy Gym &amp; Fitness Center!<br>
  Keep this receipt as proof of payment.<br>
  ─────────────────────<br>
  Authorised Signature: _________________
</div>
<script>setTimeout(function(){window.print()},400);<\/script>
</body></html>`);
  win.document.close();
}

/* ── Field helper ── */
function Field({ label, value, onChange, type = "text", placeholder = "", icon, disabled }: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string; icon?: React.ReactNode; disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">{icon}{label}</label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled}
        className="bg-background border-border font-mono text-sm focus-visible:border-primary disabled:opacity-50" />
    </div>
  );
}

/* ── Step 1 ── */
function Step1({ f, set }: { f: FormData; set: (k: keyof FormData, v: string) => void }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <Field label="Full Name *" value={f.name} onChange={(v) => set("name", v)} placeholder="Kwame Mensah" icon={<User className="h-3 w-3" />} />
        </div>
        <Field label="Phone *" value={f.phone} onChange={(v) => set("phone", v)} type="tel" placeholder="024 123 4567" icon={<Phone className="h-3 w-3" />} />
        <Field label="Email" value={f.email} onChange={(v) => set("email", v)} type="email" placeholder="kwame@email.com" icon={<Mail className="h-3 w-3" />} />
      </div>
      <div className="pt-3 border-t border-border space-y-3">
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
          <Heart className="h-3 w-3 text-destructive" /> Emergency Contact
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Contact Name" value={f.emergencyName} onChange={(v) => set("emergencyName", v)} placeholder="Ama Mensah" />
          <Field label="Contact Phone" value={f.emergencyPhone} onChange={(v) => set("emergencyPhone", v)} type="tel" placeholder="054 987 6543" />
        </div>
      </div>
    </div>
  );
}

/* ── Step 2 ── */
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
          <CreditCard className="h-3 w-3" /> Member No. *
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input value={f.employeeNo} onChange={(e) => set("employeeNo", e.target.value)} placeholder={auto}
              className={`bg-background font-mono text-sm focus-visible:border-primary ${isDuplicate ? "border-destructive" : "border-border"}`} />
            {f.employeeNo && (
              <div className={`absolute right-3 top-2.5 ${isDuplicate ? "text-destructive" : "text-primary"}`}>
                {isDuplicate ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
              </div>
            )}
          </div>
          <Button variant="outline" onClick={() => set("employeeNo", auto)}
            className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs flex-shrink-0">
            <Wand2 className="h-3.5 w-3.5 mr-1.5" /> Auto
          </Button>
        </div>
        {isDuplicate && <p className="text-xs font-mono text-destructive flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> ID already in use</p>}
        {f.employeeNo && !isDuplicate && <p className="text-xs font-mono text-primary flex items-center gap-1"><CheckCircle className="h-3 w-3" /> ID available</p>}
      </div>

      <div className="space-y-2">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <Shield className="h-3 w-3" /> Access Credential
        </label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {CREDENTIALS.map(({ key, label, sub }) => (
            <button key={key} onClick={() => set("credentialType", key)}
              className={`p-3 rounded-sm border text-center transition-all ${f.credentialType === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
              <div className="font-mono text-xs font-bold">{label}</div>
              <div className="text-[10px] font-mono text-muted-foreground/60 mt-0.5">{sub}</div>
              {(key === "face" || key === "fingerprint") && (
                <div className="text-[9px] font-mono text-amber-400/80 mt-1">hardware req.</div>
              )}
            </button>
          ))}
        </div>
        {(f.credentialType === "face" || f.credentialType === "fingerprint") && (
          <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs font-mono text-muted-foreground">
              <span className="text-amber-400 font-bold">{f.credentialType === "face" ? "Face ID" : "Fingerprint"}</span> requires a compatible biometric device
              connected to the Hikvision access control system. The selection is recorded now — after registration you'll
              {f.credentialType === "face"
                ? " capture the member's photo from this PC's webcam, and it syncs to every terminal automatically the next time you click \"Sync All Active Members\" (no walk to the terminal required)."
                : " capture the fingerprint (USB reader, WebHID scanner, or an at-terminal scan), then it pushes to every terminal automatically."}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 3 ── */
function Step3({ f, set }: { f: FormData; set: (k: keyof FormData, v: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const handlePackage = (pkg: typeof PACKAGES[0]) => {
    set("packageName", pkg.name);
    const start = f.startDate || today;
    set("startDate", start);
    set("endDate", addDuration(start, pkg));
    set("paymentAmount", String(pkg.price + (Number(f.registrationFee) || 0)));
  };
  return (
    <div className="space-y-5">
      <div className="space-y-4">
        {PACKAGES.filter((p) => p.packageType !== "group").length > 0 && (
          <div className="space-y-2">
            <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground/60">Individual</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PACKAGES.filter((p) => p.packageType !== "group").map((pkg, i) => {
                const selected = f.packageName === pkg.name;
                return (
                  <button key={pkg.name} onClick={() => handlePackage(pkg)}
                    className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-primary/5 border-primary/60" : `${packageColor(i)} bg-card hover:bg-primary/3`}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className={`font-display font-bold text-sm ${selected ? "text-primary" : "text-foreground"}`}>{pkg.name}</div>
                        <div className="text-xs font-mono text-muted-foreground mt-0.5">{packageDesc(pkg)}</div>
                      </div>
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${selected ? "border-primary bg-primary/20" : "border-border"}`}>
                        {selected && <div className="w-2 h-2 rounded-full bg-primary" />}
                      </div>
                    </div>
                    <div className={`mt-3 text-2xl font-display font-bold ${selected ? "text-primary" : "text-foreground"}`}>
                      GH₵{pkg.price.toLocaleString()}
                      <span className="text-xs font-mono font-normal text-muted-foreground ml-1">/ {durationLabel(pkg)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {PACKAGES.filter((p) => p.packageType === "group").length > 0 && (
          <div className="space-y-2">
            <div className="text-[9px] font-mono uppercase tracking-widest text-amber-400/70">Group &amp; Family</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PACKAGES.filter((p) => p.packageType === "group").map((pkg) => {
                const selected = f.packageName === pkg.name;
                return (
                  <button key={pkg.name} onClick={() => handlePackage(pkg)}
                    className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-amber-400/5 border-amber-400/50" : "border-amber-400/20 bg-card hover:border-amber-400/40"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className={`font-display font-bold text-sm ${selected ? "text-amber-400" : "text-foreground"}`}>{pkg.name}</div>
                        <div className="text-xs font-mono text-muted-foreground mt-0.5">{packageDesc(pkg)}</div>
                      </div>
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${selected ? "border-amber-400 bg-amber-400/20" : "border-border"}`}>
                        {selected && <div className="w-2 h-2 rounded-full bg-amber-400" />}
                      </div>
                    </div>
                    <div className={`mt-3 text-2xl font-display font-bold ${selected ? "text-amber-400" : "text-foreground"}`}>
                      GH₵{pkg.price.toLocaleString()}
                      <span className="text-xs font-mono font-normal text-muted-foreground ml-1">/ {durationLabel(pkg)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4 pt-2">
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Start Date *</label>
          <Input type="date" value={f.startDate} min={today}
            onChange={(e) => { set("startDate", e.target.value); const pkg = PACKAGES.find((p) => p.name === f.packageName); if (pkg) set("endDate", addDuration(e.target.value, pkg)); }}
            className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Expiry Date *</label>
          <Input type="date" value={f.endDate} min={f.startDate || today} onChange={(e) => set("endDate", e.target.value)}
            className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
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

/* ── Step 4 — Payment ── */
function Step4({ f, set }: { f: FormData; set: (k: keyof FormData, v: string) => void }) {
  const [cashReceived, setCashReceived] = useState("");
  const pkg = PACKAGES.find((p) => p.name === f.packageName);
  const pkgPrice = pkg?.price ?? 0;
  const regFee = Number(f.registrationFee) || 0;
  const suggestedTotal = pkgPrice + regFee;
  const cashIn = Number(cashReceived) || 0;
  const feeCharged = f.paymentMethod === "cash" && cashReceived !== ""
    ? Math.min(cashIn, suggestedTotal)
    : (Number(f.paymentAmount) || suggestedTotal);
  const change = cashIn - suggestedTotal;

  useEffect(() => {
    if (f.paymentMethod !== "cash" || cashReceived === "") return;
    const charged = Math.min(cashIn, suggestedTotal);
    if (Number(f.paymentAmount) !== charged) {
      set("paymentAmount", String(charged));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cashReceived, f.paymentMethod, suggestedTotal]);

  return (
    <div className="space-y-5">
      {/* Amount due breakdown */}
      <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Amount Due</div>
          <Receipt className="h-5 w-5 text-primary/30" />
        </div>
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-muted-foreground">Package Price ({f.packageName || "—"})</span>
          <span className="text-foreground font-bold">GH₵{pkgPrice.toLocaleString()}</span>
        </div>
        {regFee > 0 && (
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-muted-foreground">Registration Fee (one-time)</span>
            <span className="text-foreground font-bold">GH₵{regFee.toLocaleString()}</span>
          </div>
        )}
        <div className="border-t border-primary/20 pt-2 flex items-center justify-between">
          <span className="font-mono text-xs text-muted-foreground">Grand Total</span>
          <span className="font-display font-bold text-2xl text-primary">GH₵{feeCharged.toLocaleString()}</span>
        </div>
      </div>

      {/* Payment method */}
      <div className="space-y-2">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Payment Method *</label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {PAYMENT_METHODS.map(({ key, label, icon: Icon, sub }) => (
            <button key={key} onClick={() => set("paymentMethod", key)}
              className={`p-3 rounded-sm border text-center transition-all ${f.paymentMethod === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
              <Icon className={`h-4 w-4 mx-auto mb-1.5 ${f.paymentMethod === key ? "text-primary" : "text-muted-foreground"}`} />
              <div className="font-mono text-xs font-bold">{label}</div>
              <div className="text-[9px] font-mono text-muted-foreground/60 mt-0.5">{sub}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Banknote className="h-3 w-3" /> Amount Charged (GH₵) *
          </label>
          <Input type="number" value={f.paymentAmount} onChange={(e) => set("paymentAmount", e.target.value)}
            placeholder={String(suggestedTotal)} className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Hash className="h-3 w-3" /> Reference / Transaction No.
          </label>
          <Input value={f.paymentRef} onChange={(e) => set("paymentRef", e.target.value)}
            placeholder={f.paymentMethod === "cash" ? "Optional" : "e.g. MoMo ref, POS receipt"}
            className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
        </div>
      </div>

      {/* Cash received + change — only shown for cash */}
      {f.paymentMethod === "cash" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Banknote className="h-3 w-3" /> Cash Received from Client (GH₵)
            </label>
            <Input type="number" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)}
              placeholder="Enter amount handed by client"
              className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>
          {cashReceived !== "" && (
            <div className={`rounded-sm border p-3 flex items-center justify-between ${change >= 0 ? "border-primary/20 bg-primary/5" : "border-destructive/20 bg-destructive/5"}`}>
              <span className="font-mono text-xs text-muted-foreground">
                {change >= 0 ? "Change to give back:" : "Balance still owed:"}
              </span>
              <span className={`font-display font-bold text-lg ${change >= 0 ? "text-primary" : "text-destructive"}`}>
                GH₵{Math.abs(change).toLocaleString("en-GH")}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Step 5 — Review ── */
function Step5({ f }: { f: FormData }) {
  const pkg = PACKAGES.find((p) => p.name === f.packageName);
  const pmLabel = PAYMENT_METHODS.find((p) => p.key === f.paymentMethod)?.label ?? f.paymentMethod;
  const sections = [
    {
      title: "Member Details",
      rows: [
        { label: "Full Name",      value: f.name },
        { label: "Phone",          value: f.phone },
        { label: "Email",          value: f.email || "—" },
        { label: "Emergency",      value: f.emergencyName ? `${f.emergencyName} · ${f.emergencyPhone}` : "—" },
      ],
    },
    {
      title: "Identity",
      rows: [
        { label: "Member No.",     value: f.employeeNo },
        { label: "Credential",     value: f.credentialType.toUpperCase() },
      ],
    },
    {
      title: "Package",
      rows: [
        { label: "Package",        value: f.packageName },
        { label: "Price",          value: pkg ? `GH₵${pkg.price.toLocaleString()}` : "—" },
        { label: "Start",          value: f.startDate ? new Date(f.startDate).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" }) : "—" },
        { label: "Expiry",         value: f.endDate   ? new Date(f.endDate).toLocaleDateString("en-GH",   { month: "long", day: "numeric", year: "numeric" }) : "—" },
      ],
    },
    {
      title: "Payment",
      rows: [
        { label: "Method",         value: pmLabel },
        ...(Number(f.registrationFee) > 0 ? [{ label: "Registration Fee", value: `GH₵${Number(f.registrationFee).toLocaleString()} (one-time)` }] : []),
        { label: "Amount Paid",    value: `GH₵${Number(f.paymentAmount || (pkg?.price ?? 0) + (Number(f.registrationFee) || 0)).toLocaleString()}` },
        { label: "Reference",      value: f.paymentRef || "—" },
      ],
    },
  ];
  return (
    <div className="space-y-4">
      <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 flex items-center gap-3">
        <ClipboardCheck className="h-5 w-5 text-primary flex-shrink-0" />
        <div>
          <div className="font-mono text-sm font-bold text-foreground">Review before creating record</div>
          <div className="text-xs font-mono text-muted-foreground">Confirm all details are correct — this will register the member and lock the payment</div>
        </div>
      </div>
      {sections.map((section) => (
        <div key={section.title} className="border border-border rounded-sm overflow-hidden">
          <div className="px-4 py-2 bg-card/50 border-b border-border">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">{section.title}</span>
          </div>
          {section.rows.map((r, i) => (
            <div key={r.label} className={`flex items-center gap-3 px-4 py-3 ${i % 2 === 0 ? "bg-card" : "bg-background/30"} ${i < section.rows.length - 1 ? "border-b border-border/50" : ""}`}>
              <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider w-28 flex-shrink-0">{r.label}</span>
              <span className="text-sm font-mono text-foreground font-medium">{r.value}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ── Step 6 — Pass & Receipt ── */
function Step6({ f, receiptNumber, onReset, onEnrollCredentials }: {
  f: FormData; receiptNumber: string; onReset: () => void; onEnrollCredentials?: () => void;
}) {
  const payload = qrPayload(f);
  return (
    <div className="space-y-6">
      <div className="border border-primary/40 bg-primary/5 rounded-sm p-5 flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
          <CheckCircle className="h-6 w-6 text-primary" />
        </div>
        <div>
          <div className="font-display font-bold text-lg text-foreground">{f.name} — Enrolled Successfully</div>
          <div className="text-xs font-mono text-muted-foreground mt-0.5">
            {f.employeeNo} · {f.packageName} · expires {f.endDate ? new Date(f.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" }) : "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* QR Pass */}
        <div className="border border-border rounded-sm p-5 space-y-4">
          <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-primary" /> Access QR Pass
          </div>
          <div className="flex flex-col items-center gap-3 p-4 bg-[#0A0A0F] rounded-sm border border-primary/10">
            <QRCodeSVG value={payload} size={160} level="M" fgColor="#00FFFF" bgColor="#0A0A0F" />
            <QRCodeCanvas id="onboard-qr-canvas" value={payload} size={512} level="M" fgColor="#00FFFF" bgColor="#0A0A0F" style={{ display: "none" }} />
            <div className="text-center">
              <div className="font-display font-bold text-sm text-white">{f.name}</div>
              <div className="text-[10px] font-mono text-primary/60 mt-0.5">{f.employeeNo}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => downloadQrPng(f.employeeNo)} className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
              <Download className="h-3.5 w-3.5 mr-1.5" /> Save PNG
            </Button>
            <Button onClick={() => printQrCard(f)} variant="outline" className="flex-1 rounded-none font-mono text-xs">
              <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Pass
            </Button>
          </div>
        </div>

        {/* Receipt */}
        <div className="border border-border rounded-sm p-5 space-y-4">
          <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Receipt className="h-3.5 w-3.5 text-primary" /> Payment Receipt
          </div>
          <div className="space-y-2 font-mono text-xs border border-border/50 rounded-sm bg-card/30 p-4">
            <div className="text-center font-bold text-sm mb-3">DEFFIZZY GYM</div>
            <div className="flex justify-between"><span className="text-muted-foreground">Receipt No</span><span className="font-bold">{receiptNumber}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span>{new Date().toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}</span></div>
            <div className="border-t border-dashed border-border/60 my-2" />
            <div className="flex justify-between"><span className="text-muted-foreground">Member</span><span>{f.name}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Package</span><span>{f.packageName}</span></div>
            {Number(f.registrationFee) > 0 && (
              <div className="flex justify-between"><span className="text-muted-foreground">Registration Fee</span><span>GH₵{Number(f.registrationFee).toLocaleString()} (one-time)</span></div>
            )}
            <div className="border-t border-dashed border-border/60 my-2" />
            <div className="flex justify-between"><span className="text-muted-foreground">Method</span><span>{PAYMENT_METHODS.find((p) => p.key === f.paymentMethod)?.label}</span></div>
            {f.paymentRef && <div className="flex justify-between"><span className="text-muted-foreground">Ref</span><span>{f.paymentRef}</span></div>}
            <div className="border-t border-border/60 my-2" />
            <div className="flex justify-between text-primary font-bold text-sm">
              <span>PAID</span>
              <span>GH₵{Number(f.paymentAmount || (PACKAGES.find((p) => p.name === f.packageName)?.price ?? 0) + (Number(f.registrationFee) || 0)).toLocaleString()}</span>
            </div>
          </div>
          <Button onClick={() => printReceipt(f, receiptNumber)} className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Receipt
          </Button>
        </div>
      </div>

      {/* Next steps */}
      <div className="border border-border rounded-sm p-4 space-y-2">
        <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-3">Next Steps</div>
        {[
          { done: true,  label: "Member record created",     sub: "Saved to member roster with emergency contact & payment details" },
          { done: true,  label: "QR pass generated",         sub: "Ready to print or download" },
          { done: true,  label: "Payment recorded",          sub: `GH₵${Number(f.paymentAmount || (PACKAGES.find((p) => p.name === f.packageName)?.price ?? 0) + (Number(f.registrationFee) || 0)).toLocaleString()} via ${PAYMENT_METHODS.find((p) => p.key === f.paymentMethod)?.label}` },
          { done: f.credentialType === "qr", label: "Credential provisioned",   sub: f.credentialType === "qr" ? "QR pass issued above" : `${f.credentialType.toUpperCase()} — capture below, then sync to devices` },
          { done: f.credentialType !== "qr", label: "Sync to access hardware", sub: f.credentialType !== "qr" ? "Capture photo/fingerprint below — it pushes to devices automatically" : "Push to Hikvision devices via Access Control tab" },
        ].map((step, i) => (
          <div key={i} className={`flex items-start gap-3 p-3 rounded-sm border ${step.done ? "border-primary/20 bg-primary/5" : "border-border bg-card/50"}`}>
            <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${step.done ? "bg-primary/20 border border-primary/40" : "border border-border"}`}>
              {step.done ? <CheckCircle className="h-3 w-3 text-primary" /> : <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />}
            </div>
            <div>
              <div className={`text-xs font-mono font-bold ${step.done ? "text-foreground" : "text-muted-foreground"}`}>{step.label}</div>
              <div className="text-[10px] font-mono text-muted-foreground/60">{step.sub}</div>
            </div>
          </div>
        ))}
      </div>

      {f.credentialType !== "qr" && onEnrollCredentials && (
        <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-mono text-xs font-bold text-amber-400 flex items-center gap-1.5">
              <Key className="h-3.5 w-3.5" /> {f.credentialType.toUpperCase()} Credential Pending
            </div>
            <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
              Enroll RFID card or capture face photo and push to Hikvision terminals now.
            </div>
          </div>
          <Button onClick={onEnrollCredentials} className="rounded-none bg-amber-400 text-black hover:bg-amber-400/90 font-mono text-xs whitespace-nowrap flex-shrink-0">
            <Key className="h-3.5 w-3.5 mr-1.5" /> Enroll Now
          </Button>
        </div>
      )}

      <Button onClick={onReset} variant="outline" className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
        <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Onboard Another Member
      </Button>
    </div>
  );
}

/* ── Renewal Print ── */
function printRenewalReceipt(
  member: { name: string; employeeNo: string; phone?: string },
  renewal: { packageName: string; startDate: string; endDate: string; paymentMethod: string; paymentAmount: number; paymentRef: string },
  rno: string,
) {
  const pkg = PACKAGES.find((p) => p.name === renewal.packageName);
  const pmLabel = PAYMENT_METHODS.find((p) => p.key === renewal.paymentMethod)?.label ?? renewal.paymentMethod;
  const paid = renewal.paymentAmount;
  const balance = paid - (pkg?.price ?? 0);
  const now = new Date();
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><title>Renewal ${rno}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:monospace;font-size:12px;width:300px;margin:0 auto;padding:10px;background:#fff;color:#000}
  .center{text-align:center}
  .logo{font-size:18px;font-weight:900;letter-spacing:.3em;margin-bottom:2px}
  .tagline{font-size:9px;letter-spacing:.1em;color:#555}
  hr{border:none;border-top:1px dashed #999;margin:8px 0}
  .row{display:flex;justify-content:space-between;margin:3px 0}
  .label{color:#555}
  .bold{font-weight:bold}
  .total-box{border:1px solid #000;padding:6px;margin:8px 0;text-align:center}
  .total-label{font-size:10px;letter-spacing:.1em}
  .total-value{font-size:22px;font-weight:900;letter-spacing:.05em}
  .footer{font-size:9px;text-align:center;color:#777;margin-top:8px}
  .status{background:#000;color:#fff;text-align:center;padding:4px;font-weight:bold;letter-spacing:.1em;margin:6px 0}
  @media print{
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    body{width:100%;color:#000000 !important;font-weight:600 !important;text-shadow:none !important}
    *,body,p,span,div,td,th,table{color:#000000 !important;text-shadow:none !important;font-weight:600 !important}
    .label,.tagline,.footer{color:#000000 !important;font-weight:600 !important}
    .bold,.logo{font-weight:900 !important}
  }
</style></head><body>
<div class="center">
  <div class="logo">DEFFIZZY</div>
  <div class="tagline">GYM AND FITNESS CENTER</div>
  <div style="font-size:9px;margin-top:2px;color:#777">MEMBERSHIP RENEWAL RECEIPT</div>
</div>
<hr>
<div class="row"><span class="label">Receipt No</span><span class="bold">${rno}</span></div>
<div class="row"><span class="label">Date</span><span>${now.toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"})}</span></div>
<div class="row"><span class="label">Time</span><span>${now.toLocaleTimeString("en-GH",{hour:"2-digit",minute:"2-digit"})}</span></div>
<hr>
<div class="row"><span class="label">Member</span><span class="bold">${member.name}</span></div>
<div class="row"><span class="label">Member No.</span><span>${member.employeeNo}</span></div>
${member.phone ? `<div class="row"><span class="label">Phone</span><span>${member.phone}</span></div>` : ""}
<hr>
<div class="row"><span class="label">Package</span><span class="bold">${renewal.packageName}</span></div>
<div class="row"><span class="label">Valid From</span><span>${renewal.startDate ? new Date(renewal.startDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">New Expiry</span><span>${renewal.endDate ? new Date(renewal.endDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">Package Price</span><span>GH₵${(pkg?.price ?? 0).toLocaleString()}</span></div>
<hr>
<div class="row"><span class="label">Payment Method</span><span class="bold">${pmLabel}</span></div>
${renewal.paymentRef ? `<div class="row"><span class="label">Reference</span><span>${renewal.paymentRef}</span></div>` : ""}
<div class="total-box">
  <div class="total-label">AMOUNT PAID</div>
  <div class="total-value">GH₵${paid.toLocaleString()}</div>
</div>
${balance > 0 ? `<div class="row"><span class="label">Change</span><span class="bold">GH₵${balance.toLocaleString()}</span></div>` : ""}
${balance < 0 ? `<div class="row"><span class="label" style="color:red">Balance Due</span><span class="bold" style="color:red">GH₵${Math.abs(balance).toLocaleString()}</span></div>` : ""}
<div class="status">RENEWAL CONFIRMED</div>
<div class="footer">
  Thank you for renewing with Deffizzy Gym &amp; Fitness Center!<br>
  Keep this receipt as proof of payment.<br>
  ─────────────────────<br>
  Authorised Signature: _________________
</div>
<script>setTimeout(function(){window.print()},400);<\/script>
</body></html>`);
  win.document.close();
}

/* ── Renewal Flow ── */
interface RenewForm {
  packageName: string;
  startDate: string;
  endDate: string;
  paymentMethod: "cash" | "momo" | "card" | "bank";
  paymentAmount: string;
  paymentRef: string;
}

const RENEW_EMPTY: RenewForm = {
  packageName: "", startDate: "", endDate: "",
  paymentMethod: "cash", paymentAmount: "", paymentRef: "",
};

const RENEW_STEPS = [
  { num: 1, label: "Find Member", icon: User },
  { num: 2, label: "Package",     icon: Package },
  { num: 3, label: "Payment",     icon: Wallet },
  { num: 4, label: "Done",        icon: CheckCircle },
];

function RenewalFlow() {
  const [renewStep, setRenewStep] = useState(1);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<{
    id: string; employeeNo: string; name: string; phone?: string;
    packageName?: string; endDate?: string; computedStatus?: string;
  } | null>(null);
  const [renewForm, setRenewForm] = useState<RenewForm>(RENEW_EMPTY);
  const [cashReceived, setCashReceived] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);
  const [renewReceiptNo, setRenewReceiptNo] = useState("");

  const { data } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const allMembers = (data as { members?: Array<{ id: string; employeeNo: string; name: string; phone?: string; packageName?: string; endDate?: string; computedStatus?: string }> } | undefined)?.members ?? [];

  const filtered = memberSearch.trim()
    ? allMembers.filter((m) =>
        m.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
        m.employeeNo.toLowerCase().includes(memberSearch.toLowerCase()) ||
        (m.phone || "").includes(memberSearch),
      )
    : allMembers;

  const today = new Date().toISOString().slice(0, 10);
  const setField = (k: keyof RenewForm, v: string) => setRenewForm((f) => ({ ...f, [k]: v }));
  const pkg = PACKAGES.find((p) => p.name === renewForm.packageName);
  const pkgPrice = pkg?.price ?? 0;
  const feeCharged = Number(renewForm.paymentAmount) || 0;
  const cashIn = Number(cashReceived) || 0;
  const change = cashIn - feeCharged;

  const handlePackage = (p: typeof PACKAGES[number]) => {
    setField("packageName", p.name);
    setField("startDate", today);
    setField("endDate", addDuration(today, p));
    setField("paymentAmount", String(p.price));
  };

  const canProceed = () => {
    if (renewStep === 1) return !!selectedMember;
    if (renewStep === 2) return !!(renewForm.packageName && renewForm.startDate && renewForm.endDate);
    if (renewStep === 3) return !!(renewForm.paymentMethod && feeCharged > 0);
    return true;
  };

  const handleNext = async () => {
    if (renewStep < 3) { setRenewStep((s) => s + 1); return; }
    setSubmitting(true);
    setRenewError(null);
    const rno = receiptNo();
    setRenewReceiptNo(rno);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(`/api/members/${selectedMember!.id}/renew`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          packageName: renewForm.packageName,
          startDate: renewForm.startDate,
          endDate: renewForm.endDate,
          paymentAmount: feeCharged,
          paymentMethod: renewForm.paymentMethod,
          paymentRef: renewForm.paymentRef,
        }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Renewal failed"); }
      setRenewStep(4);
    } catch (e) {
      setRenewError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setRenewStep(1); setSelectedMember(null); setMemberSearch("");
    setRenewForm(RENEW_EMPTY); setCashReceived(""); setRenewError(null); setRenewReceiptNo("");
  };

  return (
    <div className="border border-border bg-card rounded-sm overflow-hidden">
      {/* Step indicator */}
      <div className="border-b border-border px-6 py-4 bg-background/30">
        <div className="flex items-center gap-0">
          {RENEW_STEPS.map((s, i) => {
            const isActive = s.num === renewStep;
            const isPast = s.num < renewStep;
            const Icon = s.icon;
            return (
              <div key={s.num} className="flex items-center flex-1 last:flex-none">
                <div className={`flex items-center gap-2 transition-all ${isActive ? "opacity-100" : isPast ? "opacity-70" : "opacity-30"}`}>
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 border transition-all ${isActive ? "bg-primary border-primary text-black" : isPast ? "bg-primary/20 border-primary/40 text-primary" : "border-border text-muted-foreground"}`}>
                    {isPast ? <CheckCircle className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                  </div>
                  <span className={`text-[10px] font-mono tracking-wider hidden lg:block ${isActive ? "text-primary font-bold" : "text-muted-foreground"}`}>{s.label}</span>
                </div>
                {i < RENEW_STEPS.length - 1 && <div className={`flex-1 h-px mx-2 transition-all ${isPast ? "bg-primary/40" : "bg-border"}`} />}
              </div>
            );
          })}
        </div>
      </div>

      <div className="p-6 md:p-8">
        {/* Step 1: Find Member */}
        {renewStep === 1 && (
          <div className="space-y-4">
            <div className="relative">
              <User className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground/40 pointer-events-none" />
              <input
                value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search by name, member no, or phone…"
                className="w-full pl-9 pr-3 py-2 rounded-sm border border-border bg-background font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-32 gap-3 border border-dashed border-border rounded-sm bg-background/30">
                  <Users className="h-8 w-8 text-muted-foreground/20" />
                  <div className="text-xs font-mono text-muted-foreground">{memberSearch ? "No members found" : "Loading members…"}</div>
                </div>
              ) : (
                filtered.map((m) => {
                  const isSelected = selectedMember?.id === m.id;
                  return (
                    <button key={m.id} onClick={() => setSelectedMember(m)}
                      className={`w-full text-left border rounded-sm p-3 flex items-center gap-3 transition-all ${isSelected ? "border-primary/50 bg-primary/5" : "border-border bg-card/50 hover:border-border/80"}`}>
                      <div className="w-9 h-9 rounded-sm bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary text-sm">
                        {m.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-display font-bold text-foreground text-sm truncate">{m.name}</div>
                        <div className="text-[10px] font-mono text-muted-foreground">
                          {m.employeeNo} · expires {m.endDate ? new Date(m.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                        </div>
                      </div>
                      <div className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm border flex-shrink-0 ${m.computedStatus === "active" ? "border-primary/30 text-primary bg-primary/5" : "border-destructive/30 text-destructive bg-destructive/5"}`}>
                        {(m.computedStatus ?? "").toUpperCase()}
                      </div>
                      {isSelected && <CheckCircle className="h-4 w-4 text-primary flex-shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Step 2: Package */}
        {renewStep === 2 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PACKAGES.map((p, i) => {
                const selected = renewForm.packageName === p.name;
                return (
                  <button key={p.name} onClick={() => handlePackage(p)}
                    className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-primary/5 border-primary/60" : `${packageColor(i)} bg-card hover:bg-primary/3`}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className={`font-display font-bold text-sm ${selected ? "text-primary" : "text-foreground"}`}>{p.name}</div>
                        <div className="text-xs font-mono text-muted-foreground mt-0.5">{packageDesc(p)}</div>
                      </div>
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${selected ? "border-primary bg-primary/20" : "border-border"}`}>
                        {selected && <div className="w-2 h-2 rounded-full bg-primary" />}
                      </div>
                    </div>
                    <div className={`mt-3 text-2xl font-display font-bold ${selected ? "text-primary" : "text-foreground"}`}>
                      GH₵{p.price.toLocaleString()}
                      <span className="text-xs font-mono font-normal text-muted-foreground ml-1">/ {p.months === 1 ? "month" : `${p.months} months`}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Start Date *</label>
                <input type="date" value={renewForm.startDate} min={today}
                  onChange={(e) => { setField("startDate", e.target.value); if (pkg) setField("endDate", addDuration(e.target.value, pkg)); }}
                  className="w-full px-3 py-2 rounded-sm border border-border bg-background font-mono text-sm [color-scheme:dark] focus:outline-none focus:border-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Expiry Date *</label>
                <input type="date" value={renewForm.endDate} min={renewForm.startDate || today}
                  onChange={(e) => setField("endDate", e.target.value)}
                  className="w-full px-3 py-2 rounded-sm border border-border bg-background font-mono text-sm [color-scheme:dark] focus:outline-none focus:border-primary" />
              </div>
            </div>
            {renewForm.packageName && renewForm.startDate && renewForm.endDate && (
              <div className="p-3 border border-primary/20 bg-primary/5 rounded-sm flex items-center gap-3">
                <CheckCircle className="h-4 w-4 text-primary flex-shrink-0" />
                <span className="text-xs font-mono text-muted-foreground">
                  <span className="text-primary font-bold">{renewForm.packageName}</span> — active from{" "}
                  {new Date(renewForm.startDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })} to{" "}
                  {new Date(renewForm.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Step 3: Payment */}
        {renewStep === 3 && (
          <div className="space-y-5">
            <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 flex items-center justify-between">
              <div>
                <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Amount Due</div>
                <div className="font-display font-bold text-2xl text-primary">GH₵{pkgPrice.toLocaleString()}</div>
                <div className="font-mono text-xs text-muted-foreground mt-0.5">{renewForm.packageName || "No package selected"}</div>
              </div>
              <Receipt className="h-8 w-8 text-primary/30" />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Payment Method *</label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {PAYMENT_METHODS.map(({ key, label, icon: Icon, sub }) => (
                  <button key={key} onClick={() => setField("paymentMethod", key)}
                    className={`p-3 rounded-sm border text-center transition-all ${renewForm.paymentMethod === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
                    <Icon className={`h-4 w-4 mx-auto mb-1.5 ${renewForm.paymentMethod === key ? "text-primary" : "text-muted-foreground"}`} />
                    <div className="font-mono text-xs font-bold">{label}</div>
                    <div className="text-[9px] font-mono text-muted-foreground/60 mt-0.5">{sub}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <Banknote className="h-3 w-3" /> Amount Charged (GH₵) *
                </label>
                <input type="number" value={renewForm.paymentAmount} onChange={(e) => setField("paymentAmount", e.target.value)}
                  placeholder={String(pkgPrice)}
                  className="w-full px-3 py-2 rounded-sm border border-border bg-background font-mono text-sm focus:outline-none focus:border-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <Hash className="h-3 w-3" /> Reference
                </label>
                <input value={renewForm.paymentRef} onChange={(e) => setField("paymentRef", e.target.value)}
                  placeholder={renewForm.paymentMethod === "cash" ? "Optional" : "e.g. MoMo ref"}
                  className="w-full px-3 py-2 rounded-sm border border-border bg-background font-mono text-sm focus:outline-none focus:border-primary" />
              </div>
            </div>
            {renewForm.paymentMethod === "cash" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                    <Banknote className="h-3 w-3" /> Cash Received from Client (GH₵)
                  </label>
                  <input type="number" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)}
                    placeholder="Enter amount handed by client"
                    className="w-full px-3 py-2 rounded-sm border border-border bg-background font-mono text-sm focus:outline-none focus:border-primary" />
                </div>
                {cashReceived !== "" && (
                  <div className={`rounded-sm border p-3 flex items-center justify-between ${change >= 0 ? "border-primary/20 bg-primary/5" : "border-destructive/20 bg-destructive/5"}`}>
                    <span className="font-mono text-xs text-muted-foreground">{change >= 0 ? "Change to give back:" : "Balance still owed:"}</span>
                    <span className={`font-display font-bold text-lg ${change >= 0 ? "text-primary" : "text-destructive"}`}>GH₵{Math.abs(change).toLocaleString("en-GH")}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Step 4: Done */}
        {renewStep === 4 && selectedMember && (
          <div className="space-y-6">
            <div className="border border-primary/40 bg-primary/5 rounded-sm p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
                <CheckCircle className="h-6 w-6 text-primary" />
              </div>
              <div>
                <div className="font-display font-bold text-lg text-foreground">{selectedMember.name} — Membership Renewed</div>
                <div className="text-xs font-mono text-muted-foreground mt-0.5">
                  {selectedMember.employeeNo} · {renewForm.packageName} · expires {renewForm.endDate ? new Date(renewForm.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                </div>
              </div>
            </div>
            <div className="border border-border rounded-sm bg-card/30 p-4 space-y-2 font-mono text-xs">
              <div className="text-center font-bold text-sm mb-3">RENEWAL RECEIPT</div>
              <div className="flex justify-between"><span className="text-muted-foreground">Receipt No</span><span className="font-bold">{renewReceiptNo}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span>{new Date().toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}</span></div>
              <div className="border-t border-dashed border-border/60 my-2" />
              <div className="flex justify-between"><span className="text-muted-foreground">Member</span><span>{selectedMember.name}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Member No.</span><span>{selectedMember.employeeNo}</span></div>
              <div className="border-t border-dashed border-border/60 my-2" />
              <div className="flex justify-between"><span className="text-muted-foreground">Package</span><span>{renewForm.packageName}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">New Expiry</span><span>{renewForm.endDate ? new Date(renewForm.endDate).toLocaleDateString("en-GH") : "—"}</span></div>
              <div className="border-t border-border/60 my-2" />
              <div className="flex justify-between text-primary font-bold text-sm">
                <span>PAID</span><span>GH₵{feeCharged.toLocaleString()}</span>
              </div>
            </div>
            <div className="flex gap-3">
              <Button onClick={() => printRenewalReceipt(
                { name: selectedMember.name, employeeNo: selectedMember.employeeNo, phone: selectedMember.phone },
                { packageName: renewForm.packageName, startDate: renewForm.startDate, endDate: renewForm.endDate, paymentMethod: renewForm.paymentMethod, paymentAmount: feeCharged, paymentRef: renewForm.paymentRef },
                renewReceiptNo,
              )} variant="outline" className="rounded-none border-border font-mono text-xs">
                <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Receipt
              </Button>
              <Button onClick={handleReset} variant="outline" className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Renew Another
              </Button>
            </div>
          </div>
        )}
      </div>

      {renewStep < 4 && (
        <div className="border-t border-border px-6 py-4 flex items-center justify-between bg-background/20">
          <Button variant="outline" onClick={() => renewStep > 1 ? setRenewStep((s) => s - 1) : undefined} disabled={renewStep === 1}
            className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">
            <ChevronLeft className="h-3.5 w-3.5 mr-1.5" /> Back
          </Button>
          <div className="flex items-center gap-2">
            {renewError && <span className="text-xs font-mono text-destructive flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> {renewError}</span>}
            <div className="text-[10px] font-mono text-muted-foreground">Step {renewStep} of 3</div>
            <Button onClick={handleNext} disabled={!canProceed() || submitting}
              className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
              {renewStep === 3 ? (submitting ? "Processing…" : "Confirm & Renew") : "Continue"}
              {renewStep < 3 && <ChevronRight className="h-3.5 w-3.5 ml-1.5" />}
              {renewStep === 3 && !submitting && <CheckCircle className="h-3.5 w-3.5 ml-1.5" />}
              {submitting && <RefreshCw className="h-3.5 w-3.5 ml-1.5 animate-spin" />}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Main ── */
export default function OnboardingTab() {
  usePackages();
  const [mode, setMode] = useState<"new" | "renew">("new");
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptNumber, setReceiptNumber] = useState("");
  const [newMember, setNewMember] = useState<{ id: string; employeeNo: string; name: string; credentialType?: string; startDate?: string; endDate?: string } | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);

  const queryClient = useQueryClient();
  const { data } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const upsert = useUpsertMember();
  const { data: settings } = useGetSettings();

  const members = (data as { members?: { id: string; employeeNo: string; startDate?: string }[] } | undefined)?.members ?? [];
  const existingNos = useMemo(() => members.map((m) => m.employeeNo), [members]);
  const today = new Date().toISOString().slice(0, 10);
  const completedToday = members.filter((m) => m.startDate?.startsWith(today)).length;

  const set = (k: keyof FormData, v: string) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    const fee = (settings as { registrationFee?: number } | undefined)?.registrationFee;
    if (fee === undefined) return;
    setForm((f) => {
      if (f.registrationFee !== "") return f;
      const pkg = PACKAGES.find((p) => p.name === f.packageName);
      const nextPaymentAmount = f.paymentAmount === "" && pkg ? String(pkg.price + fee) : f.paymentAmount;
      return { ...f, registrationFee: String(fee), paymentAmount: nextPaymentAmount };
    });
  }, [settings]);

  const canNext = useMemo(() => {
    if (step === 1) return !!(form.name.trim() && form.phone.trim());
    if (step === 2) return !!(form.employeeNo.trim() && !existingNos.includes(form.employeeNo));
    if (step === 3) return !!(form.packageName && form.startDate && form.endDate);
    if (step === 4) return !!(form.paymentMethod && Number(form.paymentAmount) > 0);
    return true;
  }, [step, form, existingNos]);

  const handleNext = () => {
    if (step < 5) { setStep((s) => s + 1); return; }
    // Step 5 → submit
    setSubmitting(true);
    setError(null);
    const rno = receiptNo();
    setReceiptNumber(rno);
    upsert.mutate(
      {
        data: {
          employeeNo: form.employeeNo,
          name: form.name,
          phone: form.phone,
          email: form.email,
          emergencyName: form.emergencyName,
          emergencyPhone: form.emergencyPhone,
          packageName: form.packageName,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          credentialType: form.credentialType,
          paymentMethod: form.paymentMethod,
          paymentAmount: Number(form.paymentAmount) || undefined,
          registrationFeeCharged: Number(form.registrationFee) || undefined,
          paymentRef: form.paymentRef,
          paymentDate: today,
        },
      },
      {
        onSuccess: (res) => {
          queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });
          const r = res as { member?: { id?: string; employeeNo?: string; name?: string }; id?: string; employeeNo?: string; name?: string };
          const saved = r.member ?? r;
          setNewMember({
            id: saved.id ?? saved.employeeNo ?? form.employeeNo,
            employeeNo: saved.employeeNo ?? form.employeeNo,
            name: saved.name ?? form.name,
            credentialType: form.credentialType,
            startDate: form.startDate,
            endDate: form.endDate,
          });
          setStep(6);
          setSubmitting(false);
        },
        onError: (err) => {
          const detail = err instanceof Error && err.message ? err.message : undefined;
          setError(
            detail
              ? `Failed to create member: ${detail}`
              : "Failed to create member. Please try again.",
          );
          setSubmitting(false);
        },
      },
    );
  };

  const handleReset = () => { setForm(EMPTY); setStep(1); setError(null); setReceiptNumber(""); setNewMember(null); };
  const nextLabel = step === 5 ? (submitting ? "Registering…" : "Confirm & Register") : "Continue";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Member Onboarding</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            {mode === "new" ? "New member intake — guided registration wizard" : "Renew an existing member's subscription"}
          </p>
        </div>
        <div className="flex items-center gap-1 border border-border rounded-sm p-1">
          <button onClick={() => setMode("new")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-mono text-xs font-bold transition-all ${mode === "new" ? "bg-primary text-black" : "text-muted-foreground hover:text-foreground"}`}>
            <UserPlus className="h-3.5 w-3.5" /> New Registration
          </button>
          <button onClick={() => setMode("renew")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-mono text-xs font-bold transition-all ${mode === "renew" ? "bg-primary text-black" : "text-muted-foreground hover:text-foreground"}`}>
            <RefreshCw className="h-3.5 w-3.5" /> Renew Membership
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Total Members",  value: members.length,   color: "text-foreground",  icon: <Users className="h-4 w-4 text-muted-foreground" /> },
          { label: "Enrolled Today", value: completedToday,   color: "text-primary",     icon: <CheckCircle className="h-4 w-4 text-primary" /> },
          { label: "Active Members", value: members.filter((m: unknown) => (m as { computedStatus?: string }).computedStatus === "active").length, color: "text-secondary", icon: <Shield className="h-4 w-4 text-secondary" /> },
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

      {mode === "renew" && <RenewalFlow />}

      <div style={{ display: mode === "new" ? "" : "none" }} className="border border-border bg-card rounded-sm overflow-hidden">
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
                    <span className={`text-[10px] font-mono tracking-wider hidden lg:block ${isActive ? "text-primary font-bold" : "text-muted-foreground"}`}>{s.label}</span>
                  </div>
                  {i < STEPS.length - 1 && <div className={`flex-1 h-px mx-2 transition-all ${isPast ? "bg-primary/40" : "bg-border"}`} />}
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-6 md:p-8">
          {step === 1 && <Step1 f={form} set={set} />}
          {step === 2 && <Step2 f={form} set={set} existingNos={existingNos} />}
          {step === 3 && <Step3 f={form} set={set} />}
          {step === 4 && <Step4 f={form} set={set} />}
          {step === 5 && <Step5 f={form} />}
          {step === 6 && <Step6 f={form} receiptNumber={receiptNumber} onReset={handleReset} onEnrollCredentials={() => setEnrollOpen(true)} />}
        </div>

        {step < 6 && (
          <div className="border-t border-border px-6 py-4 flex items-center justify-between bg-background/20">
            <Button variant="outline" onClick={() => step > 1 ? setStep((s) => s - 1) : undefined} disabled={step === 1}
              className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">
              <ChevronLeft className="h-3.5 w-3.5 mr-1.5" /> Back
            </Button>
            <div className="flex items-center gap-2">
              {error && <span className="text-xs font-mono text-destructive flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> {error}</span>}
              <div className="text-[10px] font-mono text-muted-foreground">Step {step} of {STEPS.length}</div>
              <Button onClick={handleNext} disabled={!canNext || submitting}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
                {nextLabel}
                {step < 5 && <ChevronRight className="h-3.5 w-3.5 ml-1.5" />}
                {step === 5 && !submitting && <CheckCircle className="h-3.5 w-3.5 ml-1.5" />}
                {submitting && <RefreshCw className="h-3.5 w-3.5 ml-1.5 animate-spin" />}
              </Button>
            </div>
          </div>
        )}
      </div>

      <CredentialEnrollmentDialog
        member={newMember}
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
      />
    </div>
  );
}
