import { useGetAttendanceStats, useGetMemberStats } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, Users, UserCheck, AlertTriangle, Clock, ShieldAlert } from "lucide-react";
import { useExpiringMembers } from "./expiry-alert-banner";

function urgencyColor(days: number) {
  if (days <= 2) return { text: "text-destructive", bg: "bg-destructive/10", border: "border-destructive/40", badge: "bg-destructive/20 text-destructive border-destructive/40" };
  if (days <= 4) return { text: "text-amber-400", bg: "bg-amber-400/10", border: "border-amber-400/40", badge: "bg-amber-400/20 text-amber-400 border-amber-400/40" };
  return { text: "text-yellow-400", bg: "bg-yellow-400/5", border: "border-yellow-400/30", badge: "bg-yellow-400/20 text-yellow-400 border-yellow-400/30" };
}

export default function OverviewTab() {
  const { data: attendanceStats } = useGetAttendanceStats();
  const { data: memberStats } = useGetMemberStats();
  const expiring = useExpiringMembers(7);

  const critical = expiring.filter((m) => m.daysLeft <= 2);
  const warning  = expiring.filter((m) => m.daysLeft > 2 && m.daysLeft <= 4);
  const upcoming = expiring.filter((m) => m.daysLeft > 4);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-3xl font-display font-bold tracking-tight text-white">COMMAND CENTER</h2>
        <p className="text-muted-foreground font-mono text-sm mt-1">System status: ONLINE</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-card/50 border-primary/20 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider font-mono">Today's Check-ins</CardTitle>
            <Activity className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-display font-bold text-white">{attendanceStats?.today || 0}</div>
            <p className="text-xs text-primary/80 mt-1 font-mono">
              {(attendanceStats as unknown as Record<string, unknown>)?.["uniqueMembersToday"] as number || 0} unique members
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-primary/20 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider font-mono">Active Members</CardTitle>
            <UserCheck className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-display font-bold text-white">{memberStats?.active || 0}</div>
            <p className="text-xs text-muted-foreground mt-1 font-mono">Out of {memberStats?.total || 0} total</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-destructive/30 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider font-mono">Expired Members</CardTitle>
            <AlertTriangle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-display font-bold text-destructive">{memberStats?.expired || 0}</div>
            <p className="text-xs text-destructive/80 mt-1 font-mono">
              {(attendanceStats as unknown as Record<string, unknown>)?.["expiredAlertsToday"] as number || 0} attempted entry today
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-secondary/20 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider font-mono">New This Month</CardTitle>
            <Users className="h-4 w-4 text-secondary" />
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-display font-bold text-white">{memberStats?.newThisMonth || 0}</div>
            <p className="text-xs text-muted-foreground mt-1 font-mono">fresh enrollments</p>
          </CardContent>
        </Card>
      </div>

      {/* Expiring Soon Panel */}
      {expiring.length > 0 && (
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
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {expiring.map((m) => {
              const c = urgencyColor(m.daysLeft);
              return (
                <div
                  key={m.id}
                  className={`rounded-sm border p-4 flex items-start gap-3 transition-colors ${c.bg} ${c.border}`}
                >
                  {/* Avatar */}
                  <div className={`w-9 h-9 rounded-sm flex items-center justify-center flex-shrink-0 font-display font-bold text-sm border ${c.bg} ${c.border} ${c.text}`}>
                    {(m.name || "?").slice(0, 2).toUpperCase()}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-foreground text-sm truncate">{m.name}</div>
                        <div className={`font-mono text-[10px] ${c.text} mt-0.5`}>{m.employeeNo}</div>
                      </div>
                      <span className={`flex-shrink-0 px-2 py-0.5 rounded-sm border text-[10px] font-mono font-bold ${c.badge}`}>
                        {m.daysLeft === 0 ? "EXPIRES TODAY" : m.daysLeft === 1 ? "1 DAY LEFT" : `${m.daysLeft} DAYS`}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <Clock className={`h-3 w-3 ${c.text} flex-shrink-0`} />
                      <span className="text-xs font-mono text-muted-foreground truncate">
                        {m.packageName || "Membership"} — expires {new Date(m.endDate).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty expiry state */}
      {expiring.length === 0 && (
        <div className="border border-border/50 bg-card/30 rounded-sm p-6 flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0">
            <ShieldAlert className="h-5 w-5 text-primary" />
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-foreground">No Upcoming Expirations</div>
            <div className="font-mono text-xs text-muted-foreground mt-0.5">All active members are clear for the next 7 days</div>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="text-[10px] font-mono text-primary/60 tracking-widest">ALL CLEAR</span>
          </div>
        </div>
      )}
    </div>
  );
}
