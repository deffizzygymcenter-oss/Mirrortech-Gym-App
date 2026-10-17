import { useState, useRef, useEffect } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import {
  QrCode, Download, Copy, RefreshCw, Users, CheckCircle, XCircle,
  Clock, Package, Phone, Mail, Heart, ChevronDown, ChevronUp,
  Wand2, Shield, Banknote, Smartphone, CreditCard, Wallet, Hash,
  AlertTriangle, Printer, ExternalLink, SlidersHorizontal, Fingerprint, Search,
  Check, X as XIcon, DoorOpen, Zap, Wifi, WifiOff, ImageOff,
  Link2, UserCheck, Tag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useQuery } from "@tanstack/react-query";
import { useGetSettings } from "@workspace/api-client-react";
import CredentialEnrollmentDialog from "@/components/dashboard/credential-enrollment-dialog";
import { PACKAGES, usePackages, addDuration, isWalkIn, type PackageDef } from "@/lib/packages-store";
import { localSyncAuthHeaders, localSyncUrl } from "@/lib/local-sync-client";

interface DiscountDef {
  id: string; name: string; type: "percent" | "fixed"; value: number; active: boolean;
  startDate?: string | null; endDate?: string | null; appliesTo?: string[];
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface MemberRecord {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  endDate?: string;
  computedStatus?: string;
  groupId?: string | null;
  primaryPayerId?: string | null;
}

interface Application {
  id: string;
  status: "pending" | "approved" | "declined";
  submittedAt: string;
  name: string;
  phone: string;
  email: string;
  packagePreference: string;
  preferredStartDate: string;
  emergencyName: string;
  emergencyPhone: string;
  employeeNo?: string;
  facePhotoUrl?: string;
  primaryPayerRole?: string;   // 'primary' | 'sub-member'
  primaryPayerRef?: string;    // phone or name typed by sub-member
  renewalMemberId?: string;    // set → this is a self-service renewal request
}

const PAYMENT_METHODS = [
  { key: "cash",  label: "Cash",          Icon: Banknote   },
  { key: "momo",  label: "Mobile Money",  Icon: Smartphone },
  { key: "card",  label: "Card",          Icon: CreditCard },
  { key: "bank",  label: "Bank Transfer", Icon: Wallet     },
] as const;

const CREDENTIALS = [
  { key: "qr",          label: "QR Code"     },
  { key: "rfid",        label: "RFID Card"   },
  { key: "face",        label: "Face ID"     },
  { key: "fingerprint", label: "Fingerprint" },
] as const;


async function fetchNextMemberNo(): Promise<string> {
  try {
    const token = localStorage.getItem("deffizzy_token");
    const res = await fetch("/api/applications/next-member-no", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return "MBR0001";
    const data = await res.json();
    return data.employeeNo ?? "MBR0001";
  } catch {
    return "MBR0001";
  }
}

function timeAgo(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function receiptNo(): string {
  return `RCP-${Date.now().toString(36).toUpperCase()}`;
}

// ─── Print helper — uses a hidden iframe so popup blockers can't interfere ────

function printHtml(html: string) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px;top:-9999px;visibility:hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc) { document.body.removeChild(iframe); return; }
  doc.open();
  doc.write(html);
  doc.close();
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try { document.body.removeChild(iframe); } catch { /* already removed */ }
  };
  // Remove iframe only AFTER the print dialog closes, not on a fixed timer
  iframe.contentWindow?.addEventListener("afterprint", cleanup);
  // Safety fallback: remove after 2 minutes if afterprint never fires
  setTimeout(cleanup, 120_000);

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  }, 400);
}

// ─── Print receipt helper (reuses the same style as onboarding) ───────────────

function printApprovalReceipt(app: Application, approval: {
  employeeNo: string; packageName: string; startDate: string; endDate: string;
  paymentMethod: string; paymentAmount: number; paymentRef: string; registrationFeeCharged: number;
}, rno: string) {
  const pkg = PACKAGES.find((p) => p.name === approval.packageName);
  const pmLabel = PAYMENT_METHODS.find((p) => p.key === approval.paymentMethod)?.label ?? approval.paymentMethod;
  const paid = approval.paymentAmount;
  const balance = paid - (pkg?.price ?? 0) - (approval.registrationFeeCharged ?? 0);
  const now = new Date();
  printHtml(`<!DOCTYPE html><html><head><title>Receipt ${rno}</title>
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
  .badge{font-size:9px;background:#f0f0f0;padding:2px 6px;border-radius:3px}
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
<div class="row"><span class="label">Via</span><span class="badge">QR WALK-IN</span></div>
<hr>
<div class="row"><span class="label">Member</span><span class="bold">${app.name}</span></div>
<div class="row"><span class="label">Member No.</span><span>${approval.employeeNo}</span></div>
<div class="row"><span class="label">Phone</span><span>${app.phone}</span></div>
<hr>
<div class="row"><span class="label">Package</span><span class="bold">${approval.packageName}</span></div>
<div class="row"><span class="label">Valid From</span><span>${approval.startDate ? new Date(approval.startDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">Expires</span><span>${approval.endDate ? new Date(approval.endDate).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"}) : "—"}</span></div>
<div class="row"><span class="label">Package Price</span><span>GH₵${(pkg?.price ?? 0).toLocaleString()}</span></div>
${approval.registrationFeeCharged > 0 ? `<div class="row"><span class="label">Registration Fee (one-time)</span><span>GH₵${approval.registrationFeeCharged.toLocaleString()}</span></div>` : ""}
<hr>
<div class="row"><span class="label">Payment Method</span><span class="bold">${pmLabel}</span></div>
${approval.paymentRef ? `<div class="row"><span class="label">Reference</span><span>${approval.paymentRef}</span></div>` : ""}
<div class="total-box">
  <div class="total-label">AMOUNT PAID</div>
  <div class="total-value">GH₵${paid.toLocaleString()}</div>
</div>
${balance > 0 ? `<div class="row"><span class="label">Change</span><span class="bold">GH₵${balance.toLocaleString()}</span></div>` : ""}
${balance < 0 ? `<div class="row"><span class="label" style="color:red">Balance Due</span><span class="bold" style="color:red">GH₵${Math.abs(balance).toLocaleString()}</span></div>` : ""}
<div class="status">PAYMENT CONFIRMED</div>
<div class="footer">
  Thank you for joining Deffizzy Gym &amp; Fitness Center!<br>
  Keep this receipt as proof of payment.<br>
  ─────────────────────<br>
  Authorised Signature: _________________
</div>
</body></html>`);
}

