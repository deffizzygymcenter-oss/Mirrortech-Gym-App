import { useMemo, useState } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";
import { Banknote, TrendingUp, TrendingDown, ArrowUpRight, RefreshCw, Users, Activity } from "lucide-react";
import { useListMembers, useGetAttendanceStats, getListMembersQueryKey, getGetAttendanceStatsQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

const PACKAGE_PRICES: Record<string, number> = {
  "Monthly Basic": 2500,
  "Monthly Premium": 4500,
  "Quarterly": 10000,
  "Annual": 35000,
  "annual": 35000,
  "quarterly": 10000,
  "premium": 4500,
  "basic": 2500,
};

function inferPrice(packageName: string): number {
  if (!packageName) return 3000;
  const lower = packageName.toLowerCase();
  for (const [key, price] of Object.entries(PACKAGE_PRICES)) {
    if (lower.includes(key.toLowerCase())) return price;
  }
  const match = packageName.match(/[\d,]+/);
  if (match) return parseInt(match[0].replace(",", ""));
  return 3000;
}

function getLast12Months(): { key: string; label: string }[] {
  const months = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.toISOString().slice(0, 7);
    const label = d.toLocaleString("default", { month: "short", year: "2-digit" });
    months.push({ key, label });
  }
  return months;
}

function getLast30Days(): { key: string; label: string }[] {
  const days = [];
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.getDate().toString();
    days.push({ key, label });
  }
  return days;
}

