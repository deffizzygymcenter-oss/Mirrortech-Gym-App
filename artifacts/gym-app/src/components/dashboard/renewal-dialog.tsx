import { useState, useRef, useEffect } from "react";
import {
  Banknote, Smartphone, CreditCard, Wallet, Hash,
  AlertTriangle, Printer, Package, CheckCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { PACKAGES, usePackages, addDuration, isWalkIn, renewalPrice as getRenewalPrice } from "@/lib/packages-store";

interface DiscountDef {
  id: string; name: string; type: "percent" | "fixed"; value: number; active: boolean;
  startDate?: string | null; endDate?: string | null; appliesTo?: string[];
}

export { PACKAGES };

// ─── Shared constants ─────────────────────────────────────────────────────────

export const PAYMENT_METHODS = [
  { key: "cash",  label: "Cash",          Icon: Banknote   },
  { key: "momo",  label: "Mobile Money",  Icon: Smartphone },
  { key: "card",  label: "Card",          Icon: CreditCard },
  { key: "bank",  label: "Bank Transfer", Icon: Wallet     },
] as const;


export function receiptNo(): string {
  return `RCP-${Date.now().toString(36).toUpperCase()}`;
}

// ─── Print receipt ────────────────────────────────────────────────────────────

export function printRenewalReceipt(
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

// ─── RenewDialog (returns DialogContent — wrap in Dialog in the parent) ───────

export interface RenewMember {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  endDate?: string;
  groupId?: string | null;
  computedStatus?: string;
}

interface RenewDialogProps {
  member: RenewMember;
  onClose: () => void;
  onRenewed: () => void;
}

export function RenewDialog({ member, onClose, onRenewed }: RenewDialogProps) {
  usePackages();
  const today = new Date().toISOString().slice(0, 10);
  const [packageName, setPackageName] = useState(member.packageName || "");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  const [renewing, setRenewing] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rnoRef = useRef(receiptNo());

  const pkg = PACKAGES.find((p) => p.name === packageName);
  const isGroupedMember = Boolean(member.groupId);
  const willLeaveGroup = Boolean(isGroupedMember && pkg && pkg.packageType !== "group");

  const [discounts, setDiscounts] = useState<DiscountDef[]>([]);
  const [selectedDiscountId, setSelectedDiscountId] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("deffizzy_token");
    fetch("/api/settings", { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => r.ok ? r.json() : {})
      .then((d: { discounts?: DiscountDef[] }) => { if (Array.isArray(d.discounts)) setDiscounts(d.discounts); })
      .catch(() => {});
  }, []);

  const handlePackage = (p: (typeof PACKAGES)[number]) => {
    setPackageName(p.name);
    setStartDate(today);
    setEndDate(addDuration(today, p));
    setSelectedDiscountId(null);
    // Walk-in members pay the renewal price if set, otherwise new member price
    setPaymentAmount(String(getRenewalPrice(p)));
  };

  const handleRenew = async () => {
    setRenewing(true);
    setError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(`/api/members/${member.id}/renew`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ packageName, startDate, endDate, paymentAmount: Number(paymentAmount), paymentMethod, paymentRef }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error((d as { error?: string }).error || "Renewal failed"); }
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRenewing(false);
    }
  };

  // Effective renewal price (walk-in members get renewalPrice, not new member price)
  const pkgPrice = pkg ? getRenewalPrice(pkg) : 0;

  // Discount logic — declared before the useEffect that depends on discountAmount
  const isRenewingWalkIn = pkg ? isWalkIn(pkg) : false;
  const availableDiscounts = discounts.filter((d) => {
    if (!d.active || isRenewingWalkIn) return false;
    if (d.startDate && d.startDate > today) return false;
    if (d.endDate && d.endDate < today) return false;
    if (d.appliesTo && d.appliesTo.length > 0 && pkg?.id) return d.appliesTo.includes(pkg.id);
    return true;
  });
  const selectedDiscount = availableDiscounts.find((d) => d.id === selectedDiscountId) ?? null;
  const discountAmount = selectedDiscount
    ? selectedDiscount.type === "percent" ? Math.round(pkgPrice * selectedDiscount.value / 100) : selectedDiscount.value
    : 0;

  // Auto-initialize paymentAmount when package loads, and re-apply whenever package or discount changes
  useEffect(() => {
    if (pkgPrice > 0) {
      setPaymentAmount(String(Math.max(0, pkgPrice - discountAmount)));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkgPrice, discountAmount]);

  const feeCharged = Number(paymentAmount) || 0;
  const cashIn = Number(cashReceived) || 0;
  const change = cashIn - feeCharged;
  const canRenew = !!(packageName && startDate && endDate && paymentMethod && feeCharged > 0);

  if (done) {
    return (
      <DialogContent className="max-w-md bg-card border-primary/20">
        <DialogHeader>
          <DialogTitle className="font-display text-primary tracking-wide">Membership Renewed!</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex flex-col items-center gap-3 text-center py-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/40 flex items-center justify-center">
              <CheckCircle className="h-8 w-8 text-primary" />
            </div>
            <div>
              <div className="font-display font-bold text-foreground text-lg">{member.name}</div>
              <div className="font-mono text-xs text-primary/70">{member.employeeNo}</div>
            </div>
          </div>
          <div className="border border-border rounded-sm divide-y divide-border/50 text-xs font-mono">
            {[
              { label: "Package", value: packageName },
              { label: "Valid From", value: startDate ? new Date(startDate).toLocaleDateString("en-GH") : "—" },
              { label: "New Expiry", value: endDate ? new Date(endDate).toLocaleDateString("en-GH") : "—" },
              { label: "Payment", value: `GH₵${feeCharged.toLocaleString()} · ${PAYMENT_METHODS.find((p) => p.key === paymentMethod)?.label}` },
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between px-3 py-2">
                <span className="text-muted-foreground">{label}</span>
                <span className="text-foreground font-bold">{value}</span>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter className="gap-2 flex-col sm:flex-row">
          <Button variant="outline" className="flex-1 rounded-none border-border font-mono text-xs"
            onClick={() => printRenewalReceipt(member, { packageName, startDate, endDate, paymentMethod, paymentAmount: feeCharged, paymentRef }, rnoRef.current)}>
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Receipt
          </Button>
          <Button className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs" onClick={() => { onRenewed(); onClose(); }}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="max-w-lg bg-card border-border max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="font-display text-primary tracking-wide">Renew Membership</DialogTitle>
      </DialogHeader>
      <div className="space-y-5 py-2">
        <div className="border border-border bg-background/50 rounded-sm p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-sm bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary">
            {member.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-foreground">{member.name}</div>
            <div className="text-xs font-mono text-muted-foreground">{member.employeeNo}{member.phone ? ` · ${member.phone}` : ""}</div>
          </div>
          <div className={`text-[10px] font-mono font-bold px-2 py-1 rounded-sm border flex-shrink-0 ${member.computedStatus === "active" ? "border-primary/30 text-primary bg-primary/5" : "border-destructive/30 text-destructive bg-destructive/5"}`}>
            {(member.computedStatus ?? "").toUpperCase()}
          </div>
        </div>

        {isGroupedMember && (
          <div className="border border-primary/30 bg-primary/5 rounded-sm p-3 text-[11px] font-mono text-muted-foreground leading-relaxed">
            <div className="font-bold text-primary mb-1">Group membership</div>
            {willLeaveGroup
              ? "This individual package will remove the member from the group and renew only this member."
              : "Selecting a group package renews all linked members and records the payment once on the primary payer."}
          </div>
        )}

        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Package className="h-3 w-3" /> Package *
          </label>
          {PACKAGES.filter((p) => p.packageType === "individual").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground/60">Individual</div>
              <div className="grid grid-cols-2 gap-2">
                 {PACKAGES.filter((p) => p.packageType === "individual").map((p) => (
                   <button key={p.name} disabled={p.frozen} onClick={() => handlePackage(p)}
                     className={`p-3 rounded-sm border text-left transition-all ${p.frozen ? "border-amber-400/30 bg-amber-400/5 opacity-75 cursor-not-allowed" : packageName === p.name ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/80"}`}>
                     <div className={`font-mono text-xs font-bold flex items-center gap-2 ${p.frozen ? "text-amber-400" : packageName === p.name ? "text-primary" : "text-foreground"}`}>
                       {p.name}{p.frozen && <span className="text-[9px] border border-amber-400/40 px-1 py-0.5 rounded-sm">PENDING</span>}
                     </div>
                    <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-primary" : "text-foreground"}`}>GH₵{p.price.toLocaleString()}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {PACKAGES.filter((p) => p.packageType === "walkin").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-sky-400/70">Walk-in</div>
              <div className="grid grid-cols-2 gap-2">
                 {PACKAGES.filter((p) => p.packageType === "walkin").map((p) => (
                   <button key={p.name} disabled={p.frozen} onClick={() => handlePackage(p)}
                     className={`p-3 rounded-sm border text-left transition-all ${p.frozen ? "border-amber-400/30 bg-amber-400/5 opacity-75 cursor-not-allowed" : packageName === p.name ? "bg-sky-400/5 border-sky-400/50" : "border-sky-400/20 hover:border-sky-400/40"}`}>
                     <div className={`font-mono text-xs font-bold flex items-center gap-2 ${p.frozen ? "text-amber-400" : packageName === p.name ? "text-sky-400" : "text-foreground"}`}>
                       {p.name}{p.frozen && <span className="text-[9px] border border-amber-400/40 px-1 py-0.5 rounded-sm">PENDING</span>}
                     </div>
                    <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-sky-400" : "text-foreground"}`}>
                      GH₵{getRenewalPrice(p).toLocaleString()}
                      {p.renewalPrice != null && p.renewalPrice !== p.price && (
                        <span className="text-xs font-mono text-muted-foreground line-through ml-2">GH₵{p.price}</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {PACKAGES.filter((p) => p.packageType === "group").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-amber-400/70">Group &amp; Family</div>
              <div className="grid grid-cols-2 gap-2">
                 {PACKAGES.filter((p) => p.packageType === "group").map((p) => (
                   <button key={p.name} disabled={p.frozen} onClick={() => handlePackage(p)}
                     className={`p-3 rounded-sm border text-left transition-all ${p.frozen ? "border-amber-400/40 bg-amber-400/5 opacity-75 cursor-not-allowed" : packageName === p.name ? "bg-amber-400/5 border-amber-400/50" : "border-amber-400/20 hover:border-amber-400/40"}`}>
                     <div className={`font-mono text-xs font-bold flex items-center gap-2 ${p.frozen ? "text-amber-400" : packageName === p.name ? "text-amber-400" : "text-foreground"}`}>
                       {p.name}{p.frozen && <span className="text-[9px] border border-amber-400/40 px-1 py-0.5 rounded-sm">PENDING</span>}
                     </div>
                    <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-amber-400" : "text-foreground"}`}>GH₵{p.price.toLocaleString()}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {willLeaveGroup && (
            <div className="border border-amber-400/40 bg-amber-400/10 rounded-sm p-3 flex items-start gap-2 text-[11px] font-mono text-amber-300 leading-relaxed">
              <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>Confirming this renewal will end this member&apos;s group membership.</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Start Date *</label>
            <Input type="date" value={startDate} min={today}
              onChange={(e) => { setStartDate(e.target.value); if (pkg) setEndDate(addDuration(e.target.value, pkg)); }}
              className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Expiry Date *</label>
            <Input type="date" value={endDate} min={startDate || today} onChange={(e) => setEndDate(e.target.value)}
              className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Payment Method *</label>
          <div className="grid grid-cols-4 gap-2">
            {PAYMENT_METHODS.map(({ key, label, Icon }) => (
              <button key={key} onClick={() => setPaymentMethod(key)}
                className={`p-2.5 rounded-sm border text-center transition-all ${paymentMethod === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
                <Icon className={`h-3.5 w-3.5 mx-auto mb-1 ${paymentMethod === key ? "text-primary" : "text-muted-foreground"}`} />
                <div className="font-mono text-[10px] font-bold">{label}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Discount selector */}
        {!isRenewingWalkIn && availableDiscounts.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Discount (optional)</label>
            <select value={selectedDiscountId ?? ""} onChange={(e) => {
              setSelectedDiscountId(e.target.value || null);
              const d = availableDiscounts.find((x) => x.id === e.target.value) ?? null;
              const disc = d ? (d.type === "percent" ? Math.round(pkgPrice * d.value / 100) : d.value) : 0;
              setPaymentAmount(String(Math.max(0, pkgPrice - disc)));
            }}
              className="w-full h-9 rounded-none border border-border bg-background font-mono text-xs px-2 focus:border-primary focus:outline-none text-foreground">
              <option value="">No discount</option>
              {availableDiscounts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} — {d.type === "percent" ? `${d.value}% off` : `GH₵${d.value} off`}
                </option>
              ))}
            </select>
            {discountAmount > 0 && (
              <p className="text-xs font-mono text-emerald-400">Discount: − GH₵{discountAmount.toLocaleString()} → Suggested GH₵{Math.max(0, pkgPrice - discountAmount).toLocaleString()}</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Banknote className="h-3 w-3" /> Amount Charged (GH₵) *
            </label>
            <Input type="number" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)}
              placeholder={String(Math.max(0, pkgPrice - discountAmount))} className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Hash className="h-3 w-3" /> Reference
            </label>
            <Input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="Optional" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>
        </div>

        {paymentMethod === "cash" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                <Banknote className="h-3 w-3" /> Cash Received from Client (GH₵)
              </label>
              <Input type="number" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)}
                placeholder="Enter amount handed by client" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
            </div>
            {cashReceived !== "" && (
              <div className={`rounded-sm border p-3 flex items-center justify-between ${change >= 0 ? "border-primary/20 bg-primary/5" : "border-destructive/20 bg-destructive/5"}`}>
                <span className="font-mono text-xs text-muted-foreground">{change >= 0 ? "Change to return to client:" : "Balance still owed:"}</span>
                <span className={`font-display font-bold text-lg ${change >= 0 ? "text-primary" : "text-destructive"}`}>GH₵{Math.abs(change).toLocaleString("en-GH")}</span>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
          </div>
        )}
      </div>

      <DialogFooter className="gap-2 flex-col sm:flex-row">
        <Button variant="outline" onClick={onClose} className="flex-1 rounded-none border-border text-muted-foreground font-mono text-xs">
          Cancel
        </Button>
        <Button onClick={handleRenew} disabled={renewing || !canRenew}
          className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
          {renewing ? "Renewing…" : "Confirm Renewal"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
