/**
 * Paystack Subscriptions Panel
 *
 * Allows staff to:
 *  - View all members with active Paystack recurring subscriptions
 *  - Sync gym packages → Paystack plans
 *  - Cancel a member's subscription (backend auto-fetches the email token)
 */

import { useState, useCallback, useEffect } from "react";
import {
  RefreshCw, AlertTriangle, CheckCircle2, X, Repeat, Users,
  Calendar, CreditCard, Loader2, ChevronDown, ChevronUp, Ban,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

function getToken(): string | null { return localStorage.getItem("deffizzy_token"); }
function authHeaders(): Record<string, string> {
  const t = getToken(); return t ? { Authorization: `Bearer ${t}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };
}

interface MemberSubscription {
  id: string;
  employeeNo: string;
  name: string;
  email: string;
  phone: string;
  packageName: string;
  paystackSubscriptionCode: string;
  paystackPlanCode: string | null;
  paystackCustomerCode: string | null;
  subscriptionStatus?: string;
  nextPaymentDate?: string;
  planName?: string;
  amount?: number;
}

function statusColor(s: string | undefined): string {
  if (s === "active") return "text-green-400 border-green-500/30 bg-green-500/10";
  if (s === "cancelled" || s === "non-renewing") return "text-red-400 border-red-500/30 bg-red-500/10";
  if (s === "unknown") return "text-muted-foreground border-border bg-black/20";
  return "text-yellow-400 border-yellow-500/30 bg-yellow-500/10";
}

function fmtDate(iso: string | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" });
}

interface SyncResult {
  name: string;
  planCode: string;
}

export default function PaystackSubscriptionsPanel() {
  const [open, setOpen] = useState(false);
  const [subs, setSubs] = useState<MemberSubscription[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult[] | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<MemberSubscription | null>(null);

  const fetchSubs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE}/api/paystack/members/subscriptions`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { subscriptions: MemberSubscription[] };
      setSubs(data.subscriptions ?? []);
    } catch (err) {
      toast.error(`Failed to load subscriptions: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && subs.length === 0) void fetchSubs();
  }, [open, fetchSubs, subs.length]);

  async function handleSyncPlans() {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await fetch(`${BASE}/api/paystack/plans/sync`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = (await res.json()) as { synced?: number; plans?: SyncResult[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setSyncResult(data.plans ?? []);
      toast.success(`Synced ${data.synced ?? 0} package(s) to Paystack plans`);
    } catch (err) {
      toast.error(`Sync failed: ${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  }

  async function handleCancel(sub: MemberSubscription) {
    setCancelling(sub.paystackSubscriptionCode);
    setConfirmCancel(null);
    try {
      const res = await fetch(
        `${BASE}/api/paystack/subscriptions/${encodeURIComponent(sub.paystackSubscriptionCode)}`,
        { method: "DELETE", headers: authHeaders() },
      );
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      toast.success(`Subscription cancelled for ${sub.name}`);
      // Remove from local state immediately
      setSubs((prev) => prev.filter((s) => s.paystackSubscriptionCode !== sub.paystackSubscriptionCode));
      // Notify any open member-history-sheet so its Renewals tab refreshes without a manual reload
      window.dispatchEvent(
        new CustomEvent("deffizzy:subscription-cancelled", {
          detail: { memberId: sub.id, subscriptionCode: sub.paystackSubscriptionCode },
        }),
      );
    } catch (err) {
      toast.error(`Cancel failed: ${(err as Error).message}`);
    } finally {
      setCancelling(null);
    }
  }

  return (
    <div className="border border-border rounded-sm">
      {/* Section header */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
      >
        <div className="flex items-center gap-2">
          <Repeat className="h-3.5 w-3.5 text-primary/70" />
          <span className="uppercase tracking-widest">Recurring Subscriptions</span>
          {subs.length > 0 && (
            <span className="rounded-sm px-1.5 py-0.5 text-[9px] bg-primary/10 border border-primary/30 text-primary">
              {subs.length}
            </span>
          )}
        </div>
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="border-t border-border/50">
          {/* Toolbar */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border/50">
            <span className="text-[10px] font-mono text-muted-foreground/60">
              Members on Paystack recurring billing
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleSyncPlans()}
                disabled={syncing}
                className="font-mono text-[10px] uppercase tracking-wider border-border hover:border-primary/50 hover:text-primary gap-1.5 h-7 px-2"
              >
                {syncing
                  ? <><Loader2 className="h-3 w-3 animate-spin" /> Syncing…</>
                  : <><Repeat className="h-3 w-3" /> Sync Packages → Plans</>
                }
              </Button>
              <button
                onClick={() => void fetchSubs()}
                disabled={loading}
                className="text-muted-foreground hover:text-primary transition-colors"
                title="Refresh"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          {/* Sync result */}
          {syncResult && (
            <div className="mx-4 mt-3 border border-green-500/30 bg-green-500/10 rounded-sm p-3 text-xs font-mono">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-green-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="font-bold">{syncResult.length} plan(s) synced</span>
                </div>
                <button onClick={() => setSyncResult(null)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3 w-3" />
                </button>
              </div>
              {syncResult.length > 0 && (
                <div className="mt-2 space-y-0.5 text-muted-foreground">
                  {syncResult.map((p) => (
                    <div key={p.planCode} className="text-[10px]">
                      {p.name} → <code className="text-primary/80">{p.planCode}</code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Subscriptions table */}
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground/60">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading subscriptions…
            </div>
          ) : subs.length === 0 ? (
            <div className="py-8 text-center">
              <Users className="h-8 w-8 text-muted-foreground/20 mx-auto mb-2" />
              <p className="text-xs font-mono text-muted-foreground/50">
                No members with active recurring subscriptions.
              </p>
              <p className="text-[10px] font-mono text-muted-foreground/30 mt-1">
                Subscriptions are created when a member signs up via Paystack recurring billing.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/30">
              {subs.map((sub) => (
                <div key={sub.paystackSubscriptionCode} className="px-4 py-3 text-xs font-mono space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-foreground font-medium">{sub.name}</div>
                      <div className="text-muted-foreground/60 text-[10px] mt-0.5">
                        {sub.employeeNo} · {sub.email || sub.phone || "—"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-sm border ${statusColor(sub.subscriptionStatus)}`}>
                        {(sub.subscriptionStatus ?? "unknown").toUpperCase()}
                      </span>
                      {sub.subscriptionStatus !== "cancelled" && (
                        <button
                          onClick={() => setConfirmCancel(sub)}
                          disabled={cancelling === sub.paystackSubscriptionCode}
                          title="Cancel subscription"
                          className="text-muted-foreground hover:text-red-400 transition-colors disabled:opacity-40"
                        >
                          {cancelling === sub.paystackSubscriptionCode
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Ban className="h-3.5 w-3.5" />
                          }
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-[10px] text-muted-foreground/70">
                    <span className="flex items-center gap-1">
                      <CreditCard className="h-3 w-3" />
                      {sub.planName ?? sub.packageName ?? "—"}
                      {sub.amount != null && <> · GH₵{sub.amount.toLocaleString()}</>}
                    </span>
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Next: {fmtDate(sub.nextPaymentDate)}
                    </span>
                  </div>

                  <div className="text-[9px] text-muted-foreground/40 font-mono">
                    Code: {sub.paystackSubscriptionCode}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Cancel confirmation dialog */}
          {confirmCancel && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
              <div className="w-full max-w-sm border border-border bg-card rounded-sm p-5 space-y-4 font-mono text-xs">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-red-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-foreground text-sm">Cancel subscription?</div>
                    <div className="text-muted-foreground mt-1 leading-relaxed">
                      This will permanently cancel {confirmCancel.name}'s recurring Paystack subscription.
                      Their current membership remains valid until expiry — only future auto-renewals will stop.
                    </div>
                    <div className="mt-2 text-[10px] text-muted-foreground/60">
                      Subscription: <code className="text-primary/70">{confirmCancel.paystackSubscriptionCode}</code>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setConfirmCancel(null)}
                    className="flex-1 h-9 rounded-sm border border-border text-muted-foreground hover:text-foreground transition-colors text-xs font-mono"
                  >
                    Keep active
                  </button>
                  <button
                    onClick={() => void handleCancel(confirmCancel)}
                    className="flex-1 h-9 rounded-sm bg-red-500/20 border border-red-500/40 text-red-400 hover:bg-red-500/30 transition-colors text-xs font-mono font-bold"
                  >
                    Yes, cancel it
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
