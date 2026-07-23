import { useState, useEffect } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  UserCheck,
  Download,
  TrendingUp,
  Calendar,
  Clock,
  Activity,
  LogIn,
  LogOut,
  RefreshCw,
  Banknote,
  Package,
  CreditCard,
  ClipboardList,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  ChevronDown,
  Repeat,
} from "lucide-react";
import { toast } from "sonner";

/* ── Public types ────────────────────────────────────────────────────────── */

export interface HistoryTarget {
  employeeNo: string;
  name: string;
  id?: string;
}

/* ── Private interfaces ──────────────────────────────────────────────────── */

interface AttendanceRecord {
  id: string;
  timestamp: string;
  employeeNo: string;
  name: string;
  direction: string;
  deviceName?: string;
  credentialType?: string;
  membershipStatus?: string;
}

interface RenewalEntry {
  date: string;
  oldEndDate: string;
  newEndDate: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
  approvedBy?: string;
}

interface Transaction {
  id: string;
  type: "enrollment" | "renewal";
  date: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
  registrationFeeCharged?: number;
  oldEndDate?: string;
  newEndDate?: string;
  startDate?: string;
  endDate?: string;
  approvedBy?: string;
}

interface ApplicationRecord {
  id: string;
  status: "pending" | "approved" | "declined";
  submittedAt: string;
  updatedAt?: string;
  name: string;
  phone: string;
  packagePreference: string;
  paymentAmount?: number;
  paymentMethod?: string;
  paymentRef?: string;
  startDate?: string;
  endDate?: string;
  employeeNo?: string;
  approvedBy?: string;
}

/* ── Constants ───────────────────────────────────────────────────────────── */

const PM_LABEL: Record<string, string> = {
  cash: "Cash",
  momo: "Mobile Money",
  card: "Card",
  bank: "Bank Transfer",
};