interface TooltipProps {
  active?: boolean;
  payload?: { color: string; name: string; value: number }[];
  label?: string;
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

export default function FinancialsTab() {
  const [view, setView] = useState<"monthly" | "daily">("monthly");

  const { data: membersData, isLoading: membersLoading, refetch: refetchMembers } = useListMembers({
    query: { queryKey: getListMembersQueryKey(), refetchInterval: 30000 },
  });
  const { data: statsData, refetch: refetchStats } = useGetAttendanceStats({
    query: { queryKey: getGetAttendanceStatsQueryKey(), refetchInterval: 30000 },
  });

  const members = (membersData as { members?: { employeeNo: string; name: string; packageName?: string; startDate?: string; endDate?: string; computedStatus?: string }[] } | undefined)?.members ?? [];
  const attendanceStats = statsData as { checkInsToday?: number; byHour?: Record<string, number>; totalAllTime?: number } | undefined;

  const months = getLast12Months();
  const days = getLast30Days();
  const today = new Date().toISOString().slice(0, 10);
  const thisMonth = today.slice(0, 7);

  const monthlyData = useMemo(() => {
    const buckets: Record<string, { revenue: number; newMembers: number; active: number }> = {};
    months.forEach((m) => { buckets[m.key] = { revenue: 0, newMembers: 0, active: 0 }; });

    members.forEach((m) => {
      if (!m.startDate) return;
      const monthKey = m.startDate.slice(0, 7);
      if (buckets[monthKey]) {
        buckets[monthKey].revenue += inferPrice(m.packageName || "");
        buckets[monthKey].newMembers += 1;
      }
    });

    // Count active members per month (cumulative)
    let running = 0;
    return months.map((m) => {
      running += buckets[m.key].newMembers;
      return {
        label: m.label,
        Revenue: buckets[m.key].revenue,
        "New Members": buckets[m.key].newMembers,
        "Active Members": running,
        isCurrent: m.key === thisMonth,
      };
    });
  }, [members, months, thisMonth]);

  const dailyData = useMemo(() => {
    const buckets: Record<string, number> = {};
    days.forEach((d) => { buckets[d.key] = 0; });
    members.forEach((m) => {
      if (!m.startDate) return;
      const dayKey = m.startDate.slice(0, 10);
      if (buckets[dayKey] !== undefined) {
        buckets[dayKey] += inferPrice(m.packageName || "");
      }
    });
    return days.map((d) => ({
      label: d.label,
      Revenue: buckets[d.key],
      isToday: d.key === today,
    }));
  }, [members, days, today]);

  const hourlyData = useMemo(() => {
    const byHour = attendanceStats?.byHour ?? {};
    return Array.from({ length: 24 }, (_, h) => ({
      label: `${h.toString().padStart(2, "0")}:00`,
      "Check-ins": (byHour[h] as number) ?? 0,
    }));
  }, [attendanceStats]);

  const revenueToday = useMemo(
    () => members.filter((m) => m.startDate?.startsWith(today)).reduce((s, m) => s + inferPrice(m.packageName || ""), 0),
    [members, today],
  );
  const revenueThisMonth = useMemo(
    () => members.filter((m) => m.startDate?.startsWith(thisMonth)).reduce((s, m) => s + inferPrice(m.packageName || ""), 0),
    [members, thisMonth],
  );
  const revenueYTD = useMemo(
    () => members.filter((m) => m.startDate?.startsWith(new Date().getFullYear().toString())).reduce((s, m) => s + inferPrice(m.packageName || ""), 0),
    [members],
  );
  const activeMembers = useMemo(() => members.filter((m) => m.computedStatus === "active").length, [members]);
  const expiredMembers = useMemo(() => members.filter((m) => m.computedStatus === "expired").length, [members]);
  const churnRate = members.length > 0 ? Math.round((expiredMembers / members.length) * 100) : 0;

  const transactions = useMemo(
    () =>
      members
        .filter((m) => m.startDate)
        .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""))
        .slice(0, 20)
        .map((m, i) => ({
          id: `TXN-${String(i + 1).padStart(3, "0")}`,
          member: m.name || m.employeeNo,
          type: m.packageName || "Membership",
          amount: inferPrice(m.packageName || ""),
          status: m.computedStatus === "active" ? "Paid" : "Expired",
          date: m.startDate ?? "",
        })),
    [members],
  );

  const handleRefresh = () => { refetchMembers(); refetchStats(); };

  const kpis = [
    { label: "Revenue Today", value: `GH₵${revenueToday.toLocaleString()}`, icon: TrendingUp, color: "text-primary", sub: `${members.filter((m) => m.startDate?.startsWith(today)).length} new enrollments` },
    { label: "Revenue This Month", value: `GH₵${revenueThisMonth.toLocaleString()}`, icon: Banknote, color: "text-secondary", sub: `${members.filter((m) => m.startDate?.startsWith(thisMonth)).length} enrollments` },
    { label: "Churn Rate", value: `${churnRate}%`, icon: TrendingDown, color: churnRate > 20 ? "text-destructive" : "text-amber-400", sub: `${expiredMembers} expired members` },
    { label: "YTD Revenue", value: `GH₵${revenueYTD.toLocaleString()}`, icon: ArrowUpRight, color: "text-amber-400", sub: `${activeMembers} active members` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Financials & Ledger</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Live revenue tracking from member enrollment data</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          className="rounded-none border-border font-mono text-xs text-muted-foreground hover:text-primary hover:border-primary"
          data-testid="button-refresh-financials"
        >
          <RefreshCw className={`h-3 w-3 mr-1.5 ${membersLoading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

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

      {/* Main Revenue Chart */}
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-3">
          <TrendingUp className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Revenue Trend</span>
          <div className="ml-auto flex gap-1">
            {(["monthly", "daily"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                data-testid={`view-${v}`}
                className={`px-3 py-1 text-[10px] font-mono uppercase tracking-wider rounded-sm border transition-all ${view === v ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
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

      {/* Two columns: check-in activity + new enrollments bar */}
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

      {/* Transactions Table */}
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-2">
          <Banknote className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Recent Transactions</span>
          <span className="ml-auto text-xs font-mono text-muted-foreground">{transactions.length} records</span>
        </div>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full">
            <thead className="sticky top-0 bg-card z-10">
              <tr className="border-b border-border">
                {["Txn ID", "Member", "Package", "Amount", "Status", "Enrolled"].map((h) => (
                  <th key={h} className="text-left p-4 text-xs font-mono text-muted-foreground tracking-wider uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 && !membersLoading && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground font-mono text-sm">
                    No members enrolled yet — add members to see transactions
                  </td>
                </tr>
              )}
              {membersLoading && (
                <tr>
                  <td colSpan={6} className="p-8 text-center">
                    <div className="flex items-center justify-center gap-2 text-primary font-mono text-xs">
                      <RefreshCw className="h-3 w-3 animate-spin" /> Loading…
                    </div>
                  </td>
                </tr>
              )}
              {transactions.map((t) => (
                <tr key={t.id} className="border-b border-border/50 hover:bg-primary/5 transition-colors">
                  <td className="p-4 font-mono text-xs text-primary">{t.id}</td>
                  <td className="p-4 text-sm text-foreground font-medium">{t.member}</td>
                  <td className="p-4 text-sm text-muted-foreground">{t.type || "—"}</td>
                  <td className="p-4 font-mono text-sm text-secondary font-bold">GH₵{t.amount.toLocaleString()}</td>
                  <td className="p-4">
                    <span className={`text-xs font-mono px-2 py-0.5 rounded-sm border ${t.status === "Paid" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="p-4 text-xs font-mono text-muted-foreground">{t.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
