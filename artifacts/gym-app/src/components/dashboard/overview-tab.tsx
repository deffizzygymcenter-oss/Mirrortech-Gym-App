import { useGetAttendanceStats, useGetMemberStats } from "@workspace/api-client-react";
import {
  Activity, Users, UserCheck, AlertTriangle, Clock, ShieldAlert,
  ArrowRight, Banknote, TrendingUp, TrendingDown, Megaphone,
  Bell, BellOff, CalendarClock, BarChart3, Send,
} from "lucide-react";
import { useExpiringMembers } from "./expiry-alert-banner";
import { useMemo } from "react";
import { useMemberSummaries } from "@/hooks/use-member-summaries";

/* ── helpers ── */
const PACKAGE_PRICES: Record<string, number> = {
  "monthly basic": 2500,
  "monthly premium": 4500,
  "quarterly": 10000,
  "annual": 35000,
};
function inferPrice(pkg: string): number {
  if (!pkg) return 3000;
  const lower = pkg.toLowerCase();
  for (const [k, v] of Object.entries(PACKAGE_PRICES)) {
    if (lower.includes(k)) return v;
  }
  const m = pkg.match(/[\d,]+/);
  if (m) return parseInt(m[0].replace(",", ""));
  return 3000;
}
function cedi(n: number) {
  if (n >= 1_000_000) return `GH₵${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `GH₵${(n / 1_000).toFixed(1)}K`;
  return `GH₵${n.toLocaleString()}`;
}
function urgencyColor(days: number) {
  if (days <= 2) return { text: "text-destructive", bg: "bg-destructive/10", border: "border-destructive/40", badge: "bg-destructive/20 text-destructive border-destructive/40" };
  if (days <= 4) return { text: "text-amber-400", bg: "bg-amber-400/10", border: "border-amber-400/40", badge: "bg-amber-400/20 text-amber-400 border-amber-400/40" };
  return { text: "text-yellow-400", bg: "bg-yellow-400/5", border: "border-yellow-400/30", badge: "bg-yellow-400/20 text-yellow-400 border-yellow-400/30" };
}

/* ── Glow styles for Forge × Neon stat numbers ── */
const GLOW_YELLOW  = { color: "#FACC15", textShadow: "0 0 30px rgba(250,204,21,0.7), 0 0 60px rgba(250,204,21,0.3)" };
const GLOW_AMBER   = { color: "#F59E0B", textShadow: "0 0 24px rgba(245,158,11,0.6), 0 0 48px rgba(245,158,11,0.25)" };
const GLOW_RED     = { color: "#EF4444", textShadow: "0 0 24px rgba(239,68,68,0.6), 0 0 48px rgba(239,68,68,0.25)" };
const GLOW_GREEN   = { color: "#4ade80", textShadow: "0 0 24px rgba(74,222,128,0.5), 0 0 48px rgba(74,222,128,0.2)" };
const GLOW_BLUE    = { color: "#60a5fa", textShadow: "0 0 24px rgba(96,165,250,0.5), 0 0 48px rgba(96,165,250,0.2)" };

/* ── Forge×Neon stat card ── */
interface StatCardProps {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  accent?: "primary" | "destructive" | "amber" | "secondary" | "blue" | "green";
  onClick?: () => void;
  trend?: "up" | "down" | "neutral";
}
function StatCard({ label, value, sub, icon, accent = "primary", onClick, trend }: StatCardProps) {
  const glowMap: Record<string, React.CSSProperties> = {
    primary:     GLOW_YELLOW,
    secondary:   GLOW_AMBER,
    amber:       GLOW_AMBER,
    destructive: GLOW_RED,
    blue:        GLOW_BLUE,
    green:       GLOW_GREEN,
  };

  const iconColorMap: Record<string, string> = {
    primary:     "text-primary",
    destructive: "text-destructive",
    amber:       "text-amber-400",
    secondary:   "text-secondary",
    blue:        "text-blue-400",
    green:       "text-green-400",
  };

  const cardStyle: React.CSSProperties = {
    borderLeft: "4px solid #F59E0B",
    boxShadow: "0 0 20px rgba(245,158,11,0.06)",
  };

  const subColorMap: Record<string, string> = {
    primary:     "text-primary/70",
    destructive: "text-destructive/70",
    amber:       "text-amber-400/70",
    secondary:   "text-secondary/70",
    blue:        "text-blue-400/70",
    green:       "text-green-400/70",
  };

  return (
    <div
      onClick={onClick}
      className={`group relative bg-[#0a0a0a] border border-border/60 p-5 transition-all duration-200 hover:border-primary/40 ${onClick ? "cursor-pointer select-none" : ""}`}
      style={cardStyle}
    >
      <div className="flex items-start justify-between mb-3">
        <div className={`${iconColorMap[accent]} opacity-80 group-hover:opacity-100 transition-opacity`}>{icon}</div>
        <div className="flex items-center gap-1.5">
          {trend === "up" && <TrendingUp className="h-3 w-3 text-green-400" />}
          {trend === "down" && <TrendingDown className="h-3 w-3 text-destructive" />}
          {onClick && (
            <ArrowRight className="h-3 w-3 text-muted-foreground/30 group-hover:text-primary/60 group-hover:translate-x-0.5 transition-all" />
          )}
        </div>
      </div>
      {/* Glowing number — the Neon part */}
      <div
        className="text-4xl font-display font-black tracking-tight"
        style={glowMap[accent]}
      >
        {value}
      </div>
      <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest mt-1.5">{label}</div>
      {sub && <div className={`font-mono text-[10px] mt-1 ${subColorMap[accent]} opacity-80`}>{sub}</div>}
    </div>
  );
}