// ─── Approve Dialog ───────────────────────────────────────────────────────────

interface ApproveDialogProps {
  app: Application;
  isActive: boolean;
  onClose: () => void;
  onApproved: () => void;
}

function ApproveDialog({ app, isActive, onClose, onApproved }: ApproveDialogProps) {
  const today = new Date().toISOString().slice(0, 10);
  const isRenewal = Boolean(app.renewalMemberId);
  const [selectedPackageName, setSelectedPackageName] = useState(app.packagePreference || "");
  const pkg = PACKAGES.find((p) => p.name === selectedPackageName);
  const pkgPrice = pkg?.price ?? 0;

  const handleSelectPackage = (p: PackageDef) => {
    setSelectedPackageName(p.name);
    setEndDate(addDuration(startDate || today, p));
    setSelectedDiscountId(null);
    amountEditedRef.current = false;
    const regFee = isRenewal || isWalkIn(p) ? 0 : registrationFee;
    setPaymentAmount(String(p.price + regFee));
  };

  const { data: settings } = useGetSettings();
  const registrationFee = settings?.registrationFee ?? 200;
  const isSelectedWalkIn = pkg ? isWalkIn(pkg) : false;
  const effectiveRegFee = isRenewal || isSelectedWalkIn ? 0 : registrationFee;
  const allDiscounts: DiscountDef[] = ((settings as unknown as { discounts?: DiscountDef[] })?.discounts ?? []);

  const [chargedRegFee, setChargedRegFee] = useState(0);

  const [employeeNo, setEmployeeNo] = useState("…");
  const [credentialType, setCredentialType] = useState("qr");

  useEffect(() => {
    fetchNextMemberNo().then(setEmployeeNo);
  }, []);
  const [startDate, setStartDate] = useState(app.preferredStartDate || today);
  const [endDate, setEndDate] = useState(() => {
    const start = app.preferredStartDate || today;
    return pkg ? addDuration(start, pkg) : start;
  });
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const amountEditedRef = useRef(false);

  // Discount — declared before the useEffect that uses discountAmount
  const [selectedDiscountId, setSelectedDiscountId] = useState<string | null>(null);
  const availableDiscounts = allDiscounts.filter((d) => {
    if (!d.active || isSelectedWalkIn) return false;
    if (d.startDate && d.startDate > today) return false;
    if (d.endDate && d.endDate < today) return false;
    if (d.appliesTo && d.appliesTo.length > 0 && pkg?.id) return d.appliesTo.includes(pkg.id);
    return true;
  });
  const selectedDiscount = availableDiscounts.find((d) => d.id === selectedDiscountId) ?? null;
  const discountAmount = selectedDiscount
    ? selectedDiscount.type === "percent" ? Math.round(pkgPrice * selectedDiscount.value / 100) : selectedDiscount.value
    : 0;

  useEffect(() => {
    if (!amountEditedRef.current) {
      setPaymentAmount(String(pkgPrice + effectiveRegFee - discountAmount));
    }
  }, [pkgPrice, effectiveRegFee, discountAmount]);
  const [paymentRef, setPaymentRef] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState(false);
  const [newMember, setNewMember] = useState<{ id: string; employeeNo: string; name: string; credentialType?: string } | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const receiptNoRef = useRef(receiptNo());

  // Group / family linking — used when applicant is a sub-member or primary payer
  const isSubMember = app.primaryPayerRole === "sub" || app.primaryPayerRole === "sub-member";
  const isPrimaryPayer = app.primaryPayerRole === "primary";
  const [primaryMemberId, setPrimaryMemberId] = useState<string | null>(null);
  const [primaryMemberName, setPrimaryMemberName] = useState<string>("");
  const [memberSearchQ, setMemberSearchQ] = useState(app.primaryPayerRef ?? "");
  const [memberResults, setMemberResults] = useState<MemberRecord[]>([]);
  const [memberSearching, setMemberSearching] = useState(false);
  const [showPayerOverride, setShowPayerOverride] = useState(false);
  const [autoLinkedPayer, setAutoLinkedPayer] = useState<string | null>(null);

  const searchForPrimaryPayer = async (q: string) => {
    setMemberSearchQ(q);
    if (q.trim().length < 2) { setMemberResults([]); return; }
    setMemberSearching(true);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(`/api/members?search=${encodeURIComponent(q)}&limit=10`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      setMemberResults(data.members ?? []);
    } finally {
      setMemberSearching(false);
    }
  };

  // Push-to-door state
  type PushResult = { deviceId: string; deviceName: string; userPush: boolean; facePush?: boolean; cardPush?: boolean; error?: string };
  const [pushState, setPushState] = useState<"idle" | "pushing" | "done" | "error">("idle");
  const [pushResults, setPushResults] = useState<PushResult[]>([]);
  const [pushError, setPushError] = useState<string | null>(null);
  const [terminalFaceLoadingId, setTerminalFaceLoadingId] = useState<string | null>(null);
  const [terminalFaceError, setTerminalFaceError] = useState<string | null>(null);
  const [terminalFacePreview, setTerminalFacePreview] = useState<{
    deviceId: string;
    deviceName: string;
    url: string;
  } | null>(null);
  const [localPushAvailability, setLocalPushAvailability] = useState<"checking" | "available" | "unavailable">("checking");
  const [localPushAvailabilityError, setLocalPushAvailabilityError] = useState<string | null>(null);
  const [localPushCheckAttempt, setLocalPushCheckAttempt] = useState(0);

  useEffect(() => {
    const previewUrl = terminalFacePreview?.url;
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [terminalFacePreview?.url]);

  useEffect(() => {
    const memberId = newMember?.id;
    if (!memberId) return;

    let cancelled = false;
    const checkLocalPushAvailability = async () => {
      setLocalPushAvailability("checking");
      setLocalPushAvailabilityError(null);

      try {
        const token = localStorage.getItem("deffizzy_token");
        const response = await fetch(localSyncUrl("/local-sync/devices"), {
          headers: localSyncAuthHeaders(token),
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          devices?: Array<{ ready?: boolean }>;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error || "Could not check the staff-PC sync service.");
        }
        if (!Array.isArray(data.devices) || !data.devices.some((device) => device.ready)) {
          throw new Error("No local Hikvision terminal is configured on this staff PC.");
        }

        if (!cancelled) setLocalPushAvailability("available");
      } catch (err) {
        if (cancelled) return;
        const message = (err as Error).message;
        setLocalPushAvailability("unavailable");
        setLocalPushAvailabilityError(
          message === "Failed to fetch"
            ? "Local push is available only on the gym staff PC while its local sync service is running."
            : message,
        );
      }
    };

    void checkLocalPushAvailability();
    return () => {
      cancelled = true;
    };
  }, [newMember?.id, localPushCheckAttempt]);

  const handlePushToDoor = async () => {
    if (!newMember || localPushAvailability !== "available") return;
    setPushState("pushing");
    setPushError(null);
    setTerminalFacePreview(null);
    setTerminalFaceError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(localSyncUrl(`/hik/members/${encodeURIComponent(newMember.id)}/sync-to-devices`), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...localSyncAuthHeaders(token) },
        body: JSON.stringify({ facePhotoSource: "member-profile" }),
      });
      const data = await res.json();
      setPushResults(data.results ?? []);
      if (data.success) {
        setPushState("done");
      } else {
        setPushState("error");
        setPushError(data.error ?? "Push failed — check device connection");
      }
    } catch (e) {
      setPushState("error");
      setPushError((e as Error).message);
    }
  };

  const handlePreviewTerminalFace = async (result: PushResult) => {
    if (!newMember) return;
    setTerminalFaceLoadingId(result.deviceId);
    setTerminalFaceError(null);
    setTerminalFacePreview(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const response = await fetch(
        localSyncUrl(
          `/hik/members/${encodeURIComponent(newMember.id)}/devices/${encodeURIComponent(result.deviceId)}/face-photo`,
        ),
        {
          headers: localSyncAuthHeaders(token),
          cache: "no-store",
        },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Terminal photo readback failed (${response.status}).`);
      }
      if (!(response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) {
        throw new Error("The terminal returned an unexpected response instead of a face image.");
      }

      const url = URL.createObjectURL(await response.blob());
      setTerminalFacePreview({
        deviceId: result.deviceId,
        deviceName: result.deviceName,
        url,
      });
    } catch (err) {
      setTerminalFaceError((err as Error).message);
    } finally {
      setTerminalFaceLoadingId(null);
    }
  };

  const handleApprove = async () => {
    setApproving(true);
    setError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(`/api/applications/${app.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          employeeNo,
          credentialType,
          startDate,
          endDate,
          paymentMethod,
          paymentAmount: Number(paymentAmount),
          paymentRef,
          packageName: selectedPackageName,
          ...(primaryMemberId ? { primaryMemberId } : {}),
        }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Approval failed"); }
      const result = await res.json();
      setNewMember(result.member ?? null);
      setAutoLinkedPayer(result.autoLinkedPayerName ?? null);
      const serverRegFee = Number(result.member?.registrationFeeCharged);
      setChargedRegFee(isRenewal ? 0 : Number.isFinite(serverRegFee) ? serverRegFee : effectiveRegFee);
      setApproved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setApproving(false);
    }
  };

  const feeCharged = Number(paymentAmount) || 0;
  const cashIn = Number(cashReceived) || 0;
  const change = cashIn - feeCharged;

  if (approved) {
    return (
      <>
        <DialogContent
          hideOverlay
          onFocusOutside={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          className="max-w-md bg-card border-primary/20"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-primary tracking-wide">Member Created!</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex flex-col items-center gap-3 text-center py-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/40 flex items-center justify-center overflow-hidden">
                {app.facePhotoUrl
                  ? <img src={app.facePhotoUrl} alt={app.name} className="w-full h-full object-cover" />
                  : <CheckCircle className="h-8 w-8 text-primary" />}
              </div>
              <div>
                <div className="font-display font-bold text-foreground text-lg">{app.name}</div>
                <div className="font-mono text-xs text-primary/70">{employeeNo}</div>
              </div>
            </div>

            <div className="border border-border rounded-sm divide-y divide-border/50 text-xs font-mono">
              {[
                { label: "Package", value: app.packagePreference },
                { label: "Valid From", value: startDate ? new Date(startDate).toLocaleDateString("en-GH") : "—" },
                { label: "Expires", value: endDate ? new Date(endDate).toLocaleDateString("en-GH") : "—" },
                { label: "Credential", value: credentialType.toUpperCase() },
                { label: "Package Price", value: `GH₵${pkgPrice.toLocaleString()}` },
                 { label: "Registration Fee (one-time)", value: isRenewal ? "GH₵0 — renewal" : `GH₵${chargedRegFee.toLocaleString()}` },
                { label: "Total Paid", value: `GH₵${feeCharged.toLocaleString()} · ${PAYMENT_METHODS.find((p) => p.key === paymentMethod)?.label}` },
              ].map(({ label, value }) => (
                <div key={label} className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="text-foreground font-bold">{value}</span>
                </div>
              ))}
              {isPrimaryPayer && (
                <div className="flex justify-between px-3 py-2 bg-amber-400/5">
                  <span className="text-muted-foreground">Group Role</span>
                  <span className="text-amber-400 font-bold">Primary Payer</span>
                </div>
              )}
              {(isSubMember) && (
                <div className="flex justify-between px-3 py-2 bg-amber-400/5">
                  <span className="text-muted-foreground">Group Role</span>
                  <span className="text-amber-400 font-bold">
                    {autoLinkedPayer ? `Joiner → ${autoLinkedPayer}` : "Joiner (not yet linked)"}
                  </span>
                </div>
              )}
            </div>

            {/* ── Push to Access Door ── */}
            {newMember && (
              <div className="border border-primary/20 bg-primary/3 rounded-sm overflow-hidden">
                <div className="flex items-start gap-3 p-3">
                  <DoorOpen className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-mono font-bold text-primary">Push to Access Door</div>
                    <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                      Push this member from the staff PC to its configured LAN terminal.
                      {app.facePhotoUrl ? " Includes their registration photo." : ""} No cloud device push is used.
                    </div>
                  </div>
                  {localPushAvailability === "checking" && (
                    <div className="flex-shrink-0 flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
                      <RefreshCw className="h-3 w-3 animate-spin" /> Checking staff PC…
                    </div>
                  )}
                  {localPushAvailability === "available" && pushState === "idle" && (
                    <Button size="sm" onClick={handlePushToDoor}
                      className="flex-shrink-0 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-[10px] px-3 py-1 flex items-center gap-1">
                      <Zap className="h-3 w-3" /> Push Locally
                    </Button>
                  )}
                  {localPushAvailability === "available" && pushState === "pushing" && (
                    <div className="flex-shrink-0 flex items-center gap-1.5 text-[10px] font-mono text-primary">
                      <RefreshCw className="h-3 w-3 animate-spin" /> Pushing locally…
                    </div>
                  )}
                  {localPushAvailability === "available" && pushState === "done" && (
                    <div className="flex-shrink-0 flex items-center gap-1 text-[10px] font-mono text-primary">
                      <CheckCircle className="h-3.5 w-3.5" /> Pushed locally
                    </div>
                  )}
                  {localPushAvailability === "available" && pushState === "error" && (
                    <Button size="sm" onClick={handlePushToDoor}
                      className="flex-shrink-0 rounded-none bg-destructive/10 border border-destructive/40 text-destructive hover:bg-destructive/20 font-mono text-[10px] px-2 py-1">
                      <RefreshCw className="h-3 w-3 mr-1" /> Retry
                    </Button>
                  )}
                </div>

                {/* Per-device results */}
                {pushResults.length > 0 && (
                  <div className="border-t border-primary/10 divide-y divide-primary/10">
                    {pushResults.map((r) => (
                      <div key={r.deviceId} className="flex items-center gap-3 px-3 py-2 text-[10px] font-mono">
                        <div className="flex-1 text-muted-foreground truncate">{r.deviceName}</div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`flex items-center gap-0.5 ${r.userPush ? "text-primary" : "text-muted-foreground/40"}`}>
                            {r.userPush ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />} User
                          </span>
                          {r.facePush !== undefined && (
                            <span className={`flex items-center gap-0.5 ${r.facePush ? "text-primary" : "text-muted-foreground/40"}`}>
                              {r.facePush ? <Check className="h-2.5 w-2.5" /> : <ImageOff className="h-2.5 w-2.5" />} Face
                            </span>
                          )}
                          {r.cardPush !== undefined && (
                            <span className={`flex items-center gap-0.5 ${r.cardPush ? "text-primary" : "text-muted-foreground/40"}`}>
                              {r.cardPush ? <Check className="h-2.5 w-2.5" /> : <XCircle className="h-2.5 w-2.5" />} Card
                            </span>
                          )}
                        </div>
                        {r.facePush && (
                          <button
                            type="button"
                            data-testid={`button-preview-terminal-face-${r.deviceId}`}
                            onClick={() => void handlePreviewTerminalFace(r)}
                            disabled={terminalFaceLoadingId === r.deviceId}
                            className="rounded border border-primary/30 px-2 py-1 text-primary hover:bg-primary/10 disabled:opacity-50"
                          >
                            {terminalFaceLoadingId === r.deviceId ? "Reading…" : "View terminal face"}
                          </button>
                        )}
                        {r.error && (
                          <span className="text-destructive/70 truncate max-w-[120px]" title={r.error}>⚠ {r.error}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {terminalFaceError && (
                  <div
                    role="alert"
                    data-testid="status-terminal-face-preview-error"
                    className="border-t border-destructive/20 px-3 py-2 text-[10px] font-mono text-destructive"
                  >
                    Could not read the terminal face: {terminalFaceError}
                  </div>
                )}
                {terminalFacePreview && (
                  <div
                    data-testid={`preview-terminal-face-${terminalFacePreview.deviceId}`}
                    className="border-t border-primary/10 bg-black/20 px-3 py-3 flex items-center gap-3"
                  >
                    <img
                      src={terminalFacePreview.url}
                      alt={`Face photo currently stored on ${terminalFacePreview.deviceName}`}
                      data-testid={`img-terminal-face-${terminalFacePreview.deviceId}`}
                      className="h-20 w-20 rounded border border-primary/20 bg-black object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium">Read back from {terminalFacePreview.deviceName}</p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        Compare this image with {newMember?.name ?? "the member"}’s profile photo. This check does not change the terminal.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="button-close-terminal-face-preview"
                      onClick={() => setTerminalFacePreview(null)}
                    >
                      Close
                    </Button>
                  </div>
                )}

                {localPushAvailability === "unavailable" && (
                  <div className="border-t border-border/50 px-3 py-2 text-[10px] font-mono text-muted-foreground flex items-center gap-2">
                    <WifiOff className="h-3 w-3 shrink-0" />
                    <span className="flex-1">{localPushAvailabilityError || "Local staff-PC sync is unavailable."}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setLocalPushCheckAttempt((attempt) => attempt + 1)}
                      className="rounded-none font-mono text-[10px]"
                    >
                      Check again
                    </Button>
                  </div>
                )}

                {pushError && pushState === "error" && (
                  <div className="border-t border-destructive/20 px-3 py-2 text-[10px] font-mono text-destructive/80 flex items-center gap-1.5">
                    <AlertTriangle className="h-3 w-3 shrink-0" /> {pushError}
                  </div>
                )}
              </div>
            )}

            {/* ── Credential enrollment ── */}
            {newMember && (
              <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 flex items-start gap-3">
                <Fingerprint className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-mono font-bold text-amber-400">Enroll access credential</div>
                  <div className="text-[11px] font-mono text-muted-foreground mt-0.5">Enroll face, fingerprint, or RFID card now or later from the Members tab.</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setEnrollOpen(true)}
                  className="flex-shrink-0 rounded-none border-amber-400/40 text-amber-400 hover:bg-amber-400/10 font-mono text-[10px] px-2 py-1">
                  Enroll
                </Button>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2 flex-col sm:flex-row">
            <Button variant="outline" className="flex-1 rounded-none border-border font-mono text-xs"
              onClick={() => printApprovalReceipt(app, { employeeNo, packageName: app.packagePreference, startDate, endDate, paymentMethod, paymentAmount: feeCharged, paymentRef, registrationFeeCharged: chargedRegFee }, receiptNoRef.current)}>
              <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Receipt
            </Button>
            <Button className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs" onClick={() => { onApproved(); onClose(); }}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>

        {newMember && (
          <CredentialEnrollmentDialog
            member={newMember}
            open={isActive && enrollOpen}
            onClose={() => setEnrollOpen(false)}
            nonModal
          />
        )}
      </>
    );
  }

  return (
    <DialogContent
      hideOverlay
      onFocusOutside={(event) => event.preventDefault()}
      onPointerDownOutside={(event) => event.preventDefault()}
      className="max-w-lg bg-card border-border max-h-[90vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle className="font-display text-primary tracking-wide">Approve Application</DialogTitle>
      </DialogHeader>

      <div className="space-y-5 py-2">
        {/* Applicant summary */}
        <div className="border border-border bg-background/50 rounded-sm p-4 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">Applicant Details</div>
          {app.facePhotoUrl && (
            <div className="flex justify-center pb-2">
              <img src={app.facePhotoUrl} alt={app.name} className="w-20 h-20 rounded-sm object-cover border border-border" />
            </div>
          )}
          {[
            { Icon: Users,   label: app.name },
            { Icon: Phone,   label: app.phone },
            { Icon: Mail,    label: app.email || "—" },
            { Icon: Package, label: app.packagePreference || "No preference" },
            { Icon: Heart,   label: app.emergencyName ? `${app.emergencyName} · ${app.emergencyPhone}` : "—" },
          ].map(({ Icon, label }, i) => (
            <div key={i} className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <Icon className="h-3 w-3 flex-shrink-0 text-muted-foreground/50" />
              <span className="text-foreground">{label}</span>
            </div>
          ))}
          <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground pt-1">
            <Clock className="h-3 w-3 flex-shrink-0 text-muted-foreground/50" />
            <span>Submitted {timeAgo(app.submittedAt)}</span>
          </div>
        </div>

        {/* ── Primary Payer banner ── */}
        {isPrimaryPayer && (
          <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 flex items-start gap-3">
            <Users className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400 mb-1">Group Membership — Primary Payer</div>
              <p className="text-xs font-mono text-muted-foreground">
                This applicant registered as a <span className="text-amber-400 font-bold">Primary Payer</span>. They will be set as a group leader automatically on approval. Add joiners later via the Group Linker tab.
              </p>
            </div>
          </div>
        )}

        {/* ── Group / family linking (shown only for sub-member applicants) ── */}
        {isSubMember && (
          <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-4 space-y-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
              <Link2 className="h-3 w-3" /> Group Membership — Joiner
            </div>
            {app.primaryPayerRef && !showPayerOverride && !primaryMemberId && (
              <div className="flex items-start gap-2.5 border border-amber-400/30 bg-amber-400/10 rounded-sm p-2.5">
                <UserCheck className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-xs font-bold text-amber-400">Will auto-link on approval</div>
                  <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                    Searching for member with phone <span className="text-foreground font-bold">{app.primaryPayerRef}</span>
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground mt-1">
                    If that member doesn't exist yet, use Group Linker after both are approved.
                  </div>
                </div>
              </div>
            )}
            {!app.primaryPayerRef && !primaryMemberId && (
              <p className="text-xs font-mono text-muted-foreground">
                Applicant didn't provide a primary payer's phone. Search below to link them manually.
              </p>
            )}
            {primaryMemberId ? (
              <div className="flex items-center gap-3 border border-amber-400/30 bg-amber-400/10 rounded-sm p-2.5">
                <UserCheck className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-xs font-bold text-amber-400 truncate">{primaryMemberName}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">Override primary payer set</div>
                </div>
                <button onClick={() => { setPrimaryMemberId(null); setPrimaryMemberName(""); setMemberSearchQ(app.primaryPayerRef ?? ""); setMemberResults([]); setShowPayerOverride(false); }}
                  className="text-muted-foreground hover:text-foreground flex-shrink-0">
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                {app.primaryPayerRef && !showPayerOverride && (
                  <button onClick={() => setShowPayerOverride(true)}
                    className="text-[10px] font-mono text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors">
                    Override primary payer →
                  </button>
                )}
                {(showPayerOverride || !app.primaryPayerRef) && (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50 pointer-events-none" />
                  <Input value={memberSearchQ} onChange={(e) => searchForPrimaryPayer(e.target.value)}
                    placeholder="Search by name, phone, or member number…"
                    className="pl-9 bg-background border-amber-400/20 font-mono text-sm focus-visible:border-amber-400" />
                  {memberSearching && <RefreshCw className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-muted-foreground/50" />}
                </div>
                {memberResults.length > 0 && (
                  <div className="border border-border bg-card rounded-sm divide-y divide-border/50 max-h-40 overflow-y-auto">
                    {memberResults.map((m) => (
                      <button key={m.id} onClick={() => { setPrimaryMemberId(m.id); setPrimaryMemberName(m.name); setMemberResults([]); setShowPayerOverride(false); }}
                        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/30 transition-colors">
                        <div className="w-6 h-6 rounded-full bg-muted border border-border flex items-center justify-center font-mono font-bold text-[9px] flex-shrink-0">
                          {m.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-mono text-xs font-bold text-foreground truncate">{m.name}</div>
                          <div className="text-[10px] font-mono text-muted-foreground">{m.employeeNo} {m.phone ? "· " + m.phone : ""}</div>
                        </div>
                        <ChevronDown className="h-3 w-3 text-muted-foreground/40 rotate-[-90deg] flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[10px] font-mono text-muted-foreground/60">
                  Not linked yet? You can also link them later from the Group Linker tab.
                </p>
              </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Package picker — staff can override what the applicant chose */}
        <div className="space-y-3">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Package className="h-3 w-3" /> Package
            {selectedPackageName !== app.packagePreference && (
              <span className="text-amber-400 text-[9px] ml-1">(overridden)</span>
            )}
          </label>
          {PACKAGES.filter((p) => p.packageType !== "group").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground/60">Individual</div>
              <div className="grid grid-cols-2 gap-2">
                {PACKAGES.filter((p) => p.packageType !== "group").map((p) => (
                  <button key={p.name} disabled={p.frozen} onClick={() => handleSelectPackage(p)}
                    className={`p-3 rounded-sm border text-left transition-all ${p.frozen ? "border-amber-400/30 bg-amber-400/5 opacity-75 cursor-not-allowed" : selectedPackageName === p.name ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/60"}`}>
                    <div className={`font-mono text-xs font-bold flex items-center gap-2 ${p.frozen ? "text-amber-400" : selectedPackageName === p.name ? "text-primary" : "text-foreground"}`}>
                      {p.name}{p.frozen && <span className="text-[9px] border border-amber-400/40 px-1 py-0.5 rounded-sm">PENDING</span>}
                    </div>
                    <div className={`font-display font-bold text-lg mt-1 ${selectedPackageName === p.name ? "text-primary" : "text-foreground"}`}>GH&#8373;{p.price.toLocaleString()}</div>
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
                  <button key={p.name} disabled={p.frozen} onClick={() => handleSelectPackage(p)}
                    className={`p-3 rounded-sm border text-left transition-all ${p.frozen ? "border-amber-400/40 bg-amber-400/5 opacity-75 cursor-not-allowed" : selectedPackageName === p.name ? "bg-amber-400/5 border-amber-400/50" : "border-amber-400/20 hover:border-amber-400/40"}`}>
                    <div className={`font-mono text-xs font-bold flex items-center gap-2 ${p.frozen ? "text-amber-400" : selectedPackageName === p.name ? "text-amber-400" : "text-foreground"}`}>
                      {p.name}{p.frozen && <span className="text-[9px] border border-amber-400/40 px-1 py-0.5 rounded-sm">PENDING</span>}
                    </div>
                    <div className={`font-display font-bold text-lg mt-1 ${selectedPackageName === p.name ? "text-amber-400" : "text-foreground"}`}>GH&#8373;{p.price.toLocaleString()}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Member No. */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Member No. *</label>
          <div className="flex gap-2">
            <Input value={employeeNo} onChange={(e) => setEmployeeNo(e.target.value)}
              placeholder="MBR0001" className="flex-1 bg-background border-border font-mono text-sm focus-visible:border-primary" />
            <Button variant="outline" onClick={() => fetchNextMemberNo().then(setEmployeeNo)}
              className="rounded-none border-primary/40 text-primary hover:bg-primary/10 font-mono text-xs flex-shrink-0">
              <Wand2 className="h-3.5 w-3.5 mr-1.5" /> Auto
            </Button>
          </div>
        </div>

        {/* Credential type */}
        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Shield className="h-3 w-3" /> Access Credential
          </label>
          <div className="grid grid-cols-4 gap-2">
            {CREDENTIALS.map(({ key, label }) => (
              <button key={key} onClick={() => setCredentialType(key)}
                className={`p-2.5 rounded-sm border text-center transition-all ${credentialType === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
                <div className="font-mono text-xs font-bold">{label}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Dates */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Start Date *</label>
            <Input type="date" value={startDate} min={today}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (pkg) setEndDate(addDuration(e.target.value, pkg));
              }}
              className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Expiry Date *</label>
            <Input type="date" value={endDate} min={startDate || today}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
          </div>
        </div>

        {/* Payment method */}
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

        {/* Payment breakdown */}
        <div className="border border-border bg-background/50 rounded-sm p-4 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Payment Breakdown</div>
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-muted-foreground">Package Price</span>
            <span className="text-foreground font-bold">GH₵{pkgPrice.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-muted-foreground">Registration Fee (one-time)</span>
            {isRenewal ? (
              <span className="text-sky-400 font-bold font-mono text-xs">GH₵0 — renewal</span>
            ) : isSelectedWalkIn ? (
              <span className="text-sky-400 font-bold font-mono text-xs">GH₵0 — walk-in waiver</span>
            ) : (
              <span className="text-foreground font-bold">GH₵{registrationFee.toLocaleString()} — auto-applied</span>
            )}
          </div>

          {/* Discount row */}
          {!isSelectedWalkIn && availableDiscounts.length > 0 && (
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-muted-foreground flex items-center gap-1"><Tag className="h-3 w-3" /> Discount</span>
              <select value={selectedDiscountId ?? ""} onChange={(e) => { amountEditedRef.current = false; setSelectedDiscountId(e.target.value || null); }}
                className="h-7 rounded-none border border-border bg-background font-mono text-xs px-2 focus:border-primary focus:outline-none text-foreground">
                <option value="">None</option>
                {availableDiscounts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.type === "percent" ? `${d.value}%` : `GH₵${d.value}`} off)
                  </option>
                ))}
              </select>
            </div>
          )}
          {discountAmount > 0 && (
            <div className="flex items-center justify-between text-xs font-mono text-emerald-400">
              <span>Discount applied</span>
              <span>− GH₵{discountAmount.toLocaleString()}</span>
            </div>
          )}

          <div className="flex items-center justify-between text-xs font-mono pt-1.5 border-t border-border/50">
            <span className="text-muted-foreground">Suggested Total</span>
            <span className="text-primary font-bold">GH₵{Math.max(0, pkgPrice + effectiveRegFee - discountAmount).toLocaleString()}</span>
          </div>
        </div>

        {/* Amount + reference */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Banknote className="h-3 w-3" /> Amount Charged (GH₵) *
            </label>
            <Input type="number" value={paymentAmount} onChange={(e) => { amountEditedRef.current = true; setPaymentAmount(e.target.value); }}
              placeholder={String(Math.max(0, pkgPrice + effectiveRegFee - discountAmount))} className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Hash className="h-3 w-3" /> Reference
            </label>
            <Input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="Optional" className="bg-background border-border font-mono text-sm focus-visible:border-primary" />
          </div>
        </div>

        {/* Cash received + change — only shown for cash payments */}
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
        <Button onClick={handleApprove} disabled={approving || !employeeNo || employeeNo === "…"}
          className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
          {approving ? "Creating Member…" : "Approve & Create Member"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ─── Application Card ─────────────────────────────────────────────────────────

function AppCard({
  app,
  onRefresh,
  onApprove,
}: {
  app: Application;
  onRefresh: () => void;
  onApprove: (app: Application) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [declining, setDeclining] = useState(false);

  const handleDecline = async () => {
    setDeclining(true);
    try {
      const token = localStorage.getItem("deffizzy_token");
      await fetch(`/api/applications/${app.id}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      onRefresh();
    } finally {
      setDeclining(false);
    }
  };

  return (
    <div className="border border-border bg-card/50 rounded-sm overflow-hidden">
        <div className="p-3 flex items-start gap-3">
          <div className="w-9 h-9 rounded-sm bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary text-sm overflow-hidden">
            {app.facePhotoUrl
              ? <img src={app.facePhotoUrl} alt={app.name} className="w-full h-full object-cover" />
              : app.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="font-display font-bold text-foreground text-sm truncate">{app.name}</div>
                  {app.renewalMemberId && (
                    <span className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded-sm border border-amber-400/40 bg-amber-400/10 text-amber-400 flex-shrink-0 uppercase tracking-wider">
                      Renewal
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground">{app.phone}</div>
              </div>
              <button onClick={() => setExpanded((v) => !v)} className="text-muted-foreground hover:text-foreground flex-shrink-0">
                {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              {app.packagePreference && (
                <span className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground/70">
                  <Package className="h-2.5 w-2.5" /> {app.packagePreference}
                </span>
              )}
              <span className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground/70">
                <Clock className="h-2.5 w-2.5" /> {timeAgo(app.submittedAt)}
              </span>
            </div>
          </div>
        </div>

        {expanded && (
          <div className="border-t border-border/50 px-3 py-2 space-y-1 bg-background/30">
            {app.email && (
              <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
                <Mail className="h-3 w-3 flex-shrink-0" /> {app.email}
              </div>
            )}
            {app.preferredStartDate && (
              <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
                <Clock className="h-3 w-3 flex-shrink-0" /> Preferred start: {new Date(app.preferredStartDate).toLocaleDateString("en-GH")}
              </div>
            )}
            {app.emergencyName && (
              <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
                <Heart className="h-3 w-3 flex-shrink-0" /> Emergency: {app.emergencyName}{app.emergencyPhone ? ` · ${app.emergencyPhone}` : ""}
              </div>
            )}
          </div>
        )}

        <div className="border-t border-border/50 flex">
          <button onClick={() => onApprove(app)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-mono font-bold text-primary hover:bg-primary/10 transition-colors border-r border-border/50">
            <CheckCircle className="h-3.5 w-3.5" /> Approve
          </button>
          <button onClick={handleDecline} disabled={declining}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-mono text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50">
            <XCircle className="h-3.5 w-3.5" /> {declining ? "…" : "Decline"}
          </button>
        </div>
      </div>
  );
}

// ─── Main Tab ─────────────────────────────────────────────────────────────────

export default function QrStudioTab({ isActive = true }: { isActive?: boolean }) {
  const applicationRefreshMs = 5 * 60_000;
  usePackages();
  const [registrationUrl, setRegistrationUrl] = useState(() => {
    return `${window.location.origin}${import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}/join`;
  });
  const [qrSize, setQrSize] = useState(220);
  const [showSettings, setShowSettings] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [approvalApp, setApprovalApp] = useState<Application | null>(null);
  const hasBeenActive = useRef(false);
  const { data: appsData, isLoading, dataUpdatedAt, refetch } = useQuery<{ applications: Application[]; total: number }>({
    queryKey: ["applications", showAll ? "all" : "pending"],
    queryFn: async () => {
      const token = localStorage.getItem("deffizzy_token");
      const url = showAll ? "/api/applications" : "/api/applications?status=pending";
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error("fetch failed");
      return res.json();
    },
    // Pending approvals remain fresh within a few minutes, with manual refresh
    // available; hidden QR Studio does not poll.
    staleTime: applicationRefreshMs,
    refetchInterval: isActive && !showAll ? applicationRefreshMs : false,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (isActive && hasBeenActive.current) refetch();
    if (isActive) hasBeenActive.current = true;
  }, [isActive, refetch]);

  const applications = appsData?.applications ?? [];
  const pending = applications.filter((a) => a.status === "pending");

  const lastUpdated = dataUpdatedAt
    ? (() => {
        const diff = Math.floor((Date.now() - dataUpdatedAt) / 1000);
        if (diff < 5) return "just now";
        if (diff < 60) return `${diff}s ago`;
        return `${Math.floor(diff / 60)}m ago`;
      })()
    : null;

  const handleDownloadQr = () => {
    const canvas = document.getElementById("reg-qr-canvas") as HTMLCanvasElement | null;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "deffizzy-registration-qr.png";
    link.click();
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(registrationUrl);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">QR Studio</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            Walk-in self-registration · scan, fill form, front desk approves
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowSettings((v) => !v)}
            className={`rounded-none font-mono text-xs ${showSettings ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-primary hover:border-primary"}`}>
            <SlidersHorizontal className="h-3 w-3 mr-1.5" /> Settings
          </Button>
          <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isLoading}
            className="rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
            <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {/* Settings */}
      {showSettings && (
        <div className="border border-primary/20 bg-card rounded-sm p-5 space-y-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">QR Settings</span>
          </div>
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">QR Code Size (px)</label>
              <div className="flex items-center gap-3">
                <input type="range" min={140} max={320} step={20} value={qrSize}
                  onChange={(e) => setQrSize(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none" style={{ accentColor: "hsl(var(--primary))" }} />
                <span className="text-xs font-mono text-foreground w-10 text-right">{qrSize}</span>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Registration URL</label>
              <Input value={registrationUrl} onChange={(e) => setRegistrationUrl(e.target.value)}
                className="bg-background border-border font-mono text-xs focus-visible:border-primary" />
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

        {/* ── Left: Registration QR ── */}
        <div className="lg:col-span-2 space-y-4">
          <div className="border border-border bg-card rounded-sm p-5 space-y-5">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-primary" />
              <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Registration QR</span>
            </div>

            {/* QR code */}
            <div className="flex flex-col items-center gap-4">
              <div className="rounded-sm p-5 border border-primary/20 bg-[#0A0A0F] relative">
                <QRCodeSVG value={registrationUrl} size={qrSize} level="M" fgColor="#00FFFF" bgColor="#0A0A0F" />
                <QRCodeCanvas id="reg-qr-canvas" value={registrationUrl} size={512} level="M"
                  fgColor="#00FFFF" bgColor="#0A0A0F" style={{ display: "none" }} />
                <div className="absolute bottom-7 left-0 right-0 text-center">
                  <span className="text-[7px] font-mono tracking-widest text-primary/40">DEFFIZZY GYM</span>
                </div>
              </div>

              <div className="w-full space-y-2 text-center">
                <p className="text-xs font-mono text-muted-foreground">
                  Prospects scan this code to open the self-registration form on their phone.
                </p>
                <div className="flex items-center justify-center gap-1">
                  <span className="text-[10px] font-mono text-muted-foreground/50 truncate max-w-[220px]">{registrationUrl}</span>
                  <button onClick={() => window.open(registrationUrl, "_blank")} title="Open in new tab"
                    className="text-muted-foreground/40 hover:text-primary flex-shrink-0">
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex gap-2 w-full">
                <Button onClick={handleDownloadQr}
                  className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
                  <Download className="h-3.5 w-3.5 mr-1.5" /> Download QR
                </Button>
                <Button variant="outline" onClick={handleCopyLink}
                  className="flex-1 rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
                  <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy Link
                </Button>
              </div>
            </div>

            {/* How it works */}
            <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">How It Works</div>
              {["Prospect scans QR with their phone", "Fills in personal info + package preference", "Submission appears in the queue →", "Front desk approves + confirms payment + prints receipt"].map((s, i) => (
                <div key={i} className="flex items-start gap-2 text-[11px] font-mono text-muted-foreground">
                  <span className="w-4 h-4 rounded-full bg-primary/20 border border-primary/30 text-primary text-[9px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{i + 1}</span>
                  {s}
                </div>
              ))}
            </div>
          </div>

          {/* ── Renewal QR card ── */}
          <div className="border border-amber-400/20 bg-card rounded-sm p-5 space-y-4">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-amber-400" />
              <span className="font-display font-bold text-amber-400 tracking-wider uppercase text-sm">Renewal QR</span>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="rounded-sm p-4 border border-amber-400/20 bg-[#0A0A0F]">
                <QRCodeSVG
                  value={`${window.location.origin}${import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}/renew`}
                  size={Math.min(qrSize, 180)}
                  level="M"
                  fgColor="#FBBF24"
                  bgColor="#0A0A0F"
                />
              </div>
              <div className="w-full space-y-2 text-center">
                <p className="text-xs font-mono text-muted-foreground">
                  Existing members scan to request a membership renewal from their phone.
                </p>
                <div className="flex items-center justify-center gap-1">
                  <span className="text-[10px] font-mono text-muted-foreground/50 truncate max-w-[220px]">
                    {`${window.location.origin}${import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}/renew`}
                  </span>
                  <button
                    onClick={() => window.open(`${window.location.origin}${import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}/renew`, "_blank")}
                    title="Open in new tab"
                    className="text-muted-foreground/40 hover:text-amber-400 flex-shrink-0"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
            <div className="border border-amber-400/10 bg-amber-400/5 rounded-sm p-3 space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">How It Works</div>
              {["Member scans QR on their phone", "Enters phone number → account found automatically", "Selects desired package", "Submits request → appears here as a Renewal application", "Front desk processes payment and approves"].map((s, i) => (
                <div key={i} className="flex items-start gap-2 text-[11px] font-mono text-muted-foreground">
                  <span className="w-4 h-4 rounded-full bg-amber-400/20 border border-amber-400/30 text-amber-400 text-[9px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{i + 1}</span>
                  {s}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Right: Applications ── */}
        <div className="lg:col-span-3 space-y-4">
          <div className="border border-border bg-card rounded-sm p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-primary">
                <Users className="h-3.5 w-3.5" /> Pending Applications
                {pending.length > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-sm text-[9px] font-mono font-bold flex items-center justify-center bg-primary/20 border border-primary/40 text-primary">
                    {pending.length}
                  </span>
                )}
              </div>
              <button onClick={() => setShowAll((v) => !v)}
                className="text-[10px] font-mono text-muted-foreground hover:text-primary transition-colors">
                {showAll ? "Show pending only" : "Show all"}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                {pending.length} pending · {applications.length} total
              </div>
            </div>

            {isLoading ? (
              <div className="flex items-center justify-center h-40 gap-2 text-xs font-mono text-muted-foreground">
                <RefreshCw className="h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : pending.length === 0 && !showAll ? (
              <div className="flex flex-col items-center justify-center h-48 gap-3 border border-dashed border-border rounded-sm bg-background/30">
                <Users className="h-10 w-10 text-muted-foreground/20" />
                <div className="text-center space-y-1">
                  <div className="text-sm font-mono text-muted-foreground">No pending applications</div>
                  <div className="text-[11px] font-mono text-muted-foreground/50">Share the QR code and applications will appear here</div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {(showAll ? applications : pending).map((app) => (
                  <AppCard
                    key={app.id}
                    app={app}
                    onRefresh={() => refetch()}
                    onApprove={setApprovalApp}
                  />
                ))}
              </div>
            )}

            {!isLoading && applications.filter((a) => a.status !== "pending").length > 0 && !showAll && (
              <button onClick={() => setShowAll(true)}
                className="w-full text-[10px] font-mono text-muted-foreground/50 hover:text-muted-foreground transition-colors py-1">
                + {applications.filter((a) => a.status !== "pending").length} reviewed (approved/declined)
              </button>
            )}

            {lastUpdated && (
              <div className="text-[9px] font-mono text-muted-foreground/30 text-center pt-1">
                Auto-refreshes every 15s · last updated {lastUpdated}
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog
        modal={false}
        open={isActive && approvalApp !== null}
        onOpenChange={(open) => {
          if (isActive && !open) setApprovalApp(null);
        }}
      >
        {approvalApp && (
          <ApproveDialog
            app={approvalApp}
            isActive={isActive}
            onClose={() => setApprovalApp(null)}
            onApproved={() => refetch()}
          />
        )}
      </Dialog>
    </div>
  );
}
