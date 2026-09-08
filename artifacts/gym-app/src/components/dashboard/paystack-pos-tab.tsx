/**
 * Paystack Quick Sale Panel
 *
 * Allows front-desk staff to:
 *  - Charge members / walk-ins via Paystack (card / Mobile Money / bank)
 *  - Choose item type: Membership Renewal, Day Pass, Personal Training, Merchandise
 *  - Enter customer details (email required by Paystack, phone optional)
 *  - Open the Paystack popup and capture payment
 *  - See recent Paystack order history
 */

import { useState, useEffect, useCallback } from "react";
import {
  CreditCard, Smartphone, ShoppingBag, RefreshCw, CheckCircle2,
  AlertTriangle, Search, User, ChevronDown, ChevronUp, Clock,
  Zap, X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePaystackCheckout, type CheckoutResult } from "@/hooks/use-paystack-checkout";
import { loadPackages, PACKAGES, type PackageDef } from "@/lib/packages-store";
import PaystackSubscriptionsPanel from "@/components/dashboard/paystack-subscriptions-panel";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

const ITEM_TYPES = [
  { value: "membership", label: "Membership Renewal", icon: <User className="h-4 w-4" /> },
  { value: "day_pass",   label: "Day Pass",           icon: <Clock className="h-4 w-4" /> },
  { value: "pt_session", label: "Personal Training",  icon: <Zap className="h-4 w-4" /> },
  { value: "merchandise",label: "Merchandise",        icon: <ShoppingBag className="h-4 w-4" /> },
];

