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
import {
  UserCheck,
  Download,
  TrendingUp,
  Calendar,
  Clock,
  Activity,
  LogIn,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";

export interface HistoryTarget {
  employeeNo: string;
  name: string;
}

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

export function MemberHistorySheet({
  target,
  open,
  onClose,
}: {
  target: HistoryTarget | null;
  open: boolean;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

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

  const name = target?.name || target?.employeeNo || "Member";

  function downloadCSV() {
    if (history.length === 0) return;
    const header =
      "timestamp,employeeNo,name,direction,deviceName,credentialType,membershipStatus\n";
    const rows = history
      .map(
        (r) =>
          `${r.timestamp},${r.employeeNo},"${(r.name || "").replace(/"/g, "")}",${r.direction},"${(r.deviceName || "").replace(/"/g, "")}",${r.credentialType || ""},${r.membershipStatus || ""}`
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

  /* stats */
  const total = history.length;
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisWeek = history.filter((r) => new Date(r.timestamp) >= startOfWeek).length;
  const thisMonth = history.filter((r) => new Date(r.timestamp) >= startOfMonth).length;
  const lastSeen = history[0]?.timestamp ?? null;

  const byHour = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    count: history.filter(
      (r) => r.direction === "entry" && new Date(r.timestamp).getHours() === h
    ).length,
  }));
  const maxHourCount = Math.max(...byHour.map((b) => b.count), 1);
  const peakHour = byHour.reduce((a, b) => (b.count > a.count ? b : a), byHour[0]);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg bg-card border-border p-0 flex flex-col"
      >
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
                {target?.employeeNo} · Attendance History
              </SheetDescription>
            </div>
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
          </div>
        </SheetHeader>

        <ScrollArea className="flex-1">
          <div className="p-6 space-y-6">
            {/* Stats */}
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Total Visits", value: loading ? "—" : total, Icon: TrendingUp },
                { label: "This Month", value: loading ? "—" : thisMonth, Icon: Calendar },
                { label: "This Week", value: loading ? "—" : thisWeek, Icon: Clock },
                {
                  label: "Last Seen",
                  value: lastSeen
                    ? new Date(lastSeen).toLocaleDateString([], {
                        month: "short",
                        day: "numeric",
                      })
                    : "—",
                  Icon: Activity,
                },
              ].map(({ label, value, Icon }) => (
                <div
                  key={label}
                  className="border border-border bg-black/40 rounded-sm p-3 space-y-1"
                >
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
                        height:
                          count > 0
                            ? `${Math.max(8, (count / maxHourCount) * 48)}px`
                            : "2px",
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
                  <span>12am</span>
                  <span>6am</span>
                  <span>12pm</span>
                  <span>6pm</span>
                  <span>11pm</span>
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
                    const isEntry = r.direction === "entry";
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
                            <LogIn
                              className={`h-3.5 w-3.5 ${
                                isExpired ? "text-destructive" : "text-primary"
                              }`}
                            />
                          ) : (
                            <LogOut className="h-3.5 w-3.5 text-muted-foreground" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-mono text-xs text-white">
                            {dt.toLocaleDateString([], {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            })}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {dt.toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {r.deviceName ? ` · ${r.deviceName}` : ""}
                          </div>
                        </div>
                        <div className="flex-shrink-0 flex items-center gap-1.5">
                          {isExpired && (
                            <Badge
                              variant="outline"
                              className="text-[9px] border-destructive/50 text-destructive bg-destructive/10 px-1 py-0"
                            >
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
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