/* ── Section header ── */
function SectionHeader({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string; accent?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="text-primary opacity-80">{icon}</div>
      <div>
        <h3 className="font-display font-bold text-sm tracking-widest text-foreground uppercase">{title}</h3>
        {sub && <p className="font-mono text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
      </div>
      <div className="flex-1 h-px bg-border/50 ml-2" />
    </div>
  );
}

/* ── Main Component ── */
export default function OverviewTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const nav = (tab: string) => onNavigate?.(tab);

  const { data: attendanceStats } = useGetAttendanceStats();
  const { data: memberStats } = useGetMemberStats();
  const { data: membersData } = useMemberSummaries();
  const expiring7  = useExpiringMembers(7);
  const expiring14 = useExpiringMembers(14);
  const expiring30 = useExpiringMembers(30);

  const critical = expiring7.filter((m) => m.daysLeft <= 2);
  const warning  = expiring7.filter((m) => m.daysLeft > 2 && m.daysLeft <= 4);
  const upcoming = expiring7.filter((m) => m.daysLeft > 4);

  /* ── Financial calculations ── */
  const finStats = useMemo(() => {
    const members = (membersData as unknown as { members?: { startDate: string; endDate: string; packageName: string }[] })?.members ?? [];
    const now = new Date();
    const thisMonthKey = now.toISOString().slice(0, 7);
    const thisYearKey  = now.getFullYear().toString();

    let revenueMonth = 0;
    let revenueYear  = 0;
    let revenueActive = 0;

    for (const m of members) {
      const price = inferPrice(m.packageName ?? "");
      const isActive = m.endDate && new Date(m.endDate) >= now;
      if (m.startDate?.startsWith(thisMonthKey)) revenueMonth += price;
      if (m.startDate?.startsWith(thisYearKey))  revenueYear  += price;
      if (isActive) revenueActive += price;
    }

    const revenueAtRisk = expiring30.reduce((s, m) => s + inferPrice((m as unknown as { packageName?: string }).packageName ?? ""), 0);
    const activeCount = memberStats?.active ?? 0;
    const avgRevPerMember = activeCount > 0 ? Math.round(revenueActive / activeCount) : 0;

    return { revenueMonth, revenueYear, revenueAtRisk, avgRevPerMember };
  }, [membersData, memberStats, expiring30]);

  const renewalNeedingAttention = expiring14.length;
  const criticalExpiry = expiring7.filter((m) => m.daysLeft <= 3).length;

  return (
    <div className="space-y-10">
      {/* Page header — Forge style */}
      <div className="pb-4" style={{ borderBottom: "2px solid rgba(245,158,11,0.30)" }}>
        <h2
          className="text-3xl font-display font-black tracking-tight text-white uppercase"
          style={{ textShadow: "0 0 40px rgba(245,158,11,0.15)" }}
        >
          COMMAND CENTER
        </h2>
        <p className="text-muted-foreground font-mono text-sm mt-1">
          System status: <span className="text-primary" style={{ textShadow: "0 0 10px rgba(245,158,11,0.5)" }}>ONLINE</span>
        </p>
      </div>

      {/* ── GYM HEALTH ── */}
      <div className="space-y-3">
        <SectionHeader
          icon={<Activity className="h-4 w-4" />}
          title="Gym Health"
          sub="Click any card to open its module"
        />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Today's Check-ins"
            value={attendanceStats?.today ?? 0}
            sub={`${(attendanceStats as unknown as Record<string, unknown>)?.uniqueMembersToday as number ?? 0} unique members`}
            icon={<Activity className="h-5 w-5" />}
            accent="primary"
            trend="up"
            onClick={() => nav("attendance")}
          />
          <StatCard
            label="Active Members"
            value={memberStats?.active ?? 0}
            sub={`Out of ${memberStats?.total ?? 0} total`}
            icon={<UserCheck className="h-5 w-5" />}
            accent="secondary"
            onClick={() => nav("members")}
          />
          <StatCard
            label="Expired Members"
            value={memberStats?.expired ?? 0}
            sub={`${(attendanceStats as unknown as Record<string, unknown>)?.expiredAlertsToday as number ?? 0} attempted entry today`}
            icon={<AlertTriangle className="h-5 w-5" />}
            accent="destructive"
            trend={((memberStats?.expired ?? 0) > 0) ? "down" : "neutral"}
            onClick={() => nav("members")}
          />
          <StatCard
            label="New This Month"
            value={memberStats?.newThisMonth ?? 0}
            sub="fresh enrollments"
            icon={<Users className="h-5 w-5" />}
            accent="blue"
            trend="up"
            onClick={() => nav("onboarding")}
          />
        </div>
      </div>

      {/* ── FINANCIAL STATUS ── */}
      <div className="space-y-3">
        <SectionHeader
          icon={<Banknote className="h-4 w-4 text-green-400" />}
          title="Financial Status"
          sub="Revenue estimates based on member packages — click to open Financials"
        />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Revenue This Month"
            value={cedi(finStats.revenueMonth)}
            sub="new enrollments collected"
            icon={<Banknote className="h-5 w-5" />}
            accent="green"
            trend="up"
            onClick={() => nav("financials")}
          />
          <StatCard
            label="Revenue This Year"
            value={cedi(finStats.revenueYear)}
            sub="year-to-date enrollments"
            icon={<BarChart3 className="h-5 w-5" />}
            accent="green"
            onClick={() => nav("financials")}
          />
          <StatCard
            label="Avg. per Active Member"
            value={cedi(finStats.avgRevPerMember)}
            sub="across all active packages"
            icon={<TrendingUp className="h-5 w-5" />}
            accent="primary"
            onClick={() => nav("forecasting")}
          />
          <StatCard
            label="Revenue at Risk"
            value={cedi(finStats.revenueAtRisk)}
            sub={`${expiring30.length} memberships expire in 30d`}
            icon={<TrendingDown className="h-5 w-5" />}
            accent={finStats.revenueAtRisk > 50000 ? "destructive" : "amber"}
            trend="down"
            onClick={() => nav("forecasting")}
          />
        </div>
      </div>

      {/* ── MARKETING PULSE ── */}
      <div className="space-y-3">
        <SectionHeader
          icon={<Megaphone className="h-4 w-4 text-amber-400" />}
          title="Marketing Pulse"
          sub="Renewal pipeline — click to manage reminders"
        />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Expiring in 7 Days"
            value={expiring7.length}
            sub={criticalExpiry > 0 ? `${criticalExpiry} critical (≤3 days)` : "No critical expirations"}
            icon={<Bell className="h-5 w-5" />}
            accent={expiring7.length > 0 ? "destructive" : "green"}
            trend={expiring7.length > 0 ? "down" : "neutral"}
            onClick={() => nav("marketing")}
          />
          <StatCard
            label="Expiring in 14 Days"
            value={expiring14.length}
            sub="needs reminder outreach"
            icon={<CalendarClock className="h-5 w-5" />}
            accent={renewalNeedingAttention > 5 ? "amber" : "primary"}
            onClick={() => nav("marketing")}
          />
          <StatCard
            label="Expiring in 30 Days"
            value={expiring30.length}
            sub="full renewal pipeline"
            icon={<Send className="h-5 w-5" />}
            accent="secondary"
            onClick={() => nav("marketing")}
          />
          <StatCard
            label="Clear Members"
            value={(memberStats?.active ?? 0) - expiring30.length < 0 ? 0 : (memberStats?.active ?? 0) - expiring30.length}
            sub="active — not expiring in 30d"
            icon={<BellOff className="h-5 w-5" />}
            accent="green"
            trend="up"
            onClick={() => nav("members")}
          />
        </div>
      </div>

      {/* ── EXPIRING SOON PANEL ── */}
      {expiring7.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <h3 className="font-display font-bold text-sm tracking-wider text-foreground uppercase">Expiring Within 7 Days</h3>
            <span className="ml-auto flex items-center gap-3 text-xs font-mono">
              {critical.length > 0 && (
                <span className="flex items-center gap-1 text-destructive">
                  <span className="w-1.5 h-1.5 rounded-full bg-destructive inline-block" />
                  {critical.length} critical
                </span>
              )}
              {warning.length > 0 && (
                <span className="flex items-center gap-1 text-amber-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
                  {warning.length} warning
                </span>
              )}
              {upcoming.length > 0 && (
                <span className="flex items-center gap-1 text-yellow-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 inline-block" />
                  {upcoming.length} upcoming
                </span>
              )}
              <button
                onClick={() => nav("marketing")}
                className="flex items-center gap-1 text-primary hover:text-primary/80 ml-2 transition-colors"
              >
                Send Reminders <ArrowRight className="h-3 w-3" />
              </button>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {expiring7.map((m) => {
              const c = urgencyColor(m.daysLeft);
              return (
                <div
                  key={m.id}
                  className={`border p-4 flex items-start gap-3 transition-all ${c.bg} ${c.border}`}
                >
                  <div
                    className={`w-9 h-9 flex items-center justify-center flex-shrink-0 font-display font-bold text-sm border cursor-pointer hover:brightness-110 ${c.bg} ${c.border} ${c.text}`}
                    onClick={() => nav("members")}
                  >
                    {(m.name || "?").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className="cursor-pointer hover:opacity-80"
                        onClick={() => nav("members")}
                      >
                        <div className="font-display font-bold text-foreground text-sm truncate">{m.name}</div>
                        <div className={`font-mono text-[10px] ${c.text} mt-0.5`}>{m.employeeNo}</div>
                      </div>
                      <span className={`flex-shrink-0 px-2 py-0.5 border text-[10px] font-mono font-bold ${c.badge}`}>
                        {m.daysLeft === 0 ? "EXPIRES TODAY" : m.daysLeft === 1 ? "1 DAY LEFT" : `${m.daysLeft} DAYS`}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Clock className={`h-3 w-3 ${c.text} flex-shrink-0`} />
                      <span className="text-xs font-mono text-muted-foreground truncate">
                        {m.packageName || "Membership"} — expires {new Date(m.endDate).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })}
                      </span>
                    </div>
                    <div className="mt-3 pt-3 border-t border-border/30">
                      <button
                        onClick={() => nav("onboarding")}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 transition-colors font-mono text-[10px] font-bold"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
                        Renew Membership
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty expiry state */}
      {expiring7.length === 0 && (
        <div
          className="border bg-[#0a0a0a] p-6 flex items-center gap-4"
          style={{ borderColor: "rgba(245,158,11,0.20)" }}
        >
          <div className="w-10 h-10 bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
            <ShieldAlert className="h-5 w-5 text-primary" />
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-foreground">No Upcoming Expirations</div>
            <div className="font-mono text-xs text-muted-foreground mt-0.5">All active members are clear for the next 7 days</div>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <div
              className="w-2 h-2 rounded-full bg-primary animate-pulse"
              style={{ boxShadow: "0 0 6px rgba(245,158,11,0.8)" }}
            />
            <span className="text-[10px] font-mono text-primary/70 tracking-widest">ALL CLEAR</span>
          </div>
        </div>
      )}
    </div>
  );
}
