import { useMemo, useState } from "react";
import {
  ComposedChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import {
  TrendingUp,
  Users,
  Calendar,
  AlertTriangle,
  RefreshCw,
  Sliders,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
} from "lucide-react";
import {
  useListMembers,
  getListMembersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

// ─── Shared helpers ───────────────────────────────────────────────────────────

const PACKAGE_PRICES: Record<string, number> = {
  "monthly basic": 2500,
  "monthly premium": 4500,
  quarterly: 10000,
  annual: 35000,
};

function inferPrice(pkg?: string): number {
  if (!pkg) return 3000;
  const l = pkg.toLowerCase();
  for (const [k, v] of Object.entries(PACKAGE_PRICES)) if (l.includes(k)) return v;
  const m = pkg.match(/[\d,]+/);
  return m ? parseInt(m[0].replace(",", "")) : 3000;
}

function inferDurationMonths(pkg?: string): number {
  if (!pkg) return 1;
  const l = pkg.toLowerCase();
  if (l.includes("annual") || l.includes("yearly")) return 12;
  if (l.includes("quarterly") || l.includes("3 month")) return 3;
  return 1;
}

interface Member {
  id: string;
  name: string;
  employeeNo: string;
  packageName?: string;
  startDate?: string;
  endDate?: string;
  computedStatus?: string;
}

// ─── Tooltip ─────────────────────────────────────────────────────────────────

interface TTProps { active?: boolean; payload?: { color: string; name: string; value: number }[]; label?: string }
function CustomTooltip({ active, payload, label }: TTProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-card/95 backdrop-blur rounded-sm p-3 shadow-xl">
      <div className="text-xs font-mono text-muted-foreground mb-2 tracking-wider">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-xs">
          <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: p.color }} />
          <span className="font-mono text-muted-foreground">{p.name}:</span>
          <span className="font-display font-bold" style={{ color: p.color }}>
            {p.name === "Renewals" || p.name === "New Enrollments" ? p.value : `GH₵${Math.round(p.value).toLocaleString()}`}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function ForecastingTab() {
  const [renewalRate, setRenewalRate] = useState(75);
  const [growthRate, setGrowthRate] = useState(5);

  const queryClient = useQueryClient();
  const { data, isLoading, refetch } = useListMembers({
    query: {
      queryKey: getListMembersQueryKey(),
      staleTime: 30 * 60 * 1000,
      refetchInterval: 24 * 60 * 60 * 1000,
    },
  });
  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];

  // ── Derived facts ──────────────────────────────────────────────────────────
  const now = new Date();
  const thisMonthKey = now.toISOString().slice(0, 7);
  const todayKey = now.toISOString().slice(0, 10);

  const active = useMemo(() => members.filter((m) => m.computedStatus === "active"), [members]);
  const avgPrice = useMemo(() => {
    if (!active.length) return 3000;
    return active.reduce((s, m) => s + inferPrice(m.packageName), 0) / active.length;
  }, [active]);

  // Monthly enrollment buckets — last 6 months
  const last6 = useMemo(() => {
    const buckets: Record<string, number> = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets[d.toISOString().slice(0, 7)] = 0;
    }
    members.forEach((m) => {
      const k = m.startDate?.slice(0, 7);
      if (k && k in buckets) buckets[k]++;
    });
    return buckets;
  }, [members]);

  const avgNewPerMonth = useMemo(() => {
    const vals = Object.values(last6);
    const pastVals = vals.slice(0, 5); // exclude current (incomplete)
    return pastVals.length ? pastVals.reduce((s, v) => s + v, 0) / pastVals.length : 0;
  }, [last6]);

  // Renewals due in next 30 / 60 / 90 days
  const renewalsDueThisMonth = useMemo(
    () => active.filter((m) => m.endDate?.startsWith(thisMonthKey)).length,
    [active, thisMonthKey]
  );
  const renewalsDue30 = useMemo(() => {
    const cut = new Date(now); cut.setDate(cut.getDate() + 30);
    return active.filter((m) => {
      if (!m.endDate) return false;
      const d = new Date(m.endDate);
      return d >= now && d <= cut;
    });
  }, [active]);
  const renewalsDue60 = useMemo(() => {
    const cut = new Date(now); cut.setDate(cut.getDate() + 60);
    return active.filter((m) => {
      if (!m.endDate) return false;
      const d = new Date(m.endDate);
      return d >= now && d <= cut;
    }).length;
  }, [active]);

  const atRiskRevenue = useMemo(
    () => renewalsDue30.reduce((s, m) => s + inferPrice(m.packageName), 0),
    [renewalsDue30]
  );
  const projectedRenewalRevenue = Math.round(atRiskRevenue * (renewalRate / 100));

  // Projected MRR = active monthly-equivalent memberships × avg monthly price
  const projectedMRR = useMemo(() => {
    if (!active.length) return 0;
    return Math.round(active.reduce((s, m) => {
      const months = inferDurationMonths(m.packageName);
      return s + inferPrice(m.packageName) / months;
    }, 0));
  }, [active]);

  const prevMonthMembers = useMemo(() => {
    const prevKey = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);
    return members.filter((m) => m.startDate && m.startDate < prevKey + "-32").length;
  }, [members]);
  const momGrowth = prevMonthMembers > 0
    ? ((active.length - prevMonthMembers) / prevMonthMembers) * 100
    : 0;

  // ── 12-month chart: 6 historical + 6 projected ─────────────────────────────
  const chartData = useMemo(() => {
    const result = [];

    // Historical: 6 past months
    for (let i = 5; i >= 1; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toISOString().slice(0, 7);
      const label = d.toLocaleString("default", { month: "short", year: "2-digit" });
      const revenue = members
        .filter((m) => m.startDate?.startsWith(key))
        .reduce((s, m) => s + inferPrice(m.packageName), 0);
      result.push({ label, key, type: "historical", "Historical Revenue": revenue, "Projected Revenue": null, "Renewals": null, "New Enrollments": null });
    }

    // Current month
    const currentRevenue = members
      .filter((m) => m.startDate?.startsWith(thisMonthKey))
      .reduce((s, m) => s + inferPrice(m.packageName), 0);
    result.push({
      label: now.toLocaleString("default", { month: "short", year: "2-digit" }),
      key: thisMonthKey,
      type: "current",
      "Historical Revenue": currentRevenue,
      "Projected Revenue": null,
      "Renewals": renewalsDueThisMonth,
      "New Enrollments": Math.round(avgNewPerMonth),
    });

    // Future: 6 months
    let survivingBase = active.length;
    for (let i = 1; i <= 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const label = d.toLocaleString("default", { month: "short", year: "2-digit" });
      const key = d.toISOString().slice(0, 7);

      // estimate renewals expiring that month
      const renewalsThisMonth = active.filter((m) => m.endDate?.startsWith(key)).length;
      const renewed = Math.round(renewalsThisMonth * (renewalRate / 100));
      const churned = renewalsThisMonth - renewed;
      const newEnrollments = Math.round(avgNewPerMonth * (1 + (growthRate / 100) * i));
      survivingBase = Math.max(0, survivingBase - churned) + newEnrollments;

      const projectedRevenue = Math.round(survivingBase * (avgPrice / inferDurationMonths(active[0]?.packageName ?? "")));

      result.push({
        label,
        key,
        type: "projected",
        "Historical Revenue": null,
        "Projected Revenue": projectedRevenue,
        "Renewals": renewalsThisMonth,
        "New Enrollments": newEnrollments,
      });
    }

    return result;
  }, [members, active, avgPrice, renewalRate, growthRate, renewalsDueThisMonth, avgNewPerMonth, thisMonthKey]);

  // ── Renewals-due table ─────────────────────────────────────────────────────
  const renewalsTable = useMemo(() => {
    const cut = new Date(now); cut.setDate(cut.getDate() + 90);
    return active
      .filter((m) => {
        if (!m.endDate) return false;
        const d = new Date(m.endDate);
        return d >= now && d <= cut;
      })
      .map((m) => {
        const end = new Date(m.endDate!);
        const daysLeft = Math.ceil((end.getTime() - now.getTime()) / 86400000);
        return { ...m, daysLeft, renewalValue: inferPrice(m.packageName) };
      })
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .slice(0, 30);
  }, [active]);

  const kpis = [
    {
      label: "Projected MRR",
      value: `GH₵${projectedMRR.toLocaleString()}`,
      sub: `based on ${active.length} active members`,
      icon: TrendingUp,
      color: "text-primary",
      trend: momGrowth > 0 ? "up" : momGrowth < 0 ? "down" : null,
      trendVal: `${Math.abs(momGrowth).toFixed(1)}% MoM`,
    },
    {
      label: "Renewals Due (30d)",
      value: String(renewalsDue30.length),
      sub: `${renewalsDue60} in 60 days`,
      icon: Calendar,
      color: renewalsDue30.length > 10 ? "text-amber-400" : "text-secondary",
      trend: null,
      trendVal: `${renewalsDueThisMonth} this month`,
    },
    {
      label: "At-Risk Revenue",
      value: `GH₵${atRiskRevenue.toLocaleString()}`,
      sub: `if 0% renew in 30d`,
      icon: AlertTriangle,
      color: "text-destructive",
      trend: null,
      trendVal: `${renewalsDue30.length} members`,
    },
    {
      label: "Expected Renewal Rev",
      value: `GH₵${projectedRenewalRevenue.toLocaleString()}`,
      sub: `at ${renewalRate}% renewal rate`,
      icon: ArrowUpRight,
      color: "text-amber-400",
      trend: null,
      trendVal: `GH₵${(atRiskRevenue - projectedRenewalRevenue).toLocaleString()} at risk`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Revenue Forecasting</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            6-month projection · {active.length} active members · avg GH₵{Math.round(avgPrice).toLocaleString()} / enrollment
          </p>
        </div>
        <button
          onClick={() => { refetch(); queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() }); }}
          className="border border-border rounded-sm px-3 py-1.5 text-[10px] font-mono text-muted-foreground hover:text-primary hover:border-primary flex items-center gap-1.5 transition-all"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="border border-border bg-card rounded-sm p-5 group hover:border-primary/30 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">{k.label}</span>
              <k.icon className={`h-4 w-4 ${k.color}`} />
            </div>
            <div className={`text-2xl font-display font-bold ${k.color}`}>{k.value}</div>
            <div className="flex items-center gap-1 mt-1">
              {k.trend === "up" && <ArrowUpRight className="h-3 w-3 text-primary" />}
              {k.trend === "down" && <ArrowDownRight className="h-3 w-3 text-destructive" />}
              <span className="text-[10px] font-mono text-muted-foreground">{k.trendVal}</span>
            </div>
            <div className="text-[10px] font-mono text-muted-foreground/50 mt-0.5">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Assumption sliders */}
      <div className="border border-border bg-card rounded-sm p-5">
        <div className="flex items-center gap-2 mb-4">
          <Sliders className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Forecast Assumptions</span>
          <span className="ml-auto text-[10px] font-mono text-muted-foreground">Drag to adjust — chart updates live</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-mono text-muted-foreground tracking-wider uppercase">Renewal Rate</label>
              <span className={`font-display font-bold text-lg ${renewalRate >= 70 ? "text-primary" : renewalRate >= 50 ? "text-amber-400" : "text-destructive"}`}>
                {renewalRate}%
              </span>
            </div>
            <input
              type="range"
              min={10} max={100} step={5}
              value={renewalRate}
              onChange={(e) => setRenewalRate(Number(e.target.value))}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
              style={{ accentColor: "hsl(var(--primary))" }}
              data-testid="slider-renewal-rate"
            />
            <div className="flex justify-between text-[10px] font-mono text-muted-foreground/40">
              <span>10% (high churn)</span>
              <span>100% (all renew)</span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-mono text-muted-foreground tracking-wider uppercase">Monthly Growth Rate</label>
              <span className={`font-display font-bold text-lg ${growthRate > 0 ? "text-secondary" : growthRate < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                {growthRate > 0 ? "+" : ""}{growthRate}%
              </span>
            </div>
            <input
              type="range"
              min={-10} max={20} step={1}
              value={growthRate}
              onChange={(e) => setGrowthRate(Number(e.target.value))}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
              style={{ accentColor: "hsl(var(--secondary))" }}
              data-testid="slider-growth-rate"
            />
            <div className="flex justify-between text-[10px] font-mono text-muted-foreground/40">
              <span>-10% (declining)</span>
              <span>+20% (high growth)</span>
            </div>
          </div>
        </div>

        {/* Assumption summary */}
        <div className="mt-4 pt-4 border-t border-border flex flex-wrap gap-4 text-xs font-mono text-muted-foreground">
          <span>Avg new/month: <span className="text-foreground font-bold">{Math.round(avgNewPerMonth)}</span></span>
          <span>Avg enrollment value: <span className="text-foreground font-bold">GH₵{Math.round(avgPrice).toLocaleString()}</span></span>
          <span>Projected losses (30d): <span className="text-destructive font-bold">GH₵{(atRiskRevenue - projectedRenewalRevenue).toLocaleString()}</span></span>
          <span>Projected 6-mo revenue: <span className="text-primary font-bold">
            GH₵{(chartData.filter((d) => d.type === "projected").reduce((s, d) => s + (d["Projected Revenue"] as number ?? 0), 0)).toLocaleString()}
          </span></span>
        </div>
      </div>

      {/* 12-month chart */}
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Revenue Projection — Historical + 6-Month Forecast</span>
        </div>
        <div className="p-5 h-80">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="histGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="projGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--secondary))" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="hsl(var(--secondary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.5} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }}
                axisLine={false} tickLine={false}
              />
              <YAxis
                yAxisId="rev"
                tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }}
                axisLine={false} tickLine={false}
                tickFormatter={(v) => `GH₵${(v / 1000).toFixed(0)}k`}
                width={48}
              />
              <YAxis
                yAxisId="count"
                orientation="right"
                tick={{ fontSize: 10, fontFamily: "monospace", fill: "hsl(var(--muted-foreground))" }}
                axisLine={false} tickLine={false}
                width={28}
                allowDecimals={false}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ stroke: "hsl(var(--primary))", strokeWidth: 1, strokeOpacity: 0.3 }} />
              <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "monospace" }} />

              {/* Divider at current month */}
              <ReferenceLine
                yAxisId="rev"
                x={chartData.find((d) => d.type === "current")?.label}
                stroke="hsl(var(--primary))"
                strokeDasharray="6 3"
                strokeOpacity={0.5}
                label={{ value: "NOW", fill: "hsl(var(--primary))", fontSize: 9, fontFamily: "monospace", position: "insideTopLeft" }}
              />

              <Area
                yAxisId="rev"
                type="monotone"
                dataKey="Historical Revenue"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                fill="url(#histGrad)"
                dot={{ fill: "hsl(var(--primary))", r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                connectNulls
              />
              <Area
                yAxisId="rev"
                type="monotone"
                dataKey="Projected Revenue"
                stroke="hsl(var(--secondary))"
                strokeWidth={2}
                strokeDasharray="6 3"
                fill="url(#projGrad)"
                dot={{ fill: "hsl(var(--secondary))", r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                connectNulls
              />
              <Bar
                yAxisId="count"
                dataKey="Renewals"
                fill="hsl(var(--amber-400, 251 191 36))"
                fillOpacity={0.5}
                barSize={6}
                radius={[2, 2, 0, 0]}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="px-5 pb-4 flex flex-wrap gap-4 text-[10px] font-mono text-muted-foreground border-t border-border pt-3">
          <span className="flex items-center gap-1.5"><div className="w-3 h-0.5 bg-primary" /> Actual revenue</span>
          <span className="flex items-center gap-1.5"><div className="w-3 h-0.5 bg-secondary border-dashed" style={{ borderTop: "1px dashed" }} /> Projected revenue</span>
          <span className="flex items-center gap-1.5"><div className="w-2 h-2 bg-amber-400/50 rounded-sm" /> Renewals due</span>
          <span className="ml-auto">Renewal rate: <span className="text-primary font-bold">{renewalRate}%</span> · Growth: <span className="text-secondary font-bold">{growthRate > 0 ? "+" : ""}{growthRate}%/mo</span></span>
        </div>
      </div>

      {/* Renewals-due table */}
      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-2">
          <Clock className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Upcoming Renewals (Next 90 Days)</span>
          <span className="ml-auto text-xs font-mono text-muted-foreground">{renewalsTable.length} members</span>
        </div>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          {renewalsTable.length === 0 ? (
            <div className="p-10 text-center">
              <Users className="h-8 w-8 text-muted-foreground/20 mx-auto mb-3" />
              <div className="font-mono text-sm text-muted-foreground">No renewals due in the next 90 days</div>
            </div>
          ) : (
            <table className="w-full">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="border-b border-border">
                  {["Member", "Package", "Renewal Value", "Expires", "Days Left", "Urgency"].map((h) => (
                    <th key={h} className="text-left p-4 text-[10px] font-mono text-muted-foreground tracking-wider uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {renewalsTable.map((m) => {
                  const urgent = m.daysLeft <= 7;
                  const warning = m.daysLeft <= 30;
                  return (
                    <tr key={m.id} className={`border-b border-border/50 transition-colors ${urgent ? "hover:bg-destructive/5" : warning ? "hover:bg-amber-400/5" : "hover:bg-primary/5"}`}>
                      <td className="p-4">
                        <div className="font-medium text-sm text-foreground">{m.name}</div>
                        <div className="text-[10px] font-mono text-muted-foreground/60">{m.employeeNo}</div>
                      </td>
                      <td className="p-4 text-sm font-mono text-muted-foreground">{m.packageName || "—"}</td>
                      <td className="p-4 font-mono text-sm text-secondary font-bold">GH₵{m.renewalValue.toLocaleString()}</td>
                      <td className="p-4 text-xs font-mono text-muted-foreground">
                        {new Date(m.endDate!).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })}
                      </td>
                      <td className="p-4">
                        <span className={`font-mono text-sm font-bold ${urgent ? "text-destructive" : warning ? "text-amber-400" : "text-foreground"}`}>
                          {m.daysLeft === 0 ? "Today" : m.daysLeft === 1 ? "1 day" : `${m.daysLeft}d`}
                        </span>
                      </td>
                      <td className="p-4">
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-sm border ${
                          urgent
                            ? "bg-destructive/10 text-destructive border-destructive/30"
                            : warning
                            ? "bg-amber-400/10 text-amber-400 border-amber-400/30"
                            : "bg-primary/10 text-primary border-primary/30"
                        }`}>
                          {urgent ? "CRITICAL" : warning ? "WARNING" : "UPCOMING"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
