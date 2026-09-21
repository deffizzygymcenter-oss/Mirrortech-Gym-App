import { useState, useEffect } from "react";
import {
  CheckCircle, ChevronRight, ChevronLeft, Phone, AlertTriangle,
  Loader2, ArrowRight, RefreshCw, CreditCard, Repeat, XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PACKAGES, usePackages, packageDesc, renewalPrice } from "@/lib/packages-store";
import { DeffizzyLogo } from "@/components/deffizzy-logo";
import { usePaystackCheckout } from "@/hooks/use-paystack-checkout";

type Step = "lookup" | "package" | "confirm" | "done";

interface MemberInfo {
  id: string;
  name: string;
  employeeNo: string;
  phone: string;
  email: string;
  packageName: string;
  endDate: string;
  status: "active" | "expired";
  paystackSubscriptionCode?: string | null;
  groupId?: string | null;
  primaryPayerId?: string | null;
  groupMemberCount?: number;
  groupPrimaryName?: string;
  groupPackageName?: string;
}

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

export default function RenewPage() {
  const packages = usePackages();

  useEffect(() => {
    if (window.location.hostname.endsWith(".onrender.com")) {
      window.location.replace("https://mirrortech-gym-app.vercel.app/renew");
    }
  }, []);

  useEffect(() => {
    if (window.location.hostname.endsWith(".onrender.com")) {
      window.location.replace("https://mirrortech-gym-app.vercel.app/renew");
    }
  }, []);

  const [step, setStep]           = useState<Step>("lookup");
  const [phone, setPhone]         = useState("");
  const [looking, setLooking]     = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [member, setMember]       = useState<MemberInfo | null>(null);
  const [selectedPkg, setSelectedPkg] = useState("");
  const [submitting, setSubmitting]   = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paystackDone, setPaystackDone] = useState(false);
  const [billingMode, setBillingMode] = useState<"once" | "recurring">("once");

  // Next billing date (fetched live from Paystack when subscription card is shown)
  const [nextBillingDate, setNextBillingDate]     = useState<string | null>(null);
  const [nextBillingLoading, setNextBillingLoading] = useState(false);

  // Subscription self-cancel flow (OTP-based)
  const [subOtpRequestId, setSubOtpRequestId] = useState<string | null>(null);
  const [subOtp, setSubOtp]                   = useState("");
  const [subCancelling, setSubCancelling]     = useState(false);
  const [subCancelled, setSubCancelled]       = useState(false);
  const [subCancelError, setSubCancelError]   = useState<string | null>(null);

  const { checkout: paystackCheckout, loading: paystackLoading, error: paystackError, clearError: clearPaystackError } = usePaystackCheckout();

  // Fetch next billing date from Paystack when the subscription card becomes visible
  useEffect(() => {
    const code = member?.paystackSubscriptionCode;
    if (!code || subCancelled) return;
    setNextBillingDate(null);
    setNextBillingLoading(true);
    fetch(`${BASE}/api/paystack/subscription-next-billing?subscriptionCode=${encodeURIComponent(code)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { nextBillingDate?: string | null };
        setNextBillingDate(data.nextBillingDate ?? null);
      })
      .catch(() => { /* silent — card already has a fallback */ })
      .finally(() => setNextBillingLoading(false));
  }, [member?.paystackSubscriptionCode, subCancelled]);

  const selectedPkgDef = packages.find((p) => p.name === selectedPkg);
  const renewPrice = selectedPkgDef ? renewalPrice(selectedPkgDef) : 0;

  /** Accept 0XXXXXXXXX (10 digits) or 233XXXXXXXXX / +233XXXXXXXXX (12 digits). */
  function isValidGhanaPhone(raw: string): boolean {
    const d = raw.replace(/\D/g, "");
    return (d.length === 10 && d.startsWith("0")) || (d.length === 12 && d.startsWith("233"));
  }

  async function handleLookup() {
    const val = phone.trim();
    if (!isValidGhanaPhone(val)) { setLookupError("Enter a valid Ghana number — e.g. 0241234567 or 233241234567."); return; }
    setLooking(true);
    setLookupError(null);
    try {
      const res = await fetch(`${BASE}/api/member-lookup?phone=${encodeURIComponent(val)}`);
      if (!res.ok) throw new Error("Lookup failed");
      const data = (await res.json()) as { found: boolean; member?: MemberInfo };
      if (!data.found || !data.member) {
        setLookupError(
          "No member found with that phone number. Please check the number or visit the front desk.",
        );
        return;
      }
      setMember(data.member);
       const available = packages;
      const currentPackageName = data.member.groupPackageName ?? data.member.packageName;
       const match = available.find((p) => p.name === currentPackageName);
       setSelectedPkg(match && !match.frozen ? match.name : available.find((p) => !p.frozen)?.name ?? "");
      setStep("package");
    } catch {
      setLookupError("Something went wrong. Please try again.");
    } finally {
      setLooking(false);
    }
  }

  async function handleSubmit() {
    if (!member || !selectedPkg) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`${BASE}/api/renewal-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: member.id, packagePreference: selectedPkg }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error ?? "Submission failed");
      }
      setStep("done");
    } catch (e) {
      setSubmitError((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setStep("lookup");
    setPhone("");
    setMember(null);
    setSelectedPkg("");
    setLookupError(null);
    setSubmitError(null);
    setPaystackDone(false);
    setBillingMode("once");
    clearPaystackError();
    setSubOtpRequestId(null);
    setSubOtp("");
    setSubCancelled(false);
    setSubCancelError(null);
    setNextBillingDate(null);
    setNextBillingLoading(false);
  }

  /** Step 1: request an OTP — server sends a 6-digit code to the member's phone. */
  async function handleGetCancelIntent() {
    if (!member) return;
    setSubCancelling(true);
    setSubCancelError(null);
    try {
      const res = await fetch(`${BASE}/api/paystack/subscription-cancel-intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: member.phone }),
      });
      const data = (await res.json()) as { otpRequestId?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not send verification code. Please try again.");
      setSubOtpRequestId(data.otpRequestId ?? null);
      setSubOtp("");
    } catch (e) {
      setSubCancelError((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubCancelling(false);
    }
  }

  /** Step 2: verify OTP and execute the cancellation. */
  async function handleConfirmCancel() {
    if (!subOtpRequestId || !subOtp.trim()) return;
    setSubCancelling(true);
    setSubCancelError(null);
    try {
      const res = await fetch(`${BASE}/api/paystack/subscription-cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otpRequestId: subOtpRequestId, otp: subOtp.trim() }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Cancellation failed. Please try again.");
      setSubCancelled(true);
      setSubOtpRequestId(null);
    } catch (e) {
      setSubCancelError((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubCancelling(false);
    }
  }

  const expFormatted = member?.endDate
    ? new Date(member.endDate).toLocaleDateString("en-GH", {
        day: "numeric", month: "long", year: "numeric",
      })
    : "—";
  const statusColor =
    member?.status === "active"
      ? "text-primary border-primary/30 bg-primary/5"
      : "text-destructive border-destructive/30 bg-destructive/5";
  const selectedIsGroupPackage = selectedPkgDef?.packageType === "group";
  const isGroupRenewal = Boolean(member?.groupId && selectedIsGroupPackage);
  const isLeavingGroup = Boolean(member?.groupId && selectedPkgDef && !selectedIsGroupPackage);
  const groupPackageName = member?.groupPackageName ?? member?.packageName;
  const availablePackages = packages;

  /* ── Done screen ── */
  if (step === "done" && member) {
    const isRecurringDone = paystackDone && billingMode === "recurring";

    /* Three distinct paths */
    const nextStepsRecurring = [
      "Your first payment has been received and confirmed",
      "Auto-renewal is now active — you'll be charged each period automatically",
      "Visit the front desk to activate your face access",
      "A confirmation SMS has been sent to your phone",
      "You can cancel auto-renewal anytime at the front desk",
    ];
    const nextStepsPaid = [
      "Your payment has been received and confirmed",
      "Visit the front desk to print your receipt",
      "Staff will activate your face access immediately",
      "A confirmation SMS has been sent to your phone",
    ];
    const nextStepsManual = [
      "Visit the front desk to complete your payment",
      `Pay GH₵${renewPrice.toLocaleString()} for the ${selectedPkg} package`,
      "Staff will activate your renewal immediately",
      "You'll receive a confirmation SMS once processed",
    ];

    const renewalScopeSteps = isGroupRenewal
      ? [`This renewal covers all ${member.groupMemberCount ?? 0} members under ${member.groupPrimaryName ?? "the primary payer"}`]
      : isLeavingGroup
        ? ["This individual renewal removes you from the group and renews only your account"]
        : [];
    const nextSteps = renewalScopeSteps.concat(isRecurringDone
      ? nextStepsRecurring
      : paystackDone
      ? nextStepsPaid
      : nextStepsManual);

    const headline = isRecurringDone
      ? "Auto-Renew Active!"
      : paystackDone
      ? "Payment Received!"
      : "Request Submitted!";

    const subtitle = isRecurringDone
      ? "your recurring billing is set up. You'll be charged automatically each period."
      : paystackDone
      ? "your payment has been confirmed. Please visit the front desk to activate your access."
      : "your renewal request has been received.";

    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-8 text-center">
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-full bg-primary/10 border-2 border-primary/40 flex items-center justify-center">
              {isRecurringDone
                ? <Repeat className="h-10 w-10 text-primary" />
                : <CheckCircle className="h-10 w-10 text-primary" />}
            </div>
          </div>
          <div>
            <h1 className="text-3xl font-display font-bold text-primary tracking-wide">
              {headline}
            </h1>
            <p className="mt-3 font-mono text-sm text-muted-foreground leading-relaxed">
              Hi <span className="text-foreground font-bold">{member.name}</span>,{" "}
              {subtitle}
            </p>
          </div>

          <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 text-left space-y-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
              What Happens Next
            </div>
            {nextSteps.map((s, i) => (
              <div key={i} className="flex items-start gap-2.5 text-xs font-mono text-muted-foreground">
                <span className="flex-shrink-0 w-5 h-5 rounded-full border border-primary/40 bg-primary/10 text-primary text-[10px] flex items-center justify-center font-bold">
                  {i + 1}
                </span>
                {s}
              </div>
            ))}
          </div>

          <div className="border border-border rounded-sm p-4 text-left space-y-2 text-xs font-mono divide-y divide-border/50">
            {[
              { label: "Member No.", value: member.employeeNo },
              { label: "Package",    value: selectedPkg },
              { label: paystackDone ? "Amount Paid" : "Renewal Price", value: `GH₵${renewPrice.toLocaleString()}` },
              ...(isRecurringDone
                ? [{ label: "Billing", value: "Recurring — auto-renew ✓" }]
                : paystackDone
                ? [{ label: "Payment", value: "Paystack — confirmed ✓" }]
                : []),
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between py-1.5 first:pt-0 last:pb-0">
                <span className="text-muted-foreground">{label}</span>
                <span className="text-foreground font-bold">{value}</span>
              </div>
            ))}
          </div>

          <button
            onClick={reset}
            className="text-xs font-mono text-muted-foreground/50 hover:text-muted-foreground transition-colors"
          >
            {paystackDone ? "Start a new renewal" : "Submit another renewal request"}
          </button>
        </div>
      </div>
    );
  }

  /* ── Main flow ── */
  const STEPS = [
    { key: "lookup",  label: "Find Account" },
    { key: "package", label: "Package" },
    { key: "confirm", label: "Confirm" },
  ] as const;
  const stepIdx = STEPS.findIndex((s) => s.key === (step === "done" ? "confirm" : step));

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* ── Header ── */}
      <div className="border-b border-border bg-card/80 px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <DeffizzyLogo size="sm" />
          <div>
            <div className="font-display font-bold text-foreground tracking-wide text-sm">DEFFIZZY GYM</div>
            <div className="text-[10px] font-mono text-muted-foreground tracking-widest uppercase">
              Membership Renewal
            </div>
          </div>
        </div>
        {/* Mode toggle */}
        <div className="flex gap-0.5 border border-border rounded-sm p-0.5">
          <a
            href={`${BASE}/join`}
            className="px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground rounded-sm transition-all"
          >
            New Member
          </a>
          <span className="px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider bg-primary/10 text-primary border border-primary/30 rounded-sm">
            Renew
          </span>
        </div>
      </div>

      <div className="flex-1 flex items-start justify-center p-6 pt-10">
        <div className="w-full max-w-lg space-y-6">

          {/* ── Step indicators ── */}
          <div className="flex items-center">
            {STEPS.map((s, i) => {
              const done = stepIdx > i;
              const active = stepIdx === i;
              return (
                <div key={s.key} className="flex items-center flex-1">
                  <div className="flex flex-col items-center flex-1">
                    <div
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-mono font-bold transition-all ${
                        done
                          ? "border-primary bg-primary text-black"
                          : active
                          ? "border-primary text-primary bg-primary/10"
                          : "border-border text-muted-foreground/40"
                      }`}
                    >
                      {done ? <CheckCircle className="h-3.5 w-3.5" /> : i + 1}
                    </div>
                    <div
                      className={`text-[8px] font-mono uppercase tracking-wider mt-1 text-center leading-tight ${
                        active ? "text-primary" : "text-muted-foreground/40"
                      }`}
                    >
                      {s.label}
                    </div>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div
                      className={`h-px flex-1 mx-1 mb-4 transition-all ${done ? "bg-primary" : "bg-border"}`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* ── Form card ── */}
          <div className="border border-border bg-card rounded-sm p-6 space-y-5">

            {/* Step 1 — Find account */}
            {step === "lookup" && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-display font-bold text-foreground text-lg">Find Your Account</h2>
                  <p className="text-xs font-mono text-muted-foreground mt-1">
                    Enter the phone number you registered with.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                    <Phone className="h-3 w-3" /> Phone Number{" "}
                    <span className="text-destructive">*</span>
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") void handleLookup(); }}
                      placeholder="024 123 4567"
                      className="bg-card border-border font-mono text-sm focus-visible:border-primary flex-1"
                    />
                    <Button
                      onClick={() => void handleLookup()}
                      disabled={looking || !isValidGhanaPhone(phone.trim())}
                      className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs px-4 disabled:opacity-40"
                    >
                      {looking
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <ArrowRight className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>

                {lookupError && (
                  <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-start gap-2 text-xs font-mono text-destructive">
                    <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                    {lookupError}
                  </div>
                )}

                <div className="border border-border/50 rounded-sm p-3 text-xs font-mono text-muted-foreground/70 leading-relaxed">
                  Already a member? Enter your phone number to look up your account and request a
                  membership renewal. You'll still pay at the front desk.
                </div>
              </div>
            )}

            {/* Step 2 — Choose package */}
            {step === "package" && member && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-display font-bold text-foreground text-lg">Choose Your Package</h2>
                  <p className="text-xs font-mono text-muted-foreground mt-1">
                    Select the membership you'd like to renew to.
                  </p>
                </div>

                {/* Current membership card */}
                <div className="border border-border bg-background/60 rounded-sm p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-sm bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary">
                    {member.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-foreground">{member.name}</div>
                    <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                      {member.employeeNo}
                    </div>
                    <div className="text-[10px] font-mono text-muted-foreground">
                      {groupPackageName} · expires {expFormatted}
                    </div>
                  </div>
                  <div
                    className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm border flex-shrink-0 ${statusColor}`}
                  >
                    {member.status.toUpperCase()}
                  </div>
                </div>

                 {member.groupId && (
                  <div className="border border-primary/30 bg-primary/5 rounded-sm p-4 space-y-1.5">
                    <div className="font-mono text-xs font-bold text-primary">
                       {isLeavingGroup ? "Individual renewal" : "Group membership"}
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                       {isLeavingGroup
                         ? "This selection removes you from the group and renews only your account. Other group members keep their current membership."
                         : <>Selecting a group package renews all {member.groupMemberCount ?? "linked"} members under{" "}
                           <span className="text-foreground font-bold">{member.groupPrimaryName ?? "the primary payer"}</span>.
                           Any member in this group can start the renewal.</>}
                    </p>
                  </div>
                )}

                {/* ── Subscription management card ── */}
                {/* Shown only when the member has an active recurring subscription */}
                {member.paystackSubscriptionCode && !subCancelled && (
                  <div className="border border-primary/40 bg-primary/5 rounded-sm p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Repeat className="h-4 w-4 text-primary flex-shrink-0" />
                        <span className="font-mono text-sm font-bold text-primary">Auto-renew is active</span>
                      </div>
                      <span className="text-[9px] font-mono border border-primary/30 bg-primary/10 text-primary px-1.5 py-0.5 rounded-sm flex-shrink-0">
                        RECURRING
                      </span>
                    </div>
                    <p className="text-xs font-mono text-muted-foreground leading-relaxed">
                      Your <span className="text-foreground font-bold">{member.packageName}</span> plan
                      is set to renew automatically. Your card will be charged each billing period — no action needed.
                    </p>

                    {/* Next billing date */}
                    <div className="flex items-center justify-between text-xs font-mono border-t border-primary/20 pt-2 mt-1">
                      <span className="text-muted-foreground">Next billing</span>
                      {nextBillingLoading ? (
                        <span className="flex items-center gap-1 text-muted-foreground/60">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>Checking…</span>
                        </span>
                      ) : nextBillingDate ? (
                        <span className="text-foreground font-bold">
                          {new Date(nextBillingDate).toLocaleDateString("en-GH", {
                            day: "numeric", month: "long", year: "numeric",
                          })}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60 italic">
                          Contact front desk for billing date
                        </span>
                      )}
                    </div>

                    {/* Step 1 — trigger OTP */}
                    {!subOtpRequestId && (
                      <button
                        onClick={() => void handleGetCancelIntent()}
                        disabled={subCancelling}
                        className="flex items-center gap-1.5 text-xs font-mono text-destructive/80 hover:text-destructive transition-colors disabled:opacity-50"
                      >
                        {subCancelling
                          ? <Loader2 className="h-3 w-3 animate-spin" />
                          : <XCircle className="h-3 w-3" />}
                        Cancel auto-renew
                      </button>
                    )}

                    {/* Step 2 — OTP entry */}
                    {subOtpRequestId && (
                      <div className="space-y-2.5">
                        <p className="text-xs font-mono text-muted-foreground border-l-2 border-primary/40 pl-2 leading-relaxed">
                          A 6-digit code has been sent to your phone. Enter it below to confirm
                          cancellation. Your membership stays active until{" "}
                          <span className="text-foreground">{expFormatted}</span>.
                        </p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="000000"
                            value={subOtp}
                            onChange={(e) => setSubOtp(e.target.value.replace(/\D/g, ""))}
                            onKeyDown={(e) => { if (e.key === "Enter" && subOtp.length === 6) void handleConfirmCancel(); }}
                            className="flex-1 bg-background border border-border rounded-sm px-3 py-1.5 text-sm font-mono text-center tracking-widest focus:outline-none focus:border-primary"
                          />
                          <button
                            onClick={() => void handleConfirmCancel()}
                            disabled={subCancelling || subOtp.length !== 6}
                            className="px-3 py-1.5 border border-destructive/50 bg-destructive/10 rounded-sm text-xs font-mono text-destructive hover:bg-destructive/20 transition-colors disabled:opacity-40 flex items-center gap-1.5 flex-shrink-0"
                          >
                            {subCancelling && <Loader2 className="h-3 w-3 animate-spin" />}
                            Confirm
                          </button>
                        </div>
                        <button
                          onClick={() => { setSubOtpRequestId(null); setSubOtp(""); setSubCancelError(null); }}
                          className="text-[10px] font-mono text-muted-foreground/50 hover:text-muted-foreground transition-colors"
                        >
                          ← Back / resend code
                        </button>
                      </div>
                    )}

                    {subCancelError && (
                      <div className="flex items-start gap-1.5 text-xs font-mono text-destructive">
                        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                        {subCancelError}
                      </div>
                    )}
                  </div>
                )}

                {subCancelled && (
                  <div className="border border-green-500/30 bg-green-500/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-green-400">
                    <CheckCircle className="h-4 w-4 flex-shrink-0" />
                    <span>
                      Auto-renew cancelled. Your membership stays active until{" "}
                      <span className="font-bold">{expFormatted}</span>.
                    </span>
                  </div>
                )}

                {/* Package grid */}
                 {isLeavingGroup && (
                   <div className="border border-amber-400/40 bg-amber-400/10 rounded-sm p-3 flex items-start gap-2 text-[11px] font-mono text-amber-300 leading-relaxed">
                     <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                     <span>This individual package will end your group membership when the renewal is approved.</span>
                   </div>
                 )}

                 {availablePackages.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                      Select Package
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      {availablePackages.map((pkg) => {
                        const price = renewalPrice(pkg);
                        const sel = selectedPkg === pkg.name;
                        const isCurrent = pkg.name === groupPackageName;
                        return (
                           <button
                            key={pkg.name}
                             disabled={pkg.frozen}
                            onClick={() => setSelectedPkg(pkg.name)}
                            className={`p-4 rounded-sm border text-left transition-all ${
                               pkg.frozen
                                 ? "border-amber-400/30 bg-amber-400/5 opacity-75 cursor-not-allowed"
                                 : sel
                                ? "bg-primary/5 border-primary/60"
                                : "border-border hover:border-primary/30"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div
                                  className={`font-display font-bold text-sm flex items-center gap-2 flex-wrap ${
                                    sel ? "text-primary" : "text-foreground"
                                  }`}
                                >
                                   {pkg.name}
                                   {pkg.frozen && (
                                     <span className="text-[9px] font-mono border border-amber-400/40 bg-amber-400/10 text-amber-400 px-1.5 py-0.5 rounded-sm">
                                       PENDING
                                     </span>
                                   )}
                                  {isCurrent && (
                                    <span className="text-[9px] font-mono border border-primary/30 bg-primary/10 text-primary px-1.5 py-0.5 rounded-sm">
                                      Current
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-mono text-muted-foreground mt-0.5">
                                  {packageDesc(pkg)}
                                </div>
                              </div>
                              <div className="text-right flex-shrink-0 flex flex-col items-end gap-1">
                                <div
                                  className={`font-display font-bold text-xl ${sel ? "text-primary" : "text-foreground"}`}
                                >
                                  GH₵{price.toLocaleString()}
                                </div>
                                <div
                                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                    sel ? "border-primary bg-primary/20" : "border-border"
                                  }`}
                                >
                                  {sel && <div className="w-2 h-2 rounded-full bg-primary" />}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-xs font-mono text-muted-foreground">
                    No packages available. Please visit the front desk.
                  </div>
                )}
              </div>
            )}

            {/* Step 3 — Confirm */}
            {step === "confirm" && member && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-display font-bold text-foreground text-lg">
                    Confirm Renewal
                  </h2>
                  <p className="text-xs font-mono text-muted-foreground mt-1">
                    Review your details and choose how to pay.
                  </p>
                </div>

                <div className="border border-border rounded-sm divide-y divide-border/50 text-xs font-mono">
                  {[
                    { label: "Member",           value: `${member.name} · ${member.employeeNo}` },
                    { label: "Current Package",  value: `${groupPackageName} (expires ${expFormatted})` },
                    ...(isGroupRenewal ? [{
                        label: "Renewing Group",
                        value: `${member.groupMemberCount ?? "All linked"} members · payer: ${member.groupPrimaryName ?? "primary payer"}`,
                      }] : []),
                    { label: "Renewing To",      value: selectedPkg },
                    { label: "Renewal Price",    value: `GH₵${renewPrice.toLocaleString()}` },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-start gap-4 px-3 py-2.5">
                      <span className="text-muted-foreground w-32 flex-shrink-0">{label}</span>
                      <span className={`text-foreground ${label === "Renewal Price" ? "font-bold text-primary" : ""}`}>
                        {value}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Billing mode toggle */}
                <div className="space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    Billing Mode
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setBillingMode("once")}
                      className={`p-3 rounded-sm border text-left transition-all ${
                        billingMode === "once"
                          ? "bg-primary/5 border-primary/60"
                          : "border-border hover:border-primary/30"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <CreditCard className={`h-3.5 w-3.5 flex-shrink-0 ${billingMode === "once" ? "text-primary" : "text-muted-foreground"}`} />
                        <div>
                          <div className={`text-xs font-mono font-bold ${billingMode === "once" ? "text-primary" : "text-foreground"}`}>
                            Pay once
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground leading-tight mt-0.5">
                            Single payment now
                          </div>
                        </div>
                      </div>
                    </button>
                    {(() => {
                      const hasActiveSub = !!(member?.paystackSubscriptionCode && !subCancelled);
                      return (
                        <div
                          title={
                            hasActiveSub
                              ? "You already have auto-renew active — cancel it first on the previous screen to set up a new one"
                              : undefined
                          }
                          className={hasActiveSub ? "cursor-not-allowed" : undefined}
                        >
                          <button
                            onClick={() => { if (!hasActiveSub) setBillingMode("recurring"); }}
                            disabled={hasActiveSub}
                            className={`w-full p-3 rounded-sm border text-left transition-all ${
                              hasActiveSub
                                ? "border-border opacity-40 cursor-not-allowed"
                                : billingMode === "recurring"
                                ? "bg-primary/5 border-primary/60"
                                : "border-border hover:border-primary/30"
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <Repeat className={`h-3.5 w-3.5 flex-shrink-0 ${!hasActiveSub && billingMode === "recurring" ? "text-primary" : "text-muted-foreground"}`} />
                              <div>
                                <div className={`text-xs font-mono font-bold ${!hasActiveSub && billingMode === "recurring" ? "text-primary" : "text-foreground"}`}>
                                  Auto-renew
                                </div>
                                <div className="text-[10px] font-mono text-muted-foreground leading-tight mt-0.5">
                                  {hasActiveSub ? "Already active — cancel first" : "Recurring billing"}
                                </div>
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                  {billingMode === "recurring" && (
                    <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 text-[11px] font-mono text-muted-foreground leading-relaxed">
                      Your card will be charged <span className="text-foreground font-bold">GH₵{renewPrice.toLocaleString()}</span> now and automatically each renewal period. You can cancel anytime from this portal or at the front desk.
                    </div>
                  )}
                  {billingMode === "once" && (
                    <div className="border border-primary/10 bg-primary/5 rounded-sm p-3 text-[11px] font-mono text-muted-foreground leading-relaxed">
                      After paying, please visit the front desk to activate your access.
                    </div>
                  )}
                </div>

                {submitError && (
                  <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-start gap-2 text-xs font-mono text-destructive">
                    <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                    {submitError}
                  </div>
                )}

                {paystackError && (
                  <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-start gap-2 text-xs font-mono text-destructive">
                    <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                    {paystackError}
                    <button onClick={clearPaystackError} className="ml-auto text-muted-foreground hover:text-foreground">✕</button>
                  </div>
                )}

                {paystackDone && (
                  <div className="border border-green-500/30 bg-green-500/10 rounded-sm p-4 flex items-start gap-3 text-xs font-mono">
                    <CheckCircle className="h-5 w-5 text-green-400 flex-shrink-0 mt-0.5" />
                    <div className="text-green-300 leading-relaxed">
                      <div className="font-bold">Payment received!</div>
                      <div className="text-muted-foreground mt-0.5">
                        Please proceed to the front desk to print your receipt and activate your face access.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Navigation buttons ── */}
          <div className="flex gap-3">
            {(step === "package" || step === "confirm") && (
              <Button
                variant="outline"
                onClick={() => setStep(step === "package" ? "lookup" : "package")}
                className="flex-1 rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1.5" /> Back
              </Button>
            )}
            {step === "package" && (
              <Button
                onClick={() => setStep("confirm")}
                disabled={!selectedPkg}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            )}
            {step === "confirm" && !paystackDone && (
              <div className="flex-1 flex flex-col gap-2">
                {/* Pay online via Paystack */}
                <Button
                  onClick={async () => {
                    if (!member) return;
                    clearPaystackError();
                    try {
                      // Step A: obtain a server-signed renewal intent token.
                      // This binds memberId and package price server-side so the
                      // client cannot supply a different memberId or lower amount.
                      // When recurring is selected the token also embeds a plan_code
                      // so Paystack creates the subscription automatically on charge.
                      const intentRes = await fetch(`${BASE}/api/paystack/renewal-intent`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          phone: member.phone,
                          packageName: selectedPkg,
                          recurring: billingMode === "recurring",
                        }),
                      });
                      if (!intentRes.ok) {
                        const d = (await intentRes.json()) as { error?: string };
                        throw new Error(d.error ?? "Could not start payment. Please try again.");
                      }
                      const { intentToken } = (await intentRes.json()) as { intentToken: string };

                      // Step B: open Paystack popup using the token (no direct memberId/amount)
                      await paystackCheckout({
                        itemType: billingMode === "recurring" ? "subscription" : "membership",
                        itemName: selectedPkg,
                        customerEmail: member.email || `${member.phone.replace(/^0/, "233")}@deffizzygym.com`,
                        customerPhone: member.phone,
                        renewalIntentToken: intentToken,
                      });
                      setPaystackDone(true);
                      setStep("done");
                    } catch (_) { /* error shown by hook */ }
                  }}
                  disabled={paystackLoading || submitting}
                  className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs font-bold h-10 disabled:opacity-50 gap-2"
                >
                  {paystackLoading ? (
                    <><RefreshCw className="h-3.5 w-3.5 animate-spin" /> Opening payment…</>
                  ) : billingMode === "recurring" ? (
                    <><Repeat className="h-3.5 w-3.5" /> Set Up Auto-Renew — GH₵{renewPrice.toLocaleString()}</>
                  ) : (
                    <><CreditCard className="h-3.5 w-3.5" /> Pay GH₵{renewPrice.toLocaleString()} Online (Paystack)</>
                  )}
                </Button>
                {/* Fallback: submit manual request */}
                <Button
                  variant="outline"
                  onClick={() => void handleSubmit()}
                  disabled={submitting || paystackLoading}
                  className="w-full rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs h-9 disabled:opacity-50"
                >
                  {submitting ? (
                    <><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Submitting…</>
                  ) : (
                    "Pay at Front Desk Instead"
                  )}
                </Button>
              </div>
            )}
          </div>

          <p className="text-center text-[10px] font-mono text-muted-foreground/40">
            Deffizzy Gym &amp; Fitness Center · Accra, Ghana
          </p>
        </div>
      </div>
    </div>
  );
}
