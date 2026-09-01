import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine,
} from "recharts";
import {
  Banknote, TrendingUp, TrendingDown, ArrowUpRight, RefreshCw,
  Users, Activity, Filter, X, Calendar, ChevronDown, Printer, Download,
  CreditCard, AlertOctagon, CheckCircle2, Loader2, ExternalLink,
} from "lucide-react";
import { useListMembers, useGetAttendanceStats, getListMembersQueryKey, getGetAttendanceStatsQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const GYM_TIME_ZONE = "Africa/Accra";

function dateKey(value: string | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value.slice(0, 10) : "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: GYM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function memberRevenue(m: unknown): number {
  const r = m as Record<string, unknown>;
  return typeof r.paymentAmount === "number" ? r.paymentAmount : 0;
}

function getLast12Months(): { key: string; label: string }[] {
  const out = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ key: dateKey(d).slice(0, 7), label: d.toLocaleString("default", { month: "short", year: "2-digit" }) });
  }
  return out;
}

function getLast30Days(): { key: string; label: string }[] {
  const out = [];
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    out.push({ key: dateKey(d), label: d.getDate().toString() });
  }
  return out;
}

/* ── Types ─────────────────────────────────────────────────────────────────── */
interface StaffAlert {
  id: string;
  type: string;
  memberId: string;
  memberName: string;
  memberEmail: string;
  existingCode: string;
  duplicateCode: string;
  dismissed: boolean;
  dismissedBy: string | null;
  dismissedAt: string | null;
  createdAt: string;
}

type DatePreset = "today" | "yesterday" | "twoDaysAgo" | "threeDaysAgo" | "fourDaysAgo" | "fiveDaysAgo" | "all" | "custom";
type StatusFilter = "all" | "active" | "expired";
type MemberTypeFilter = "all" | "new" | "renewed";

interface Member {
  id: string; employeeNo: string; name: string;
  packageName?: string; startDate?: string; endDate?: string; computedStatus?: string;
  paymentAmount?: number; paymentMethod?: string; paymentRef?: string;
  registrationFeeCharged?: number | null;
  primaryPayerId?: string | null; groupId?: string | null;
  createdAt?: string; paymentDate?: string;
  renewalHistory?: RenewalRecord[];
}

interface RenewalRecord {
  date?: string;
  packageName?: string;
  paymentAmount?: number;
  paymentMethod?: string;
  paymentRef?: string;
}

interface PaystackLedgerOrder {
  id: string;
  reference: string;
  type: string;
  memberId: string | null;
  memberName: string;
  customerEmail: string;
  customerPhone: string;
  amount: number;
  currency: string;
  channel: string | null;
  packageName: string;
  itemName: string;
  createdAt: string;
}

/* ── Unified ledger row ────────────────────────────────────────────────────── */
interface LedgerRow {
  id: string;
  source: "member" | "paystack";
  member: string;
  memberNo: string;
  type: string;
  amount: number;
  status: string;
  date: string;
  enrolledAt: string;
  paymentMethod: string;
  paymentRef: string;
  regFee: number;
  isGroupPrimary: boolean;
  joiners: { name: string; employeeNo: string; status: string }[];
  memberType: "new" | "renewed";
  // paystack-specific
  channel?: string | null;
}

/* ── Helpers ───────────────────────────────────────────────────────────────── */
function presetRange(preset: DatePreset): { from: string; to: string } | null {
  if (preset === "all" || preset === "custom") return null;
  const now = new Date();
  const today = dateKey(now);
  const daysAgo: Record<Exclude<DatePreset, "all" | "custom">, number> = {
    today: 0,
    yesterday: 1,
    twoDaysAgo: 2,
    threeDaysAgo: 3,
    fourDaysAgo: 4,
    fiveDaysAgo: 5,
  };
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo[preset]);
  const date = dateKey(d);
  return { from: date, to: date };
}

function latestRenewal(member: Pick<Member, "renewalHistory">): RenewalRecord | undefined {
  const history = Array.isArray(member.renewalHistory) ? member.renewalHistory : [];
  return history.length > 0 ? history[history.length - 1] : undefined;
}

function memberTransactionTimestamp(member: Member): string {
  return latestRenewal(member)?.date ?? member.createdAt ?? member.paymentDate ?? member.startDate ?? "";
}

interface TooltipProps {
  active?: boolean; payload?: { color: string; name: string; value: number }[]; label?: string;
}
function CustomTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-card/95 backdrop-blur-sm rounded-sm p-3 shadow-xl">
      <div className="text-xs font-mono text-muted-foreground mb-2 tracking-wider">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-sm">
          <div className="w-2 h-2 rounded-full" style={{ background: p.color }} />
          <span className="font-mono text-muted-foreground text-xs">{p.name}:</span>
          <span className="font-display font-bold" style={{ color: p.color }}>
            {p.name.includes("Members") || p.name.includes("Check") ? p.value : `GH₵${p.value.toLocaleString()}`}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── Filter bar ─────────────────────────────────────────────────────────────── */
const DATE_PRESETS: { key: DatePreset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "twoDaysAgo", label: "2 Days Ago" },
  { key: "threeDaysAgo", label: "3 Days Ago" },
  { key: "fourDaysAgo", label: "4 Days Ago" },
  { key: "fiveDaysAgo", label: "5 Days Ago" },
  { key: "custom", label: "Custom" },
];

/* ── Channel label helper ────────────────────────────────────────────────── */
function channelLabel(channel: string | null | undefined): string {
  if (!channel) return "Paystack";
  const map: Record<string, string> = {
    card: "Card",
    mobile_money: "MoMo",
    bank: "Bank",
    ussd: "USSD",
    bank_transfer: "Bank Transfer",
    qr: "QR",
  };
  return map[channel] ?? channel;
}