interface RecentOrder {
  id: string;
  reference: string;
  type: string;
  customerEmail: string;
  amount: string;
  currency: string;
  channel: string | null;
  status: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/* ── helpers ──────────────────────────────────────────────────────────────── */

function getToken(): string | null { return localStorage.getItem("deffizzy_token"); }
function authHeaders(): Record<string, string> {
  const t = getToken(); return t ? { Authorization: `Bearer ${t}` } : {};
}

function channelLabel(channel: string | null): string {
  if (!channel) return "Paystack";
  return { card: "Card", mobile_money: "MoMo", bank: "Bank", ussd: "USSD" }[channel] ?? channel;
}

function statusColor(s: string): string {
  if (s === "success") return "text-green-400 border-green-500/30 bg-green-500/10";
  if (s === "failed")  return "text-red-400 border-red-500/30 bg-red-500/10";
  return "text-yellow-400 border-yellow-500/30 bg-yellow-500/10";
}

/* ── component ────────────────────────────────────────────────────────────── */

export default function PaystackPosTab() {
  const [itemType, setItemType]           = useState("membership");
  const [itemName, setItemName]           = useState("");
  const [amount, setAmount]               = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [memberId, setMemberId]           = useState("");
  const [packageName, setPackageName]     = useState("");

  const [packages, setPackages]           = useState<PackageDef[]>([]);
  const [pkgLoading, setPkgLoading]       = useState(false);

  const [success, setSuccess]             = useState<CheckoutResult | null>(null);
  const [recentOrders, setRecentOrders]   = useState<RecentOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [showOrders, setShowOrders]       = useState(true);
  const [configured, setConfigured]       = useState<boolean | null>(null);

  const { checkout, loading, error, clearError } = usePaystackCheckout();

  /* ── Check Paystack config on mount ─────────────────────────────────────── */
  useEffect(() => {
    fetch(`${BASE}/api/paystack/plans`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => setConfigured(d.configured ?? false))
      .catch(() => setConfigured(false));
  }, []);

  /* ── Load packages for membership/day_pass selection ────────────────────── */
  useEffect(() => {
    if (itemType !== "membership" && itemType !== "day_pass") return;
    setPkgLoading(true);
    loadPackages().then(() => {
      setPackages(PACKAGES.filter((p: PackageDef) =>
        itemType === "membership" ? p.packageType !== "walkin" : p.packageType === "walkin",
      ));
    }).catch(() => {}).finally(() => setPkgLoading(false));
  }, [itemType]);

  /* ── Fetch recent Paystack orders ────────────────────────────────────────── */
  const fetchOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await fetch(`${BASE}/api/paystack/orders?limit=20`, { headers: authHeaders() });
      if (res.ok) {
        const data = (await res.json()) as { orders: RecentOrder[] };
        setRecentOrders(data.orders ?? []);
      }
    } catch (_) { /* non-critical */ } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => { void fetchOrders(); }, [fetchOrders]);

  /* ── Auto-fill amount when package is selected ───────────────────────────── */
  useEffect(() => {
    if (!packageName) return;
    const pkg = packages.find((p) => p.name === packageName);
    if (pkg) {
      setItemName(pkg.name);
      setAmount(String(pkg.renewalPrice ?? pkg.price));
    }
  }, [packageName, packages]);

  /* ── Checkout handler ────────────────────────────────────────────────────── */
  async function handleCharge() {
    setSuccess(null);
    clearError();
    try {
      const result = await checkout({
        itemType,
        itemName: itemName || (ITEM_TYPES.find((t) => t.value === itemType)?.label ?? itemType),
        amount: Number(amount),
        customerEmail,
        customerPhone,
        memberId: memberId || undefined,
        packageName: packageName || undefined,
      });
      setSuccess(result);
      void fetchOrders();
      // Reset form
      setCustomerEmail(""); setCustomerPhone(""); setMemberId(""); setAmount(""); setItemName("");
    } catch (_) { /* error shown from hook */ }
  }

  const canCharge =
    Number(amount) > 0 &&
    customerEmail.includes("@") &&
    !loading;

  /* ── Render ──────────────────────────────────────────────────────────────── */
  return (
    <div className="max-w-3xl mx-auto space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div>
        <h1 className="font-display font-bold text-xl text-foreground tracking-tight">
          Quick Sale — Paystack
        </h1>
        <p className="text-xs font-mono text-muted-foreground mt-1">
          Charge members or walk-ins via card, Mobile Money, or bank transfer.
        </p>
      </div>

      {/* Not-configured banner */}
      {configured === false && (
        <div className="border border-yellow-500/30 bg-yellow-500/10 rounded-sm p-4 flex items-start gap-3 text-xs font-mono">
          <AlertTriangle className="h-4 w-4 text-yellow-400 flex-shrink-0 mt-0.5" />
          <div className="text-yellow-300 leading-relaxed">
            <span className="font-bold">Paystack is not configured.</span> Ask your system administrator to add{" "}
            <code className="bg-yellow-900/30 px-1 rounded">PAYSTACK_SECRET_KEY</code> and{" "}
            <code className="bg-yellow-900/30 px-1 rounded">PAYSTACK_PUBLIC_KEY</code> to the server environment secrets.
          </div>
        </div>
      )}

      {/* Success toast */}
      {success && (
        <div className="border border-green-500/30 bg-green-500/10 rounded-sm p-4 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-green-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 text-xs font-mono">
            <div className="text-green-300 font-bold">Payment successful!</div>
            <div className="text-muted-foreground mt-1">
              GH₵{success.amount.toLocaleString()} · {channelLabel(success.channel)} · ref: {success.reference}
            </div>
            <div className="text-muted-foreground mt-0.5">
              SMS confirmation sent to customer.
            </div>
          </div>
          <button onClick={() => setSuccess(null)} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-start gap-2 text-xs font-mono text-destructive">
          <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
          <button onClick={clearError} className="hover:text-foreground transition-colors">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* ── Charge form ───────────────────────────────────────────────────── */}
      <div className="border border-border rounded-sm divide-y divide-border/50">
        {/* Item type selector */}
        <div className="p-4 space-y-3">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Item Type
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ITEM_TYPES.map((t) => (
              <button
                key={t.value}
                onClick={() => { setItemType(t.value); setPackageName(""); setItemName(""); setAmount(""); }}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-sm border text-xs font-mono transition-all ${
                  itemType === t.value
                    ? "border-primary/60 bg-primary/5 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/30 hover:text-foreground"
                }`}
              >
                {t.icon}
                <span className="text-center leading-tight">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Package picker (membership / day pass) */}
        {(itemType === "membership" || itemType === "day_pass") && (
          <div className="p-4 space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Package
            </div>
            {pkgLoading ? (
              <div className="text-xs font-mono text-muted-foreground flex items-center gap-2">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading packages…
              </div>
            ) : (
              <select
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                className="w-full h-9 rounded-sm border border-border bg-background font-mono text-xs text-foreground px-3 focus:outline-none focus:border-primary/60"
              >
                <option value="">— Select package —</option>
                {packages.map((p) => (
                   <option key={p.name} value={p.name} disabled={p.frozen}>
                     {p.name}{p.frozen ? " — PENDING" : ` — GH₵${(p.renewalPrice ?? p.price).toLocaleString()}`}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Amount + item name */}
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Amount (GH₵) <span className="text-destructive">*</span>
            </label>
            <input
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 150"
              className="w-full h-9 rounded-sm border border-border bg-background font-mono text-sm text-foreground px-3 focus:outline-none focus:border-primary/60 placeholder:text-muted-foreground/50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Description
            </label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={ITEM_TYPES.find((t) => t.value === itemType)?.label ?? "Item"}
              className="w-full h-9 rounded-sm border border-border bg-background font-mono text-xs text-foreground px-3 focus:outline-none focus:border-primary/60 placeholder:text-muted-foreground/50"
            />
          </div>
        </div>

        {/* Customer details */}
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Customer Email <span className="text-destructive">*</span>
            </label>
            <input
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="customer@email.com"
              className="w-full h-9 rounded-sm border border-border bg-background font-mono text-xs text-foreground px-3 focus:outline-none focus:border-primary/60 placeholder:text-muted-foreground/50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Phone (for SMS)
            </label>
            <input
              type="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="0241234567"
              className="w-full h-9 rounded-sm border border-border bg-background font-mono text-xs text-foreground px-3 focus:outline-none focus:border-primary/60 placeholder:text-muted-foreground/50"
            />
          </div>
        </div>

        {/* Optional member ID (links payment to member record) */}
        <div className="p-4 space-y-1.5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Member ID (optional — links payment to member record)
          </label>
          <input
            type="text"
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
            placeholder="e.g. DFZZY-001"
            className="w-full h-9 rounded-sm border border-border bg-background font-mono text-xs text-foreground px-3 focus:outline-none focus:border-primary/60 placeholder:text-muted-foreground/50"
          />
        </div>

        {/* Submit */}
        <div className="p-4">
          <Button
            onClick={() => void handleCharge()}
            disabled={!canCharge || configured === false}
            className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-sm font-bold h-11 disabled:opacity-40 gap-2"
          >
            {loading ? (
              <><RefreshCw className="h-4 w-4 animate-spin" /> Opening payment…</>
            ) : (
              <><CreditCard className="h-4 w-4" /> Charge GH₵{Number(amount || 0).toLocaleString()} via Paystack</>
            )}
          </Button>
          <p className="text-center text-[10px] font-mono text-muted-foreground/50 mt-2">
            Supports card · Mobile Money · bank transfer · USSD
          </p>
        </div>
      </div>

      {/* ── Recent orders ─────────────────────────────────────────────────── */}
      <div className="border border-border rounded-sm">
        <button
          onClick={() => setShowOrders((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
        >
          <span className="uppercase tracking-widest">Recent Paystack Orders</span>
          {showOrders ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {showOrders && (
          <div className="border-t border-border/50">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border/50">
              <span className="text-[10px] font-mono text-muted-foreground/60">
                {recentOrders.length} orders
              </span>
              <button
                onClick={() => void fetchOrders()}
                className="text-muted-foreground hover:text-primary transition-colors"
                title="Refresh"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${ordersLoading ? "animate-spin" : ""}`} />
              </button>
            </div>

            {recentOrders.length === 0 ? (
              <div className="py-8 text-center text-xs font-mono text-muted-foreground/50">
                No Paystack orders yet.
              </div>
            ) : (
              <div className="divide-y divide-border/30">
                {recentOrders.map((order) => {
                  const meta = order.metadata ?? {};
                  const label = (meta.itemName as string) ?? order.type;
                  return (
                    <div key={order.id} className="flex items-center gap-3 px-4 py-3 text-xs font-mono">
                      <div className="flex-1 min-w-0">
                        <div className="text-foreground font-medium truncate">{label}</div>
                        <div className="text-muted-foreground/60 text-[10px] mt-0.5 truncate">
                          {order.customerEmail} · {channelLabel(order.channel)} · {order.reference}
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 space-y-1">
                        <div className="text-foreground font-bold">
                          GH₵{Number(order.amount).toLocaleString()}
                        </div>
                        <div className={`text-[9px] px-1.5 py-0.5 rounded-sm border ${statusColor(order.status)}`}>
                          {order.status.toUpperCase()}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Recurring Subscriptions ───────────────────────────────────────── */}
      <PaystackSubscriptionsPanel />

      {/* Supported channels info */}
      <div className="flex flex-wrap gap-3 text-[10px] font-mono text-muted-foreground/50">
        <span className="flex items-center gap-1.5"><CreditCard className="h-3 w-3" /> Card</span>
        <span className="flex items-center gap-1.5"><Smartphone className="h-3 w-3" /> MTN MoMo · AirtelTigo Money · Vodafone Cash</span>
        <span className="flex items-center gap-1.5"><ShoppingBag className="h-3 w-3" /> Bank Transfer · USSD</span>
      </div>
    </div>
  );
}