const EMPTY_APPROVE_FORM = {
  paymentMethod: "cash",
  paymentAmount: "",
  paymentRef: "",
  registrationFeeCharged: "",
};

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function fmtDate(iso: string | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function fmtDateTime(iso: string | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return (
    d.toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" }) +
    " · " +
    d.toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" })
  );
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("deffizzy_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/* ── Component ───────────────────────────────────────────────────────────── */

export function MemberHistorySheet({
  target,
  open,
  onClose,
}: {
  target: HistoryTarget | null;
  open: boolean;
  onClose: () => void;
}) {
  type Tab = "attendance" | "renewals" | "transactions" | "approvals";
  const [tab, setTab] = useState<Tab>("attendance");

  /* ── Attendance state */
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  /* ── Renewals state */
  const [renewals, setRenewals] = useState<RenewalEntry[]>([]);
  const [renewLoading, setRenewLoading] = useState(false);
  /** Bumped whenever a subscription cancel fires nearby — forces the renewals fetch to re-run */
  const [renewRefreshKey, setRenewRefreshKey] = useState(0);
  const [memberPaystackInfo, setMemberPaystackInfo] = useState<{
    paystackSubscriptionCode?: string | null;
    paystackPlanCode?: string | null;
    paystackCustomerCode?: string | null;
  } | null>(null);

  /* ── Transactions state */
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [txTotal, setTxTotal] = useState(0);
  const [txPage, setTxPage] = useState(1);
  const [txLoadingMore, setTxLoadingMore] = useState(false);

  /* ── Approvals state */
  const [approvals, setApprovals] = useState<ApplicationRecord[]>([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approveForm, setApproveForm] = useState({ ...EMPTY_APPROVE_FORM });

  /* ── Fetch: attendance (always on open) */
  useEffect(() => {
    if (!open || !target) return;
    setLoading(true);
    setHistory([]);
    fetch(`/api/attendance/member/${encodeURIComponent(target.employeeNo)}`)
      .then((r) => r.json())
      .then((d: { records?: AttendanceRecord[] }) => setHistory(d.records ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, target?.employeeNo]);

  /* ── Listen for subscription cancellations fired by the subscriptions panel */
  useEffect(() => {
    if (!open || !target) return;
    const handler = (e: Event) => {
      const { memberId } = (e as CustomEvent<{ memberId: string }>).detail;
      if (memberId !== (target.id ?? target.employeeNo)) return;
      // Clear the subscription badge immediately so the UI responds at once
      setMemberPaystackInfo((prev) =>
        prev ? { ...prev, paystackSubscriptionCode: null } : prev,
      );
      // Bump the key so the renewals effect re-runs and fetches fresh data
      setRenewRefreshKey((k) => k + 1);
    };
    window.addEventListener("deffizzy:subscription-cancelled", handler);
    return () => window.removeEventListener("deffizzy:subscription-cancelled", handler);
  }, [open, target]);

  /* ── Fetch: renewals (lazy — only when tab selected, or refreshed by cancel event) */
  useEffect(() => {
    if (!open || !target || tab !== "renewals") return;
    const id = target.id ?? target.employeeNo;
    setRenewLoading(true);
    setRenewals([]);
    fetch(`/api/members/${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((d: { member?: { renewalHistory?: RenewalEntry[]; paystackSubscriptionCode?: string | null; paystackPlanCode?: string | null; paystackCustomerCode?: string | null } }) => {
        setRenewals(d.member?.renewalHistory ?? []);
        if (d.member) {
          setMemberPaystackInfo({
            paystackSubscriptionCode: d.member.paystackSubscriptionCode,
            paystackPlanCode: d.member.paystackPlanCode,
            paystackCustomerCode: d.member.paystackCustomerCode,
          });
        }
      })
      .catch(() => {})
      .finally(() => setRenewLoading(false));
  // renewRefreshKey is intentionally included: bumped by the cancel event listener above
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.id, target?.employeeNo, tab, renewRefreshKey]);

  /* ── Fetch: transactions (lazy) */
  useEffect(() => {
    if (!open || !target || tab !== "transactions") return;
    const id = target.id ?? target.employeeNo;
    setTxLoading(true);
    setTransactions([]);
    setTxPage(1);
    fetch(`/api/members/${encodeURIComponent(id)}/transactions?page=1&limit=10`)
      .then((r) => r.json())
      .then((d: { transactions?: Transaction[]; total?: number }) => {
        setTransactions(d.transactions ?? []);
        setTxTotal(d.total ?? 0);
      })
      .catch(() => {})
      .finally(() => setTxLoading(false));
  }, [open, target?.id, target?.employeeNo, tab]);

  /* ── Fetch: approvals (lazy, requires auth) */
  useEffect(() => {
    if (!open || !target || tab !== "approvals") return;
    const id = target.id ?? target.employeeNo;
    setApprovalsLoading(true);
    setApprovals([]);
    fetch(`/api/members/${encodeURIComponent(id)}/approvals`, {
      headers: authHeaders(),
    })
      .then((r) => r.json())
      .then((d: { applications?: ApplicationRecord[] }) =>
        setApprovals(d.applications ?? []),
      )
      .catch(() => {})
      .finally(() => setApprovalsLoading(false));
  }, [open, target?.id, target?.employeeNo, tab]);

  /* ── Reset when sheet opens */
  useEffect(() => {
    if (open) {
      setTab("attendance");
      setApprovingId(null);
      setApproveForm({ ...EMPTY_APPROVE_FORM });
      setMemberPaystackInfo(null);
    }
  }, [open]);

  const name = target?.name || target?.employeeNo || "Member";

  /* ── Attendance: CSV export */
  function downloadCSV() {
    if (history.length === 0) return;
    const header =
      "timestamp,employeeNo,name,direction,deviceName,credentialType,membershipStatus\n";
    const rows = history
      .map(
        (r) =>
          `${r.timestamp},${r.employeeNo},"${(r.name || "").replace(/"/g, "")}",${r.direction},"${(r.deviceName || "").replace(/"/g, "")}",${r.credentialType || ""},${r.membershipStatus || ""}`,
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-${target?.employeeNo || "member"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV downloaded", { duration: 3000 });
  }

  /* ── Attendance: stats */
  const total = history.length;
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisWeek = history.filter((r) => new Date(r.timestamp) >= startOfWeek).length;
  const thisMonth = history.filter(
    (r) => new Date(r.timestamp) >= startOfMonth,
  ).length;
  const lastSeen = history[0]?.timestamp ?? null;
  const byHour = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    count: history.filter(
      (r) => r.direction === "entry" && new Date(r.timestamp).getHours() === h,
    ).length,
  }));
  const maxHourCount = Math.max(...byHour.map((b) => b.count), 1);
  const peakHour = byHour.reduce((a, b) => (b.count > a.count ? b : a), byHour[0]);

  /* ── Transactions: load more */
  async function loadMoreTransactions() {
    if (!target || txLoadingMore) return;
    const id = target.id ?? target.employeeNo;
    const nextPage = txPage + 1;
    setTxLoadingMore(true);
    try {
      const r = await fetch(
        `/api/members/${encodeURIComponent(id)}/transactions?page=${nextPage}&limit=10`,
      );
      const d = (await r.json()) as { transactions?: Transaction[]; total?: number };
      setTransactions((prev) => [...prev, ...(d.transactions ?? [])]);
      setTxTotal(d.total ?? txTotal);
      setTxPage(nextPage);
    } catch {
      /* silent */
    } finally {
      setTxLoadingMore(false);
    }
  }

  /* ── Approvals: decline */
  async function handleDecline(appId: string) {
    setActionLoading(appId);
    try {
      const r = await fetch(`/api/applications/${appId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!r.ok) throw new Error("Request failed");
      setApprovals((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status: "declined" as const } : a)),
      );
      toast.success("Application declined");
    } catch {
      toast.error("Failed to decline application");
    } finally {
      setActionLoading(null);
    }
  }

  /* ── Approvals: approve */
  async function handleApprove(app: ApplicationRecord) {
    setActionLoading(app.id);
    try {
      const r = await fetch(`/api/applications/${app.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          paymentMethod: approveForm.paymentMethod || "cash",
          paymentAmount: approveForm.paymentAmount ? Number(approveForm.paymentAmount) : 0,
          paymentRef: approveForm.paymentRef || "",
          ...(approveForm.registrationFeeCharged
            ? { registrationFeeCharged: Number(approveForm.registrationFeeCharged) }
            : {}),
        }),
      });
      if (!r.ok) {
        const d = (await r.json()) as { error?: string };
        throw new Error(d.error ?? "Request failed");
      }
      const d = (await r.json()) as { member?: { employeeNo?: string } };
      setApprovals((prev) =>
        prev.map((a) =>
          a.id === app.id
            ? { ...a, status: "approved" as const, employeeNo: d.member?.employeeNo }
            : a,
        ),
      );
      setApprovingId(null);
      setApproveForm({ ...EMPTY_APPROVE_FORM });
      toast.success(
        `Approved — Member No: ${d.member?.employeeNo ?? "assigned"}`,
      );
    } catch (e) {
      toast.error((e as Error).message || "Failed to approve application");
    } finally {
      setActionLoading(null);
    }
  }

  /* ── Tab config ────────────────────────────────────────────────────────── */
  const TABS: { key: Tab; label: string; Icon: React.ElementType; badge?: number }[] = [
    { key: "attendance",   label: "Attendance",    Icon: Activity },
    { key: "renewals",     label: "Renewals",      Icon: RefreshCw,    badge: renewals.length || undefined },
    { key: "transactions", label: "Transactions",  Icon: CreditCard,   badge: txTotal || undefined },
    { key: "approvals",    label: "Approvals",     Icon: ClipboardList, badge: approvals.filter(a => a.status === "pending").length || undefined },
  ];

  const pendingCount = approvals.filter((a) => a.status === "pending").length;

  /* ════════════════════════════════════════════════════════════════════════
     RENDER
  ════════════════════════════════════════════════════════════════════════ */
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg bg-card border-border p-0 flex flex-col"
      >
        {/* ── Header ──────────────────────────────────────────────────── */}
        <SheetHeader className="px-6 pt-6 pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-sm bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
              <UserCheck className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <SheetTitle className="font-display font-bold text-white tracking-wide">
                {name}
              </SheetTitle>
              <SheetDescription className="font-mono text-xs text-muted-foreground">
                {target?.employeeNo} · Member History
              </SheetDescription>
            </div>
            {tab === "attendance" && (
              <Button
                variant="outline"
                size="sm"
                onClick={downloadCSV}
                disabled={loading || history.length === 0}
                title="Export CSV"
                className="flex-shrink-0 font-mono text-[10px] uppercase tracking-wider border-border hover:border-primary/50 hover:text-primary gap-1.5 h-8 px-3"
              >
                <Download className="h-3.5 w-3.5" />
                Export
              </Button>
            )}
          </div>

          {/* Tab switcher */}
          <div className="flex items-center gap-1 mt-3 pt-3 border-t border-border/50 flex-wrap">
            {TABS.map(({ key, label, Icon, badge }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-mono text-xs font-bold transition-all ${
                  tab === key
                    ? "bg-primary/10 border border-primary/30 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {badge != null && badge > 0 && (
                  <span
                    className={`rounded-sm px-1 text-[9px] ${
                      key === "approvals" && pendingCount > 0
                        ? "bg-amber-500/20 border border-amber-500/40 text-amber-400"
                        : "bg-primary/20 border border-primary/40 text-primary"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </SheetHeader>

        <ScrollArea className="flex-1">

          {/* ══ ATTENDANCE TAB ══════════════════════════════════════════════ */}
          {tab === "attendance" && (
            <div className="p-6 space-y-6">
              {/* Stats */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Total Visits", value: loading ? "—" : total, Icon: TrendingUp },
                  { label: "This Month",   value: loading ? "—" : thisMonth, Icon: Calendar },
                  { label: "This Week",    value: loading ? "—" : thisWeek,  Icon: Clock },
                  {
                    label: "Last Seen",
                    value: lastSeen
                      ? new Date(lastSeen).toLocaleDateString([], { month: "short", day: "numeric" })
                      : "—",
                    Icon: Activity,
                  },
                ].map(({ label, value, Icon }) => (
                  <div key={label} className="border border-border bg-black/40 rounded-sm p-3 space-y-1">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Icon className="h-3 w-3" />
                      <span className="font-mono text-[10px] uppercase tracking-wider">{label}</span>
                    </div>
                    <div className="text-2xl font-display font-bold text-primary">{value}</div>
                  </div>
                ))}
              </div>

              {/* Hourly bar chart */}
              {!loading && total > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Visits by Hour
                    </span>
                    {peakHour.count > 0 && (
                      <span className="font-mono text-[10px] text-primary">
                        Peak {peakHour.hour.toString().padStart(2, "0")}:00
                      </span>
                    )}
                  </div>
                  <div className="flex items-end gap-px h-12">
                    {byHour.map(({ hour, count }) => (
                      <div
                        key={hour}
                        title={`${hour.toString().padStart(2, "0")}:00 — ${count}`}
                        className="flex-1 rounded-sm transition-colors hover:opacity-80"
                        style={{
                          height: count > 0 ? `${Math.max(8, (count / maxHourCount) * 48)}px` : "2px",
                          opacity: count > 0 ? 1 : 0.3,
                          backgroundColor:
                            count === peakHour.count && count > 0
                              ? "hsl(var(--primary) / 0.8)"
                              : "hsl(var(--primary) / 0.2)",
                        }}
                      />
                    ))}
                  </div>
                  <div className="flex justify-between font-mono text-[9px] text-muted-foreground/50">
                    <span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span>
                  </div>
                </div>
              )}

              {/* Timeline */}
              <div className="space-y-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Recent Visits
                </span>
                {loading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Skeleton key={i} className="h-12 w-full rounded-sm" />
                    ))}
                  </div>
                ) : history.length === 0 ? (
                  <div className="text-center font-mono text-xs text-muted-foreground py-8 border border-dashed border-border rounded-sm">
                    No attendance records found
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {history.slice(0, 50).map((r) => {
                      const isEntry  = r.direction === "entry";
                      const isExpired = r.membershipStatus === "expired";
                      const dt = new Date(r.timestamp);
                      return (
                        <div
                          key={r.id}
                          className="flex items-center gap-3 border border-border bg-black/30 rounded-sm px-3 py-2"
                        >
                          <div
                            className={`w-7 h-7 rounded-sm flex items-center justify-center flex-shrink-0 ${
                              isExpired
                                ? "bg-destructive/10 border border-destructive/30"
                                : isEntry
                                  ? "bg-primary/10 border border-primary/30"
                                  : "bg-muted/20 border border-border"
                            }`}
                          >
                            {isEntry ? (
                              <LogIn className={`h-3.5 w-3.5 ${isExpired ? "text-destructive" : "text-primary"}`} />
                            ) : (
                              <LogOut className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-mono text-xs text-white">
                              {dt.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                            </div>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              {r.deviceName ? ` · ${r.deviceName}` : ""}
                            </div>
                          </div>
                          <div className="flex-shrink-0 flex items-center gap-1.5">
                            {isExpired && (
                              <Badge variant="outline" className="text-[9px] border-destructive/50 text-destructive bg-destructive/10 px-1 py-0">
                                EXPIRED
                              </Badge>
                            )}
                            <Badge
                              variant="outline"
                              className={`text-[9px] px-1 py-0 ${
                                isEntry
                                  ? "border-primary/40 text-primary bg-primary/5"
                                  : "border-border text-muted-foreground"
                              }`}
                            >
                              {isEntry ? "IN" : "OUT"}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                    {history.length > 50 && (
                      <p className="text-center font-mono text-[10px] text-muted-foreground py-2">
                        Showing 50 of {history.length} records
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══ RENEWALS TAB ════════════════════════════════════════════════ */}
          {tab === "renewals" && (
            <div className="p-6 space-y-4">
              {/* Paystack subscription card (shown when member has a recurring sub) */}
              {memberPaystackInfo?.paystackSubscriptionCode && (
                <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 space-y-2 text-xs font-mono">
                  <div className="flex items-center gap-2 text-primary font-bold">
                    <Repeat className="h-3.5 w-3.5" />
                    Paystack Recurring Subscription
                  </div>
                  <div className="grid grid-cols-1 gap-1 text-[10px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground/60 w-20 flex-shrink-0">Sub Code</span>
                      <code className="text-primary/80 truncate">{memberPaystackInfo.paystackSubscriptionCode}</code>
                    </div>
                    {memberPaystackInfo.paystackPlanCode && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground/60 w-20 flex-shrink-0">Plan Code</span>
                        <code className="text-primary/80 truncate">{memberPaystackInfo.paystackPlanCode}</code>
                      </div>
                    )}
                    {memberPaystackInfo.paystackCustomerCode && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground/60 w-20 flex-shrink-0">Customer</span>
                        <code className="text-primary/80 truncate">{memberPaystackInfo.paystackCustomerCode}</code>
                      </div>
                    )}
                  </div>
                  <div className="text-[9px] text-muted-foreground/40">
                    To cancel this subscription, use the Paystack Recurring Subscriptions panel in the Quick Sale tab.
                  </div>
                </div>
              )}

              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Renewal History · {renewals.length} {renewals.length === 1 ? "entry" : "entries"}
              </div>
              {renewLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-28 w-full rounded-sm" />
                  ))}
                </div>
              ) : renewals.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-4 border border-dashed border-border rounded-sm bg-background/30">
                  <RefreshCw className="h-8 w-8 text-muted-foreground/20" />
                  <div className="text-center">
                    <div className="font-mono text-sm text-muted-foreground">No renewals yet</div>
                    <div className="font-mono text-xs text-muted-foreground/50 mt-1">
                      Renewal history will appear here after the first renewal
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {[...renewals].reverse().map((r, i) => {
                    const renewedOn = new Date(r.date);
                    const isFirst = i === 0;
                    return (
                      <div
                        key={i}
                        className={`border rounded-sm p-4 space-y-3 ${isFirst ? "border-primary/30 bg-primary/5" : "border-border bg-black/20"}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className={`w-7 h-7 rounded-sm flex items-center justify-center flex-shrink-0 ${isFirst ? "bg-primary/10 border border-primary/30" : "bg-border/50 border border-border"}`}>
                              <RefreshCw className={`h-3.5 w-3.5 ${isFirst ? "text-primary" : "text-muted-foreground"}`} />
                            </div>
                            <div>
                              <div className="font-mono text-xs font-bold text-foreground">
                                {renewedOn.toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}
                              </div>
                              <div className="font-mono text-[9px] text-muted-foreground">
                                {renewedOn.toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" })}
                              </div>
                              {r.approvedBy && (
                                <div className="font-mono text-[9px] text-primary/70 mt-0.5">
                                  by {r.approvedBy}
                                </div>
                              )}
                            </div>
                          </div>
                          {isFirst && (
                            <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm bg-primary/10 border border-primary/30 text-primary">
                              LATEST
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <Package className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-muted-foreground">Package:</span>
                          <span className="font-bold text-foreground">{r.packageName || "—"}</span>
                        </div>
                        <div className="border border-border/60 rounded-sm bg-background/50 p-3 grid grid-cols-2 gap-3 text-[10px] font-mono">
                          <div>
                            <div className="text-muted-foreground uppercase tracking-wider mb-1">Previous Expiry</div>
                            <div className="text-destructive/80 font-bold">{fmtDate(r.oldEndDate)}</div>
                          </div>
                          <div>
                            <div className="text-muted-foreground uppercase tracking-wider mb-1">New Expiry</div>
                            <div className="text-primary font-bold">{fmtDate(r.newEndDate)}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-xs font-mono">
                          <Banknote className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className={`font-bold ${isFirst ? "text-primary" : "text-foreground"}`}>
                            GH₵{(r.paymentAmount || 0).toLocaleString()}
                          </span>
                          <span className="text-muted-foreground">·</span>
                          <span className="text-muted-foreground">{PM_LABEL[r.paymentMethod] ?? (r.paymentMethod || "—")}</span>
                          {r.paymentRef && (
                            <>
                              <span className="text-muted-foreground">·</span>
                              <span className="text-muted-foreground/70 truncate">{r.paymentRef}</span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ══ TRANSACTIONS TAB ════════════════════════════════════════════ */}
          {tab === "transactions" && (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Payment Timeline · {txTotal} {txTotal === 1 ? "entry" : "entries"}
                </div>
                <span className="font-mono text-[10px] text-muted-foreground/50">newest first</span>
              </div>

              {txLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-24 w-full rounded-sm" />
                  ))}
                </div>
              ) : transactions.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-4 border border-dashed border-border rounded-sm bg-background/30">
                  <CreditCard className="h-8 w-8 text-muted-foreground/20" />
                  <div className="font-mono text-sm text-muted-foreground">No transactions found</div>
                </div>
              ) : (
                <div className="space-y-3">
                  {transactions.map((tx, i) => {
                    const isEnrollment = tx.type === "enrollment";
                    const isFirst = i === 0;
                    return (
                      <div
                        key={tx.id}
                        className={`border rounded-sm p-4 space-y-3 ${
                          isFirst
                            ? isEnrollment
                              ? "border-emerald-500/30 bg-emerald-500/5"
                              : "border-primary/30 bg-primary/5"
                            : "border-border bg-black/20"
                        }`}
                      >
                        {/* Header row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-sm flex items-center justify-center flex-shrink-0 ${
                                isEnrollment
                                  ? "bg-emerald-500/10 border border-emerald-500/30"
                                  : "bg-primary/10 border border-primary/30"
                              }`}
                            >
                              {isEnrollment ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5 text-primary" />
                              )}
                            </div>
                            <div>
                              <div className="font-mono text-xs font-bold text-foreground">
                                {fmtDate(tx.date)}
                              </div>
                              <div className="font-mono text-[9px] text-muted-foreground">
                                {new Date(tx.date).toLocaleTimeString("en-GH", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </div>
                              {tx.approvedBy && (
                                <div className={`font-mono text-[9px] mt-0.5 ${isEnrollment ? "text-emerald-400/70" : "text-primary/70"}`}>
                                  by {tx.approvedBy}
                                </div>
                              )}
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm ${
                              isEnrollment
                                ? "bg-emerald-500/10 border border-emerald-500/30 text-emerald-400"
                                : "bg-primary/10 border border-primary/30 text-primary"
                            }`}
                          >
                            {isEnrollment ? "ENROLLMENT" : "RENEWAL"}
                          </span>
                        </div>

                        {/* Package */}
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <Package className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-muted-foreground">Package:</span>
                          <span className="font-bold text-foreground">{tx.packageName || "—"}</span>
                        </div>

                        {/* Validity span for renewals */}
                        {!isEnrollment && (tx.oldEndDate || tx.newEndDate) && (
                          <div className="border border-border/60 rounded-sm bg-background/50 p-3 grid grid-cols-2 gap-3 text-[10px] font-mono">
                            <div>
                              <div className="text-muted-foreground uppercase tracking-wider mb-1">Previous Expiry</div>
                              <div className="text-destructive/80 font-bold">{fmtDate(tx.oldEndDate)}</div>
                            </div>
                            <div>
                              <div className="text-muted-foreground uppercase tracking-wider mb-1">New Expiry</div>
                              <div className="text-primary font-bold">{fmtDate(tx.newEndDate)}</div>
                            </div>
                          </div>
                        )}

                        {/* Validity span for enrollment */}
                        {isEnrollment && (tx.startDate || tx.endDate) && (
                          <div className="border border-border/60 rounded-sm bg-background/50 p-3 grid grid-cols-2 gap-3 text-[10px] font-mono">
                            <div>
                              <div className="text-muted-foreground uppercase tracking-wider mb-1">Start Date</div>
                              <div className="text-foreground font-bold">{fmtDate(tx.startDate)}</div>
                            </div>
                            <div>
                              <div className="text-muted-foreground uppercase tracking-wider mb-1">Expiry</div>
                              <div className="text-primary font-bold">{fmtDate(tx.endDate)}</div>
                            </div>
                          </div>
                        )}

                        {/* Payment row */}
                        <div className="flex items-center gap-3 text-xs font-mono flex-wrap">
                          <Banknote className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className={`font-bold ${isEnrollment ? "text-emerald-400" : "text-primary"}`}>
                            GH₵{(tx.paymentAmount || 0).toLocaleString()}
                          </span>
                          {tx.registrationFeeCharged != null && tx.registrationFeeCharged > 0 && (
                            <span className="text-muted-foreground text-[10px]">
                              + GH₵{tx.registrationFeeCharged.toLocaleString()} reg
                            </span>
                          )}
                          <span className="text-muted-foreground">·</span>
                          <span className="text-muted-foreground">
                            {PM_LABEL[tx.paymentMethod] ?? (tx.paymentMethod || "—")}
                          </span>
                          {tx.paymentRef && (
                            <>
                              <span className="text-muted-foreground">·</span>
                              <span className="text-muted-foreground/70 truncate">{tx.paymentRef}</span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Load more */}
                  {transactions.length < txTotal && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={loadMoreTransactions}
                      disabled={txLoadingMore}
                      className="w-full rounded-none font-mono text-xs border-border text-muted-foreground hover:text-primary hover:border-primary/50"
                    >
                      {txLoadingMore ? (
                        <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                      ) : (
                        <ChevronDown className="h-3 w-3 mr-2" />
                      )}
                      Load more · {txTotal - transactions.length} remaining
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ══ APPROVALS TAB ═══════════════════════════════════════════════ */}
          {tab === "approvals" && (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Application History · {approvals.length} {approvals.length === 1 ? "record" : "records"}
                </div>
                {pendingCount > 0 && (
                  <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm bg-amber-500/10 border border-amber-500/30 text-amber-400">
                    {pendingCount} PENDING
                  </span>
                )}
              </div>

              {approvalsLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-32 w-full rounded-sm" />
                  ))}
                </div>
              ) : approvals.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-4 border border-dashed border-border rounded-sm bg-background/30">
                  <ClipboardList className="h-8 w-8 text-muted-foreground/20" />
                  <div className="text-center">
                    <div className="font-mono text-sm text-muted-foreground">No applications found</div>
                    <div className="font-mono text-xs text-muted-foreground/50 mt-1">
                      Applications linked to this member's phone will appear here
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {approvals.map((app) => {
                    const isPending  = app.status === "pending";
                    const isApproved = app.status === "approved";
                    const isInline   = approvingId === app.id;

                    const statusColor = isPending
                      ? "border-amber-500/40 bg-amber-500/5"
                      : isApproved
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-border bg-black/20";

                    const StatusIcon = isPending
                      ? AlertCircle
                      : isApproved
                        ? CheckCircle2
                        : XCircle;

                    const statusIconColor = isPending
                      ? "text-amber-400"
                      : isApproved
                        ? "text-emerald-400"
                        : "text-muted-foreground";

                    const statusBadgeClass = isPending
                      ? "bg-amber-500/10 border-amber-500/40 text-amber-400"
                      : isApproved
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                        : "bg-border/50 border-border text-muted-foreground";

                    return (
                      <div
                        key={app.id}
                        className={`border rounded-sm p-4 space-y-3 ${statusColor}`}
                      >
                        {/* Header */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-sm flex items-center justify-center flex-shrink-0 border ${
                                isPending
                                  ? "bg-amber-500/10 border-amber-500/30"
                                  : isApproved
                                    ? "bg-emerald-500/10 border-emerald-500/30"
                                    : "bg-border/50 border-border"
                              }`}
                            >
                              <StatusIcon className={`h-3.5 w-3.5 ${statusIconColor}`} />
                            </div>
                            <div>
                              <div className="font-mono text-xs font-bold text-foreground">
                                {fmtDate(app.submittedAt)}
                              </div>
                              <div className="font-mono text-[9px] text-muted-foreground">
                                Submitted {fmtDateTime(app.submittedAt)}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm border ${statusBadgeClass}`}
                          >
                            {app.status.toUpperCase()}
                          </span>
                        </div>

                        {/* Package preference */}
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <Package className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-muted-foreground">Package:</span>
                          <span className="font-bold text-foreground">
                            {app.packagePreference || "—"}
                          </span>
                        </div>

                        {/* Approved: show membership details */}
                        {isApproved && (app.startDate || app.endDate || app.employeeNo || app.approvedBy) && (
                          <div className="border border-border/60 rounded-sm bg-background/50 p-3 text-[10px] font-mono space-y-1.5">
                            {app.approvedBy && (
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-muted-foreground uppercase tracking-wider w-20">Approved by</span>
                                  <span className="font-bold text-emerald-400">{app.approvedBy}</span>
                                </div>
                                {app.updatedAt && (
                                  <span className="text-muted-foreground/60">{fmtDateTime(app.updatedAt)}</span>
                                )}
                              </div>
                            )}
                            {app.employeeNo && (
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground uppercase tracking-wider w-20">Member No</span>
                                <span className="font-bold text-emerald-400">{app.employeeNo}</span>
                              </div>
                            )}
                            {(app.startDate || app.endDate) && (
                              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border/40">
                                <div>
                                  <div className="text-muted-foreground uppercase tracking-wider mb-0.5">Start</div>
                                  <div className="font-bold text-foreground">{fmtDate(app.startDate)}</div>
                                </div>
                                <div>
                                  <div className="text-muted-foreground uppercase tracking-wider mb-0.5">Expiry</div>
                                  <div className="font-bold text-primary">{fmtDate(app.endDate)}</div>
                                </div>
                              </div>
                            )}
                            {(app.paymentAmount != null || app.paymentMethod) && (
                              <div className="flex items-center gap-2 pt-1 border-t border-border/40">
                                <Banknote className="h-3 w-3 text-muted-foreground" />
                                {app.paymentAmount != null && (
                                  <span className="font-bold text-emerald-400">
                                    GH₵{app.paymentAmount.toLocaleString()}
                                  </span>
                                )}
                                {app.paymentMethod && (
                                  <span className="text-muted-foreground">
                                    · {PM_LABEL[app.paymentMethod] ?? app.paymentMethod}
                                  </span>
                                )}
                                {app.paymentRef && (
                                  <span className="text-muted-foreground/70 truncate">· {app.paymentRef}</span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Pending: action buttons + inline approve form */}
                        {isPending && (
                          <div className="space-y-2 pt-1 border-t border-amber-500/20">
                            {isInline ? (
                              /* ── Inline approve form ──────────────────── */
                              <div className="space-y-3 pt-1">
                                <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">
                                  Confirm Approval
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <div className="space-y-1">
                                    <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                                      Method
                                    </label>
                                    <select
                                      value={approveForm.paymentMethod}
                                      onChange={(e) =>
                                        setApproveForm((f) => ({ ...f, paymentMethod: e.target.value }))
                                      }
                                      className="w-full bg-background border border-border rounded-sm px-2 py-1.5 font-mono text-xs text-foreground"
                                    >
                                      <option value="cash">Cash</option>
                                      <option value="momo">Mobile Money</option>
                                      <option value="card">Card</option>
                                      <option value="bank">Bank Transfer</option>
                                    </select>
                                  </div>
                                  <div className="space-y-1">
                                    <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                                      Amount (GH₵)
                                    </label>
                                    <Input
                                      type="number"
                                      min="0"
                                      placeholder="0"
                                      value={approveForm.paymentAmount}
                                      onChange={(e) =>
                                        setApproveForm((f) => ({ ...f, paymentAmount: e.target.value }))
                                      }
                                      className="h-8 rounded-none font-mono text-xs border-border bg-background"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                                      Reference
                                    </label>
                                    <Input
                                      placeholder="optional"
                                      value={approveForm.paymentRef}
                                      onChange={(e) =>
                                        setApproveForm((f) => ({ ...f, paymentRef: e.target.value }))
                                      }
                                      className="h-8 rounded-none font-mono text-xs border-border bg-background"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                                      Reg Fee (GH₵)
                                    </label>
                                    <Input
                                      type="number"
                                      min="0"
                                      placeholder="0"
                                      value={approveForm.registrationFeeCharged}
                                      onChange={(e) =>
                                        setApproveForm((f) => ({
                                          ...f,
                                          registrationFeeCharged: e.target.value,
                                        }))
                                      }
                                      className="h-8 rounded-none font-mono text-xs border-border bg-background"
                                    />
                                  </div>
                                </div>
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    onClick={() => handleApprove(app)}
                                    disabled={actionLoading === app.id}
                                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-none font-mono text-xs uppercase tracking-wider"
                                  >
                                    {actionLoading === app.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                    ) : (
                                      <CheckCircle2 className="h-3 w-3 mr-1" />
                                    )}
                                    Confirm Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => { setApprovingId(null); setApproveForm({ ...EMPTY_APPROVE_FORM }); }}
                                    disabled={actionLoading === app.id}
                                    className="rounded-none font-mono text-xs border-border text-muted-foreground"
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              /* ── Action buttons ───────────────────────── */
                              <div className="flex gap-2 pt-1">
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setApprovingId(app.id);
                                    setApproveForm({ ...EMPTY_APPROVE_FORM });
                                  }}
                                  disabled={!!actionLoading}
                                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-none font-mono text-xs uppercase tracking-wider"
                                >
                                  <CheckCircle2 className="h-3 w-3 mr-1.5" />
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleDecline(app.id)}
                                  disabled={actionLoading === app.id}
                                  className="flex-1 rounded-none font-mono text-xs uppercase tracking-wider border-destructive/40 text-destructive/80 hover:text-destructive hover:border-destructive hover:bg-destructive/5"
                                >
                                  {actionLoading === app.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                                  ) : (
                                    <XCircle className="h-3 w-3 mr-1.5" />
                                  )}
                                  Decline
                                </Button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Declined: updatedAt timestamp */}
                        {app.status === "declined" && app.updatedAt && (
                          <div className="font-mono text-[9px] text-muted-foreground/60 pt-1 border-t border-border/40">
                            Declined on {fmtDateTime(app.updatedAt)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