/* ── CSV export ──────────────────────────────────────────────────────────── */
function exportCsv(rows: LedgerRow[]) {
  const headers = ["Txn ID", "Source", "Member", "Package", "Amount (GHS)", "Status", "Payment Method", "Reference", "Date"];
  const lines = rows.map((r) => [
    r.id,
    r.source === "paystack" ? "Paystack" : "Cash/Staff",
    `"${r.member.replace(/"/g, '""')}"`,
    `"${r.type.replace(/"/g, '""')}"`,
    r.amount.toFixed(2),
    r.status,
    r.source === "paystack" ? channelLabel(r.channel) : r.paymentMethod,
    r.paymentRef,
    dateKey(r.enrolledAt),
  ].join(","));
  const csv = [headers.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ledger-${dateKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function authHdr(): Record<string, string> {
  const t = localStorage.getItem("deffizzy_token");
  return t ? { Authorization: `Bearer ${t}` } : {};
}

/* ── Main component ─────────────────────────────────────────────────────────── */
export default function FinancialsTab({ transactionsOnly = false }: { transactionsOnly?: boolean }) {
  const [, setLocation] = useLocation();
  const [view, setView] = useState<"monthly" | "daily">("monthly");

  // Filter state
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [packageFilter, setPackageFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [memberTypeFilter, setMemberTypeFilter] = useState<MemberTypeFilter>("all");
  const [showFilters, setShowFilters] = useState(false);

  const { data: membersData, isLoading: membersLoading, refetch: refetchMembers } = useListMembers({
    query: { queryKey: getListMembersQueryKey(), refetchInterval: 30000 },
  });
  const { data: statsData, refetch: refetchStats } = useGetAttendanceStats({
    query: { queryKey: getGetAttendanceStatsQueryKey(), refetchInterval: 30000 },
  });

  // Paystack ledger orders
  const { data: paystackData, isLoading: paystackLoading, refetch: refetchPaystack } = useQuery<{ orders: PaystackLedgerOrder[]; total: number }>({
    queryKey: ["paystack-ledger"],
    queryFn: async () => {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch("/api/paystack/orders/ledger", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return { orders: [], total: 0 };
      return res.json() as Promise<{ orders: PaystackLedgerOrder[]; total: number }>;
    },
    refetchInterval: 30000,
  });

  // Billing alerts — all alerts including dismissed (for audit history)
  const [alertsFilter, setAlertsFilter] = useState<"active" | "all">("active");
  const [dismissingAlertId, setDismissingAlertId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: allAlertsData, isLoading: alertsLoading } = useQuery<StaffAlert[]>({
    queryKey: ["staff-alerts-all"],
    queryFn: async () => {
      const res = await fetch("/api/staff-alerts?includeResolved=true", { headers: authHdr() });
      if (!res.ok) return [];
      const d = await res.json() as { alerts: StaffAlert[] };
      return d.alerts;
    },
    refetchInterval: 60_000,
    retry: false,
  });

  const { mutate: dismissAlert } = useMutation({
    mutationFn: async (id: string) => {
      setDismissingAlertId(id);
      const r = await fetch(`/api/staff-alerts/${id}/dismiss`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHdr() },
      });
      if (!r.ok) throw new Error("Dismiss failed");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["staff-alerts"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-alerts-all"] });
      setDismissingAlertId(null);
    },
    onError: () => setDismissingAlertId(null),
  });

  const allAlerts: StaffAlert[] = allAlertsData ?? [];
  const visibleAlerts = alertsFilter === "active"
    ? allAlerts.filter((a) => !a.dismissed)
    : allAlerts;

  const allMembers: Member[] = (membersData as { members?: Member[] } | undefined)?.members ?? [];
  const attendanceStats = statsData as { checkInsToday?: number; byHour?: Record<string, number>; totalAllTime?: number } | undefined;
  const allPaystackOrders: PaystackLedgerOrder[] = paystackData?.orders ?? [];

  // Resolve active date range
  const activeDateRange = useMemo(() => {
    if (datePreset === "custom") return customFrom && customTo ? { from: customFrom, to: customTo } : null;
    return presetRange(datePreset);
  }, [datePreset, customFrom, customTo]);

  // Unique package names from data
  const packageNames = useMemo(() => {
    const names = new Set<string>();
    allMembers.forEach((m) => { if (m.packageName) names.add(m.packageName); });
    allPaystackOrders.forEach((o) => { if (o.packageName) names.add(o.packageName); });
    return Array.from(names).sort();
  }, [allMembers, allPaystackOrders]);

  // Filtered members
  const members = useMemo(() => {
    return allMembers.filter((m) => {
      if (activeDateRange) {
        const transactionDate = dateKey(memberTransactionTimestamp(m));
        if (transactionDate < activeDateRange.from || transactionDate > activeDateRange.to) return false;
      }
      if (packageFilter && m.packageName !== packageFilter) return false;
      if (statusFilter !== "all" && m.computedStatus !== statusFilter) return false;
      if (memberTypeFilter !== "all") {
        const isRenewed = Array.isArray((m as unknown as { renewalHistory?: unknown[] }).renewalHistory)
          && ((m as unknown as { renewalHistory?: unknown[] }).renewalHistory?.length ?? 0) > 0;
        if (memberTypeFilter === "renewed" && !isRenewed) return false;
        if (memberTypeFilter === "new" && isRenewed) return false;
      }
      return true;
    });
  }, [allMembers, activeDateRange, packageFilter, statusFilter, memberTypeFilter]);

  // Filtered Paystack orders — date and package filter apply; status/member-type filters don't (they are payment records)
  const filteredPaystackOrders = useMemo(() => {
    return allPaystackOrders.filter((o) => {
      if (activeDateRange) {
        const transactionDate = dateKey(o.createdAt);
        if (transactionDate < activeDateRange.from || transactionDate > activeDateRange.to) return false;
      }
      if (packageFilter && o.packageName !== packageFilter) return false;
      // When statusFilter is "expired", exclude paystack rows (they are always "Paid")
      if (statusFilter === "expired") return false;
      return true;
    });
  }, [allPaystackOrders, activeDateRange, packageFilter, statusFilter]);

  const activeFilterCount = [
    datePreset !== "all" ? 1 : 0,
    packageFilter ? 1 : 0,
    statusFilter !== "all" ? 1 : 0,
    memberTypeFilter !== "all" ? 1 : 0,
  ].reduce((a, b) => a + b, 0);

  const clearFilters = () => {
    setDatePreset("all"); setCustomFrom(""); setCustomTo("");
    setPackageFilter(""); setStatusFilter("all"); setMemberTypeFilter("all");
  };

  const months = getLast12Months();
  const days = getLast30Days();
  const today = dateKey(new Date());
  const thisMonth = today.slice(0, 7);

  const monthlyData = useMemo(() => {
    const buckets: Record<string, { revenue: number; newMembers: number }> = {};
    months.forEach((m) => { buckets[m.key] = { revenue: 0, newMembers: 0 }; });
    allMembers.forEach((m) => {
      if (!m.startDate) return;
      const mk = m.startDate.slice(0, 7);
      if (buckets[mk]) { buckets[mk].revenue += memberRevenue(m); buckets[mk].newMembers += 1; }
    });
    // Add Paystack revenue to monthly buckets
    allPaystackOrders.forEach((o) => {
      const mk = dateKey(o.createdAt).slice(0, 7);
      if (buckets[mk]) { buckets[mk].revenue += o.amount; }
    });
    let running = 0;
    return months.map((m) => {
      running += buckets[m.key].newMembers;
      return { label: m.label, Revenue: buckets[m.key].revenue, "New Members": buckets[m.key].newMembers, "Active Members": running, isCurrent: m.key === thisMonth };
    });
  }, [allMembers, allPaystackOrders, months, thisMonth]);

  const dailyData = useMemo(() => {
    const buckets: Record<string, number> = {};
    days.forEach((d) => { buckets[d.key] = 0; });
    allMembers.forEach((m) => {
      if (!m.startDate) return;
      const dk = m.startDate.slice(0, 10);
      if (buckets[dk] !== undefined) buckets[dk] += memberRevenue(m);
    });
    // Add Paystack revenue to daily buckets
    allPaystackOrders.forEach((o) => {
      const dk = dateKey(o.createdAt);
      if (buckets[dk] !== undefined) buckets[dk] += o.amount;
    });
    return days.map((d) => ({ label: d.label, Revenue: buckets[d.key], isToday: d.key === today }));
  }, [allMembers, allPaystackOrders, days, today]);

  const hourlyData = useMemo(() => {
    const byHour = attendanceStats?.byHour ?? {};
    return Array.from({ length: 24 }, (_, h) => ({
      label: `${h.toString().padStart(2, "0")}:00`, "Check-ins": (byHour[h] as number) ?? 0,
    }));
  }, [attendanceStats]);

  // KPIs — member revenue from paying members (no sub-members), plus all filtered Paystack orders
  const payingMembers = useMemo(() => members.filter((m) => !m.primaryPayerId), [members]);
  const memberRevTotal = useMemo(() => payingMembers.reduce((s, m) => s + memberRevenue(m), 0), [payingMembers]);
  const paystackRevTotal = useMemo(() => filteredPaystackOrders.reduce((s, o) => s + o.amount, 0), [filteredPaystackOrders]);
  const totalRevenue = memberRevTotal + paystackRevTotal;
  const activeCount = useMemo(() => members.filter((m) => m.computedStatus === "active").length, [members]);
  const expiredCount = useMemo(() => members.filter((m) => m.computedStatus === "expired").length, [members]);
  const churnRate = members.length > 0 ? Math.round((expiredCount / members.length) * 100) : 0;
  const totalEnrollments = payingMembers.length + filteredPaystackOrders.length;
  const avgRevenue = totalEnrollments > 0 ? Math.round(totalRevenue / totalEnrollments) : 0;

  const periodLabel = useMemo(() => {
    if (datePreset === "all") return `${members.length} total enrollments`;
    if (datePreset === "custom" && activeDateRange) return `${activeDateRange.from} → ${activeDateRange.to}`;
    return DATE_PRESETS.find((p) => p.key === datePreset)?.label ?? "";
  }, [datePreset, members.length, activeDateRange]);

  const kpis = [
    { label: "Total Revenue", value: `GH₵${totalRevenue.toLocaleString()}`, icon: TrendingUp, color: "text-primary", sub: periodLabel },
    { label: "Avg per Enrollment", value: `GH₵${avgRevenue.toLocaleString()}`, icon: Banknote, color: "text-secondary", sub: `${members.length} member enrollments in view` },
    { label: "Churn Rate", value: `${churnRate}%`, icon: TrendingDown, color: churnRate > 20 ? "text-destructive" : "text-amber-400", sub: `${expiredCount} expired in view` },
    { label: "Active Members", value: activeCount.toString(), icon: ArrowUpRight, color: "text-amber-400", sub: `of ${members.length} in current filter` },
  ];

  // ── Build unified transaction list ─────────────────────────────────────────
  const transactions = useMemo((): LedgerRow[] => {
    const rows = members.filter((m) => m.startDate);

    const joinersMap = new Map<string, { name: string; employeeNo: string; status: string }[]>();
    rows.filter((m) => m.primaryPayerId).forEach((m) => {
      const pid = m.primaryPayerId as string;
      if (!joinersMap.has(pid)) joinersMap.set(pid, []);
      joinersMap.get(pid)!.push({ name: m.name, employeeNo: m.employeeNo, status: m.computedStatus ?? "unknown" });
    });

    // Member rows (primary payers and standalone)
    const memberRows: LedgerRow[] = rows
      .filter((m) => !m.primaryPayerId)
      .map((m, i) => {
        const renewal = latestRenewal(m);
        const enrolledAt = memberTransactionTimestamp(m);
        const isRenewed = !!renewal;
        return {
          id: `TXN-${String(i + 1).padStart(3, "0")}`,
          source: "member" as const,
          member: m.name || m.employeeNo,
          memberNo: m.employeeNo,
          type: renewal?.packageName || m.packageName || "Membership",
          amount: isRenewed ? (renewal.paymentAmount ?? 0) : (m.paymentAmount ?? 0),
          status: m.computedStatus === "active" ? "Paid" : "Expired",
          date: dateKey(enrolledAt),
          enrolledAt,
          paymentMethod: renewal?.paymentMethod ?? m.paymentMethod ?? "—",
          paymentRef: renewal?.paymentRef ?? m.paymentRef ?? "—",
          regFee: isRenewed ? 0 : (m.registrationFeeCharged ?? 0),
          isGroupPrimary: !!(m.groupId && !m.primaryPayerId),
          joiners: joinersMap.get(m.id) ?? [],
          memberType: isRenewed ? "renewed" as const : "new" as const,
        };
      });

    // Paystack rows
    const paystackRows: LedgerRow[] = filteredPaystackOrders.map((o, i) => ({
      id: `PSK-${String(i + 1).padStart(3, "0")}`,
      source: "paystack" as const,
      member: o.memberName || o.customerEmail,
      memberNo: o.memberId ?? o.customerEmail,
      type: o.packageName || o.itemName || "Paystack Payment",
      amount: o.amount,
      status: "Paid",
      date: dateKey(o.createdAt),
      enrolledAt: o.createdAt,
      paymentMethod: channelLabel(o.channel),
      paymentRef: o.reference,
      regFee: 0,
      isGroupPrimary: false,
      joiners: [],
      memberType: "new" as "new" | "renewed",
      channel: o.channel,
    }));

    // Merge and sort newest first
    return [...memberRows, ...paystackRows].sort(
      (a, b) => (b.enrolledAt ?? b.date).localeCompare(a.enrolledAt ?? a.date)
    );
  }, [members, filteredPaystackOrders]);

  const isLoading = membersLoading || paystackLoading;
  const handleRefresh = () => { refetchMembers(); refetchStats(); refetchPaystack(); };

  function fmtEnrolledAt(iso: string): string {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("en-GH", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true,
      }).format(new Date(iso));
    } catch { return iso; }
  }

  function printReceipt(t: LedgerRow) {
    const enrolledFmt = fmtEnrolledAt(t.enrolledAt);
    const payMethod = t.source === "paystack" ? channelLabel(t.channel) : t.paymentMethod;
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Receipt</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Courier New',monospace;font-size:13px;width:320px;margin:auto;padding:20px;color:#000}
  .center{text-align:center}
  .bold{font-weight:700}
  .big{font-size:16px}
  .xl{font-size:20px;letter-spacing:.1em}
  .sep{border-top:1px dashed #000;margin:10px 0}
  .row{display:flex;justify-content:space-between;padding:3px 0}
  .muted{color:#555}
  .stamp{margin-top:14px;text-align:center;font-size:11px;color:#777}
  @media print{
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    body{width:100%;color:#000000 !important;font-weight:600 !important;text-shadow:none !important}
    *,body,p,span,div,td,th,table{color:#000000 !important;text-shadow:none !important;font-weight:600 !important}
    .muted{color:#000000 !important;font-weight:600 !important}
    .stamp{color:#000000 !important;font-weight:600 !important}
    .bold{font-weight:800 !important}
    .xl{font-weight:800 !important}
  }
</style></head>
<body>
  <div class="center" style="margin-bottom:12px">
    <div class="xl bold">DEFFIZZY GYM</div>
    <div class="muted" style="font-size:11px">& Fitness Center — Official Receipt</div>
  </div>
  <div class="sep"></div>
  <div class="row"><span class="muted">Receipt No.</span><span class="bold">${t.id}</span></div>
  <div class="row"><span class="muted">Date / Time</span><span>${enrolledFmt}</span></div>
  <div class="sep"></div>
  <div class="row"><span class="muted">Member</span><span class="bold">${t.member}</span></div>
  <div class="row"><span class="muted">Package</span><span>${t.type}</span></div>
  <div class="row"><span class="muted">Start Date</span><span>${t.date}</span></div>
  <div class="sep"></div>
  ${t.regFee ? `<div class="row"><span class="muted">Package Fee</span><span>GH₵${(t.amount - Number(t.regFee)).toLocaleString()}</span></div>
  <div class="row"><span class="muted">Registration Fee (one-time)</span><span>GH₵${Number(t.regFee).toLocaleString()}</span></div>` : `<div class="row"><span class="muted">Package Fee</span><span>GH₵${t.amount.toLocaleString()}</span></div>`}
  <div class="sep"></div>
  <div class="row big bold"><span>TOTAL PAID</span><span>GH₵${t.amount.toLocaleString()}</span></div>
  <div class="row"><span class="muted">Payment Method</span><span>${payMethod}</span></div>
  ${t.paymentRef !== "—" ? `<div class="row"><span class="muted">Ref / Memo</span><span>${t.paymentRef}</span></div>` : ""}
  <div class="row"><span class="muted">Status</span><span class="bold">${t.status}</span></div>
  <div class="sep"></div>
  <div class="stamp">
    Thank you for choosing Deffizzy Gym!<br>
    This receipt is computer-generated and valid without signature.<br>
    ${new Date().toLocaleDateString("en-GH", { dateStyle: "long" })}
  </div>
</body></html>`;
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;";
    document.body.appendChild(iframe);
    iframe.contentDocument!.open();
    iframe.contentDocument!.write(html);
    iframe.contentDocument!.close();
    iframe.contentWindow!.focus();
    const remove = () => { try { iframe.remove(); } catch { /* ignore */ } };
    iframe.contentWindow!.addEventListener("afterprint", remove);
    setTimeout(remove, 120_000);
    iframe.contentWindow!.print();
  }

  const filterPanel = (
    <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono uppercase tracking-widest text-primary flex items-center gap-1.5">
          <Filter className="h-3 w-3" /> Filter Records
        </span>
        {activeFilterCount > 0 && (
          <button onClick={clearFilters}
            className="text-[10px] font-mono text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors">
            <X className="h-3 w-3" /> Clear all
          </button>
        )}
      </div>

      {/* Date presets */}
      <div className="space-y-2">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <Calendar className="h-3 w-3" /> Enrollment Date Range
        </label>
        <div className="flex flex-wrap gap-1.5">
          {DATE_PRESETS.map((p) => (
            <button key={p.key} onClick={() => setDatePreset(p.key)}
              className={`px-3 py-1 text-[10px] font-mono rounded-sm border transition-all ${datePreset === p.key ? "bg-primary/15 text-primary border-primary/50" : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"}`}>
              {p.label}
            </button>
          ))}
        </div>
        {datePreset === "custom" && (
          <div className="flex flex-wrap gap-2 items-center pt-1">
            <span className="text-[10px] font-mono text-muted-foreground">Select date</span>
            <input
              type="date"
              value={customFrom}
              aria-label="Select a record date"
              onChange={(e) => {
                setCustomFrom(e.target.value);
                setCustomTo(e.target.value);
              }}
              className="h-8 rounded-none border border-border bg-background px-2 text-xs font-mono text-foreground focus:outline-none focus:border-primary"
            />
            <span className="text-[10px] font-mono text-muted-foreground">One day only</span>
          </div>
        )}
      </div>

      {/* Package + Status + Member Type */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Package Type</label>
          <div className="relative">
            <select value={packageFilter} onChange={(e) => setPackageFilter(e.target.value)}
              className="w-full h-8 appearance-none rounded-none border border-border bg-background px-3 pr-7 text-xs font-mono text-foreground focus:outline-none focus:border-primary">
              <option value="">All Packages</option>
              {packageNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <ChevronDown className="absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Membership Status</label>
          <div className="flex gap-1.5">
            {(["all", "active", "expired"] as StatusFilter[]).map((s) => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`flex-1 py-1.5 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${statusFilter === s
                  ? s === "active" ? "bg-primary/15 text-primary border-primary/50"
                    : s === "expired" ? "bg-destructive/15 text-destructive border-destructive/50"
                      : "bg-muted text-foreground border-border"
                  : "border-border text-muted-foreground hover:border-primary/40"}`}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Member Type</label>
          <div className="flex gap-1.5">
            {([
              { key: "all",     label: "All" },
              { key: "new",     label: "New" },
              { key: "renewed", label: "Renewed" },
            ] as { key: MemberTypeFilter; label: string }[]).map(({ key, label }) => (
              <button key={key} onClick={() => setMemberTypeFilter(key)}
                className={`flex-1 py-1.5 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${memberTypeFilter === key
                  ? key === "renewed" ? "bg-amber-400/15 text-amber-400 border-amber-400/50"
                    : key === "new" ? "bg-primary/15 text-primary border-primary/50"
                      : "bg-muted text-foreground border-border"
                  : "border-border text-muted-foreground hover:border-primary/40"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active filter summary */}
      {activeFilterCount > 0 && (
        <div className="pt-1 flex flex-wrap gap-2">
          {datePreset !== "all" && (
            <span className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[10px] px-2 py-0.5 rounded-sm">
              {DATE_PRESETS.find((p) => p.key === datePreset)?.label}
              {datePreset === "custom" && activeDateRange ? `: ${activeDateRange.from} → ${activeDateRange.to}` : ""}
              <button type="button" onClick={() => { setDatePreset("all"); setCustomFrom(""); setCustomTo(""); }} className="hover:text-destructive ml-0.5"><X className="h-2.5 w-2.5" /></button>
            </span>
          )}
          {packageFilter && (
            <span className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[10px] px-2 py-0.5 rounded-sm">
              {packageFilter}
              <button type="button" onClick={() => setPackageFilter("")} className="hover:text-destructive ml-0.5"><X className="h-2.5 w-2.5" /></button>
            </span>
          )}
          {statusFilter !== "all" && (
            <span className={`inline-flex items-center gap-1 border font-mono text-[10px] px-2 py-0.5 rounded-sm ${statusFilter === "active" ? "bg-primary/10 border-primary/20 text-primary" : "bg-destructive/10 border-destructive/20 text-destructive"}`}>
              {statusFilter}
              <button type="button" onClick={() => setStatusFilter("all")} className="hover:text-destructive ml-0.5"><X className="h-2.5 w-2.5" /></button>
            </span>
          )}
          {memberTypeFilter !== "all" && (
            <span className={`inline-flex items-center gap-1 border font-mono text-[10px] px-2 py-0.5 rounded-sm ${memberTypeFilter === "renewed" ? "bg-amber-400/10 border-amber-400/20 text-amber-400" : "bg-primary/10 border-primary/20 text-primary"}`}>
              {memberTypeFilter === "renewed" ? "Renewed" : "New Member"}
              <button type="button" onClick={() => setMemberTypeFilter("all")} className="hover:opacity-60 ml-0.5"><X className="h-2.5 w-2.5" /></button>
            </span>
          )}
          <span className="font-mono text-[10px] text-muted-foreground self-center">
            → {transactions.length} transactions in view
          </span>
        </div>
      )}
    </div>
  );

  const transactionTitleContent = (
    <>
      <Banknote className="h-4 w-4 text-primary" />
      <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Transactions</span>
      {activeFilterCount > 0 && (
        <span className="text-[10px] font-mono text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-sm">
          filtered
        </span>
      )}
      {filteredPaystackOrders.length > 0 && (
        <span className="text-[10px] font-mono text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-sm flex items-center gap-1">
          <CreditCard className="h-2.5 w-2.5" /> {filteredPaystackOrders.length} Paystack
        </span>
      )}
      <span className="ml-auto text-xs font-mono text-muted-foreground">{transactions.length} records</span>
      {!transactionsOnly && <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-primary transition-colors" />}
    </>
  );

  const transactionTitleBar = transactionsOnly ? (
    <div className="p-5 border-b border-border flex items-center gap-2 flex-wrap">
      {transactionTitleContent}
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setLocation("/transactions")}
      title="Open the full transaction ledger"
      aria-label="Open the full transaction ledger"
      className="group w-full text-left p-5 border-b border-border flex items-center gap-2 flex-wrap hover:bg-primary/5 transition-colors cursor-pointer"
    >
      {transactionTitleContent}
    </button>
  );

  const transactionTable = (
    <div className="border border-border bg-card rounded-sm">
      {transactionTitleBar}
      <div className={`overflow-x-auto overflow-y-auto ${transactionsOnly ? "max-h-[calc(100vh-260px)]" : "max-h-96"}`}>
        <table className="w-full">
          <thead className="sticky top-0 bg-card z-10">
            <tr className="border-b border-border">
              {["Txn ID", "Member", "Package / Item", "Amount", "Method", "Status", "Enrolled", ""].map((h) => (
                <th key={h} className="text-left p-4 text-xs font-mono text-muted-foreground tracking-wider uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={8} className="p-8 text-center">
                <div className="flex items-center justify-center gap-2 text-primary font-mono text-xs">
                  <RefreshCw className="h-3 w-3 animate-spin" /> Loading…
                </div>
              </td></tr>
            )}

            {!isLoading && transactions.length === 0 && (
              <tr><td colSpan={8} className="p-8 text-center text-muted-foreground font-mono text-sm">
                {activeFilterCount > 0 ? "No records match the current filters" : "No transactions recorded yet"}
              </td></tr>
            )}
            {transactions.map((t) => (
              <tr key={t.id} className={`border-b border-border/50 hover:bg-primary/5 transition-colors ${t.source === "paystack" ? "bg-primary/[0.02]" : ""}`}>
                <td className="p-4 font-mono text-xs text-primary align-top">
                  {t.id}
                  {t.source === "paystack" && (
                    <div className="mt-1">
                      <span className="inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary">
                        <CreditCard className="h-2 w-2" /> Paystack
                      </span>
                    </div>
                  )}
                </td>
                <td className="p-4 text-sm text-foreground font-medium align-top">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{t.member}</span>
                    {t.source === "member" && (
                      t.memberType === "renewed" ? (
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400 flex-shrink-0">
                          Renewed
                        </span>
                      ) : (
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary flex-shrink-0">
                          New Member
                        </span>
                      )
                    )}
                    {t.isGroupPrimary && (
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary/80 flex-shrink-0">
                        Primary Payer
                      </span>
                    )}
                  </div>
                  {t.joiners.map((j) => (
                    <div key={j.employeeNo} className="flex items-center gap-1.5 mt-1.5 pl-2 border-l border-amber-400/20">
                      <span className="text-xs font-mono text-muted-foreground">{j.name}</span>
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400/80 flex-shrink-0">
                        Joiner
                      </span>
                      <span className={`text-[9px] font-mono ${j.status === "active" ? "text-primary/60" : "text-destructive/60"}`}>
                        {j.status}
                      </span>
                    </div>
                  ))}
                </td>
                <td className="p-4 text-sm text-muted-foreground align-top">{t.type || "—"}</td>
                <td className="p-4 font-mono text-sm text-secondary font-bold align-top">
                  GH₵{t.amount.toLocaleString()}
                  {t.joiners.length > 0 && (
                    <div className="text-[9px] font-mono text-muted-foreground/50 font-normal mt-0.5">
                      covers {t.joiners.length + 1} member{t.joiners.length + 1 !== 1 ? "s" : ""}
                    </div>
                  )}
                </td>
                <td className="p-4 text-xs font-mono text-muted-foreground align-top">
                  {t.source === "paystack" ? (
                    <div>
                      <span className="text-foreground">{channelLabel(t.channel)}</span>
                      <div className="text-[9px] text-muted-foreground/60 mt-0.5 max-w-[120px] truncate" title={t.paymentRef}>
                        {t.paymentRef}
                      </div>
                    </div>
                  ) : (
                    t.paymentMethod
                  )}
                </td>
                <td className="p-4 align-top">
                  <span className={`text-xs font-mono px-2 py-0.5 rounded-sm border ${t.status === "Paid" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}>
                    {t.status}
                  </span>
                </td>
                <td className="p-4 text-xs font-mono text-muted-foreground whitespace-nowrap align-top">{fmtEnrolledAt(t.enrolledAt)}</td>
                <td className="p-4 align-top">
                  <button
                    onClick={() => printReceipt(t)}
                    title="Print receipt"
                    className="flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-primary border border-transparent hover:border-primary/40 px-2 py-1 rounded-sm transition-colors"
                  >
                    <Printer className="h-3 w-3" /> Receipt
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (transactionsOnly) {
    return (
      <main className="min-h-screen bg-background text-foreground p-4 md:p-6">
        <div className="max-w-[1800px] mx-auto space-y-5">
          <header className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLocation("/dashboard")}
                className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary"
              >
                ← Dashboard
              </Button>
              <div>
                <h1 className="text-2xl font-display font-bold text-foreground tracking-wide">Transaction Ledger</h1>
                <p className="text-muted-foreground mt-1 font-mono text-sm">Full transaction history — cash & Paystack records</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => exportCsv(transactions)}
                className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
                <Download className="h-3 w-3 mr-1.5" /> Export CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => setShowFilters((v) => !v)}
                className={`rounded-none font-mono text-xs ${showFilters || activeFilterCount > 0 ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-primary hover:border-primary"}`}>
                <Filter className="h-3 w-3 mr-1.5" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="ml-1.5 bg-primary text-black rounded-sm px-1 py-0 text-[9px] font-bold leading-4">{activeFilterCount}</span>
                )}
              </Button>
              <Button variant="outline" size="sm" onClick={handleRefresh}
                className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
                <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
              </Button>
            </div>
          </header>
          {showFilters && filterPanel}
          {transactionTable}
        </div>
      </main>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Financials & Ledger</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Revenue tracking — cash & Paystack transactions</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => exportCsv(transactions)}
            className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
            <Download className="h-3 w-3 mr-1.5" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowFilters((v) => !v)}
            className={`rounded-none font-mono text-xs ${showFilters || activeFilterCount > 0 ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-primary hover:border-primary"}`}>
            <Filter className="h-3 w-3 mr-1.5" />
            Filters
            {activeFilterCount > 0 && (
              <span className="ml-1.5 bg-primary text-black rounded-sm px-1 py-0 text-[9px] font-bold leading-4">{activeFilterCount}</span>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={handleRefresh}
            className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary">
            <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {showFilters && filterPanel}
      {false && showFilters && (
        <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-widest text-primary flex items-center gap-1.5">
              <Filter className="h-3 w-3" /> Filter Records
            </span>
            {activeFilterCount > 0 && (
              <button onClick={clearFilters}
                className="text-[10px] font-mono text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors">
                <X className="h-3 w-3" /> Clear all
              </button>
            )}
          </div>

          {/* Date presets */}
          <div className="space-y-2">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3 w-3" /> Enrollment Date Range
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DATE_PRESETS.map((p) => (
                <button key={p.key} onClick={() => setDatePreset(p.key)}
                  className={`px-3 py-1 text-[10px] font-mono rounded-sm border transition-all ${datePreset === p.key ? "bg-primary/15 text-primary border-primary/50" : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"}`}>
                  {p.label}
                </button>
              ))}
            </div>
            {datePreset === "custom" && (
              <div className="flex flex-wrap gap-2 items-center pt-1">
                <span className="text-[10px] font-mono text-muted-foreground">Select date</span>
                <input
                  type="date"
                  value={customFrom}
                  aria-label="Select a record date"
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setCustomTo(e.target.value);
                  }}
                  className="h-8 rounded-none border border-border bg-background px-2 text-xs font-mono text-foreground focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] font-mono text-muted-foreground">One day only</span>
              </div>
            )}
          </div>

          {/* Package + Status + Member Type */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Package Type</label>
              <div className="relative">
                <select value={packageFilter} onChange={(e) => setPackageFilter(e.target.value)}
                  className="w-full h-8 appearance-none rounded-none border border-border bg-background px-3 pr-7 text-xs font-mono text-foreground focus:outline-none focus:border-primary">
                  <option value="">All Packages</option>
                  {packageNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <ChevronDown className="absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Membership Status</label>
              <div className="flex gap-1.5">
                {(["all", "active", "expired"] as StatusFilter[]).map((s) => (
                  <button key={s} onClick={() => setStatusFilter(s)}
                    className={`flex-1 py-1.5 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${statusFilter === s
                      ? s === "active" ? "bg-primary/15 text-primary border-primary/50"
                        : s === "expired" ? "bg-destructive/15 text-destructive border-destructive/50"
                          : "bg-muted text-foreground border-border"
                      : "border-border text-muted-foreground hover:border-primary/40"}`}>
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Member Type</label>
              <div className="flex gap-1.5">
                {([
                  { key: "all",     label: "All" },
                  { key: "new",     label: "New" },
                  { key: "renewed", label: "Renewed" },
                ] as { key: MemberTypeFilter; label: string }[]).map(({ key, label }) => (
                  <button key={key} onClick={() => setMemberTypeFilter(key)}
                    className={`flex-1 py-1.5 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${memberTypeFilter === key
                      ? key === "renewed" ? "bg-amber-400/15 text-amber-400 border-amber-400/50"
                        : key === "new" ? "bg-primary/15 text-primary border-primary/50"
                          : "bg-muted text-foreground border-border"
                      : "border-border text-muted-foreground hover:border-primary/40"}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Active filter summary */}
          {activeFilterCount > 0 && (
            <div className="pt-1 flex flex-wrap gap-2">
              {datePreset !== "all" && (
                <span className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[10px] px-2 py-0.5 rounded-sm">
                  {DATE_PRESETS.find((p) => p.key === datePreset)?.label}
                  {activeDateRange ? `: ${activeDateRange?.from ?? ""} → ${activeDateRange?.to ?? ""}` : ""}
                  <button type="button" onClick={() => { setDatePreset("all"); setCustomFrom(""); setCustomTo(""); }} className="hover:text-destructive ml-0.5"><X className="h-2.5 w-2.5" /></button>
                </span>
              )}
              {packageFilter && (
                <span className="inline-flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary font-mono text-[10px] px-2 py-0.5 rounded-sm">
                  {packageFilter}
                  <button type="button" onClick={() => setPackageFilter("")} className="hover:text-destructive ml-0.5"><X className="h-2.5 w-2.5" /></button>
                </span>
              )}
              {statusFilter !== "all" && (
                <span className={`inline-flex items-center gap-1 border font-mono text-[10px] px-2 py-0.5 rounded-sm ${statusFilter === "active" ? "bg-primary/10 border-primary/20 text-primary" : "bg-destructive/10 border-destructive/20 text-destructive"}`}>
                  {statusFilter}
                  <button type="button" onClick={() => setStatusFilter("all")} className="hover:opacity-60 ml-0.5"><X className="h-2.5 w-2.5" /></button>
                </span>
              )}
              {memberTypeFilter !== "all" && (
                <span className={`inline-flex items-center gap-1 border font-mono text-[10px] px-2 py-0.5 rounded-sm ${memberTypeFilter === "renewed" ? "bg-amber-400/10 border-amber-400/20 text-amber-400" : "bg-primary/10 border-primary/20 text-primary"}`}>
                  {memberTypeFilter === "renewed" ? "Renewed" : "New Member"}
                  <button type="button" onClick={() => setMemberTypeFilter("all")} className="hover:opacity-60 ml-0.5"><X className="h-2.5 w-2.5" /></button>
                </span>
              )}
              <span className="font-mono text-[10px] text-muted-foreground self-center">
                → {transactions.length} transactions in view
              </span>
            </div>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map((s) => (
          <div key={s.label} className="border border-border bg-card rounded-sm p-5 group hover:border-primary/40 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono text-muted-foreground tracking-wider uppercase">{s.label}</span>
              <s.icon className={`h-4 w-4 ${s.color}`} />
            </div>
            <div className={`text-2xl font-display font-bold ${s.color}`}>{s.value}</div>
            <div className="text-[10px] font-mono text-muted-foreground/60 mt-1">{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Paystack summary strip — only shown when there are Paystack orders */}
      {filteredPaystackOrders.length > 0 && (
        <div className="border border-primary/20 bg-primary/5 rounded-sm px-5 py-3 flex items-center gap-4 flex-wrap">
          <CreditCard className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-xs font-mono text-primary font-bold">Paystack</span>
          <span className="text-xs font-mono text-muted-foreground">
            {filteredPaystackOrders.length} payment{filteredPaystackOrders.length !== 1 ? "s" : ""} · GH₵{paystackRevTotal.toLocaleString()} collected
          </span>
          <div className="flex gap-2 ml-auto flex-wrap">
            {["card", "mobile_money", "bank"].map((ch) => {
              const count = filteredPaystackOrders.filter((o) => o.channel === ch).length;
              if (!count) return null;
              return (
                <span key={ch} className="text-[10px] font-mono px-2 py-0.5 rounded-sm border border-primary/20 bg-primary/10 text-primary">
                  {channelLabel(ch)} × {count}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Revenue Chart — always shows full timeline regardless of filters */}
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-3">
          <TrendingUp className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Revenue Trend</span>
          {activeFilterCount > 0 && (
            <span className="text-[9px] font-mono text-muted-foreground/50 ml-0 italic">full timeline — filters apply to KPIs & table only</span>
          )}
          <div className="ml-auto flex gap-1">
            {(["monthly", "daily"] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} data-testid={`view-${v}`}
                className={`px-3 py-1 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${view === v ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {v}
              </button>
            ))}
          </div>
        </div>
        <div className="p-5 h-72">
          {view === "monthly" ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyData} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="membersGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--secondary))" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="hsl(var(--secondary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.5} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="rev" tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} tickFormatter={(v) => `GH₵${(v / 1000).toFixed(0)}k`} width={45} />
                <YAxis yAxisId="mem" orientation="right" tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={30} />
                <Tooltip content={<CustomTooltip />} cursor={{ stroke: "hsl(var(--primary))", strokeWidth: 1, strokeOpacity: 0.3 }} />
                <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "monospace" }} />
                <ReferenceLine yAxisId="rev" x={monthlyData.find((d) => d.isCurrent)?.label} stroke="hsl(var(--primary))" strokeDasharray="4 4" strokeOpacity={0.5} label={{ value: "NOW", fill: "hsl(var(--primary))", fontSize: 9, fontFamily: "monospace" }} />
                <Area yAxisId="rev" type="monotone" dataKey="Revenue" stroke="hsl(var(--primary))" strokeWidth={2} fill="url(#revenueGrad)" dot={{ fill: "hsl(var(--primary))", r: 3, strokeWidth: 0 }} activeDot={{ r: 5, fill: "hsl(var(--primary))" }} />
                <Area yAxisId="mem" type="monotone" dataKey="Active Members" stroke="hsl(var(--secondary))" strokeWidth={1.5} fill="url(#membersGrad)" strokeDasharray="5 3" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyData} margin={{ top: 5, right: 10, left: 10, bottom: 0 }} barSize={8}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.5} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} interval={4} />
                <YAxis tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} tickFormatter={(v) => `GH₵${(v / 1000).toFixed(0)}k`} width={45} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "hsl(var(--primary))", fillOpacity: 0.05 }} />
                <Bar dataKey="Revenue" fill="hsl(var(--primary))" fillOpacity={0.8} radius={[2, 2, 0, 0]} />
                <ReferenceLine x={dailyData.find((d) => d.isToday)?.label} stroke="hsl(var(--secondary))" strokeDasharray="4 4" label={{ value: "Today", fill: "hsl(var(--secondary))", fontSize: 9 }} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Two columns: hourly check-ins + enrollment vs churn */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-border bg-card rounded-sm">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-xs">Check-in Activity (Today)</span>
          </div>
          <div className="p-4 h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourlyData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }} barSize={6}>
                <CartesianGrid strokeDasharray="2 2" stroke="hsl(var(--border))" strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 8, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} interval={5} />
                <YAxis tick={{ fontSize: 8, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "hsl(var(--primary))", fillOpacity: 0.05 }} />
                <Bar dataKey="Check-ins" fill="hsl(var(--secondary))" fillOpacity={0.85} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-border bg-card rounded-sm">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-xs">Enrollment vs Churn (12 Months)</span>
          </div>
          <div className="p-4 h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyData} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="2 2" stroke="hsl(var(--border))" strokeOpacity={0.4} />
                <XAxis dataKey="label" tick={{ fontSize: 8, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 8, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<CustomTooltip />} />
                <Line type="monotone" dataKey="New Members" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ fill: "hsl(var(--primary))", r: 2, strokeWidth: 0 }} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {transactionTable}
      {false && (
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-2 flex-wrap">
          <Banknote className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Transactions</span>
          {activeFilterCount > 0 && (
            <span className="text-[10px] font-mono text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-sm">
              filtered
            </span>
          )}
          {filteredPaystackOrders.length > 0 && (
            <span className="text-[10px] font-mono text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-sm flex items-center gap-1">
              <CreditCard className="h-2.5 w-2.5" /> {filteredPaystackOrders.length} Paystack
            </span>
          )}
          <span className="ml-auto text-xs font-mono text-muted-foreground">{transactions.length} records</span>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full">
            <thead className="sticky top-0 bg-card z-10">
              <tr className="border-b border-border">
                {["Txn ID", "Member", "Package / Item", "Amount", "Method", "Status", "Enrolled", ""].map((h) => (
                  <th key={h} className="text-left p-4 text-xs font-mono text-muted-foreground tracking-wider uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={8} className="p-8 text-center">
                  <div className="flex items-center justify-center gap-2 text-primary font-mono text-xs">
                    <RefreshCw className="h-3 w-3 animate-spin" /> Loading…
                  </div>
                </td></tr>
              )}

              {!isLoading && transactions.length === 0 && (
                <tr><td colSpan={8} className="p-8 text-center text-muted-foreground font-mono text-sm">
                  {activeFilterCount > 0 ? "No records match the current filters" : "No transactions recorded yet"}
                </td></tr>
              )}
              {transactions.map((t) => (
                <tr key={t.id} className={`border-b border-border/50 hover:bg-primary/5 transition-colors ${t.source === "paystack" ? "bg-primary/[0.02]" : ""}`}>
                  <td className="p-4 font-mono text-xs text-primary align-top">
                    {t.id}
                    {t.source === "paystack" && (
                      <div className="mt-1">
                        <span className="inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary">
                          <CreditCard className="h-2 w-2" /> Paystack
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-sm text-foreground font-medium align-top">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{t.member}</span>
                      {t.source === "member" && (
                        t.memberType === "renewed" ? (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400 flex-shrink-0">
                            Renewed
                          </span>
                        ) : (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary flex-shrink-0">
                            New Member
                          </span>
                        )
                      )}
                      {t.isGroupPrimary && (
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary/80 flex-shrink-0">
                          Primary Payer
                        </span>
                      )}
                    </div>
                    {t.joiners.map((j) => (
                      <div key={j.employeeNo} className="flex items-center gap-1.5 mt-1.5 pl-2 border-l border-amber-400/20">
                        <span className="text-xs font-mono text-muted-foreground">{j.name}</span>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400/80 flex-shrink-0">
                          Joiner
                        </span>
                        <span className={`text-[9px] font-mono ${j.status === "active" ? "text-primary/60" : "text-destructive/60"}`}>
                          {j.status}
                        </span>
                      </div>
                    ))}
                  </td>
                  <td className="p-4 text-sm text-muted-foreground align-top">{t.type || "—"}</td>
                  <td className="p-4 font-mono text-sm text-secondary font-bold align-top">
                    GH₵{t.amount.toLocaleString()}
                    {t.joiners.length > 0 && (
                      <div className="text-[9px] font-mono text-muted-foreground/50 font-normal mt-0.5">
                        covers {t.joiners.length + 1} member{t.joiners.length + 1 !== 1 ? "s" : ""}
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-xs font-mono text-muted-foreground align-top">
                    {t.source === "paystack" ? (
                      <div>
                        <span className="text-foreground">{channelLabel(t.channel)}</span>
                        <div className="text-[9px] text-muted-foreground/60 mt-0.5 max-w-[120px] truncate" title={t.paymentRef}>
                          {t.paymentRef}
                        </div>
                      </div>
                    ) : (
                      t.paymentMethod
                    )}
                  </td>
                  <td className="p-4 align-top">
                    <span className={`text-xs font-mono px-2 py-0.5 rounded-sm border ${t.status === "Paid" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="p-4 text-xs font-mono text-muted-foreground whitespace-nowrap align-top">{fmtEnrolledAt(t.enrolledAt)}</td>
                  <td className="p-4 align-top">
                    <button
                      onClick={() => printReceipt(t)}
                      title="Print receipt"
                      className="flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-primary border border-transparent hover:border-primary/40 px-2 py-1 rounded-sm transition-colors"
                    >
                      <Printer className="h-3 w-3" /> Receipt
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* ── Billing Alerts ────────────────────────────────────────────────── */}
      <div className="border border-border rounded-sm bg-card mt-6">
        {/* Section header */}
        <div className="p-5 border-b border-border flex items-center gap-2 flex-wrap">
          <AlertOctagon className="h-4 w-4 text-destructive" />
          <span className="font-display font-bold text-destructive tracking-wider uppercase text-sm">Billing Alerts</span>
          {allAlerts.filter((a) => !a.dismissed).length > 0 && (
            <span className="text-[10px] font-mono text-destructive bg-destructive/10 border border-destructive/30 px-2 py-0.5 rounded-sm">
              {allAlerts.filter((a) => !a.dismissed).length} active
            </span>
          )}
          {/* Filter toggle */}
          <div className="ml-auto flex items-center gap-1 border border-border rounded-sm overflow-hidden">
            {(["active", "all"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setAlertsFilter(f)}
                className={`px-3 py-1.5 text-[10px] font-mono tracking-wider transition-colors ${
                  alertsFilter === f
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {f === "active" ? "ACTIVE" : "ALL (INCL. DISMISSED)"}
              </button>
            ))}
          </div>
        </div>

        {/* Alert table */}
        <div className="overflow-x-auto">
          {alertsLoading ? (
            <div className="flex items-center justify-center gap-2 text-primary font-mono text-xs p-8">
              <Loader2 className="h-3 w-3 animate-spin" /> Loading alerts…
            </div>
          ) : visibleAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground font-mono text-sm">
              <CheckCircle2 className="h-5 w-5 text-primary/50" />
              {alertsFilter === "active" ? "No active billing alerts — all clear" : "No billing alerts recorded yet"}
            </div>
          ) : (
            <table className="w-full">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="border-b border-border">
                  {["Member", "Existing Sub (keep)", "Duplicate Sub (cancel)", "Detected", "Status", ""].map((h) => (
                    <th key={h} className="text-left p-4 text-xs font-mono text-muted-foreground tracking-wider uppercase whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleAlerts.map((alert) => (
                  <tr
                    key={alert.id}
                    className={`border-b border-border/50 transition-colors ${
                      alert.dismissed ? "opacity-50" : "hover:bg-destructive/5"
                    }`}
                  >
                    {/* Member */}
                    <td className="p-4 align-top">
                      <div className="text-sm font-medium text-foreground">{alert.memberName}</div>
                      {alert.memberEmail && (
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">{alert.memberEmail}</div>
                      )}
                      <div className="text-[10px] font-mono text-muted-foreground/50 mt-0.5">ID: {alert.memberId}</div>
                    </td>

                    {/* Existing code */}
                    <td className="p-4 align-top">
                      <code className="text-xs font-mono text-amber-400 bg-amber-400/10 px-2 py-1 rounded-sm border border-amber-400/20 whitespace-nowrap">
                        {alert.existingCode}
                      </code>
                    </td>

                    {/* Duplicate code */}
                    <td className="p-4 align-top">
                      <div className="flex items-start gap-1.5 flex-col">
                        <code className="text-xs font-mono text-destructive bg-destructive/10 px-2 py-1 rounded-sm border border-destructive/20 whitespace-nowrap">
                          {alert.duplicateCode}
                        </code>
                        <a
                          href="https://dashboard.paystack.com/#/subscriptions"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[9px] font-mono text-primary/60 hover:text-primary underline underline-offset-2 inline-flex items-center gap-0.5"
                        >
                          Cancel in Paystack <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    </td>

                    {/* Detected date */}
                    <td className="p-4 text-xs font-mono text-muted-foreground whitespace-nowrap align-top">
                      {new Date(alert.createdAt).toLocaleString()}
                    </td>

                    {/* Status */}
                    <td className="p-4 align-top">
                      {alert.dismissed ? (
                        <div>
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-sm border border-border bg-muted/30 text-muted-foreground">
                            <CheckCircle2 className="h-3 w-3" /> Dismissed
                          </span>
                          {alert.dismissedBy && (
                            <div className="text-[9px] font-mono text-muted-foreground/50 mt-1">
                              by {alert.dismissedBy}
                              {alert.dismissedAt && ` · ${new Date(alert.dismissedAt).toLocaleDateString()}`}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-sm border border-destructive/40 bg-destructive/10 text-destructive">
                          <span className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse" />
                          Action Required
                        </span>
                      )}
                    </td>

                    {/* Dismiss action */}
                    <td className="p-4 align-top">
                      {!alert.dismissed && (
                        <button
                          onClick={() => dismissAlert(alert.id)}
                          disabled={dismissingAlertId === alert.id}
                          className="flex items-center gap-1 text-[10px] font-mono px-2.5 py-1.5 rounded-sm border border-border text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          {dismissingAlertId === alert.id
                            ? <Loader2 className="h-3 w-3 animate-spin" />
                            : <X className="h-3 w-3" />
                          }
                          DISMISS
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {alertsFilter === "active" && allAlerts.filter((a) => a.dismissed).length > 0 && (
          <div className="px-5 py-3 border-t border-border text-[10px] font-mono text-muted-foreground/50 flex items-center gap-1">
            <span>{allAlerts.filter((a) => a.dismissed).length} dismissed alert{allAlerts.filter((a) => a.dismissed).length !== 1 ? "s" : ""} hidden —</span>
            <button onClick={() => setAlertsFilter("all")} className="underline underline-offset-2 hover:text-muted-foreground transition-colors">
              show all
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
