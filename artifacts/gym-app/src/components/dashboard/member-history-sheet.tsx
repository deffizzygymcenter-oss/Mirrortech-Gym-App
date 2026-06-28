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
  RefreshCw,
  Banknote,
  Package,
} from "lucide-react";
import { toast } from "sonner";

export interface HistoryTarget {
  employeeNo: string;
  name: string;
  id?: string;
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

interface RenewalEntry {
  date: string;
  oldEndDate: string;
  newEndDate: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
}

const PM_LABEL: Record<string, string> = {
  cash: "Cash",
  momo: "Mobile Money",
  card: "Card",
  bank: "Bank Transfer",
};

export function MemberHistorySheet({
  target,
  open,
  onClose,
}: {
  target: HistoryTarget | null;
  open: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"attendance" | "renewals">("attendance");
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [renewals, setRenewals] = useState<RenewalEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [renewLoading, setRenewLoading] = useState(false);

  // Fetch attendance history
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

  // Fetch renewal history
  useEffect(() => {
    if (!open || !target || tab !== "renewals") return;
    const memberId = target.id ?? target.employeeNo;
    setRenewLoading(true);
    setRenewals([]);
    fetch(`/api/members/${encodeURIComponent(memberId)}`)
      .then((r) => r.json())
      .then((d: { member?: { renewalHistory?: RenewalEntry[] } }) =>
        setRenewals(d.member?.renewalHistory ?? []),
      )
      .catch(() => {})
      .finally(() => setRenewLoading(false));
  }, [open, target?.id, target?.employeeNo, tab]);

  // Reset tab when sheet opens
  useEffect(() => {
    if (open) setTab("attendance");
  }, [open]);

  const name = target?.name || target?.employeeNo || "Member";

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
      (r) => r.direction === "entry" && new Date(r.timestamp).getHours() === h,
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
          <div className="flex items-center gap-1 mt-3 pt-3 border-t border-border/50">
            <button
              onClick={() => setTab("attendance")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-mono text-xs font-bold transition-all ${tab === "attendance" ? "bg-primary/10 border border-primary/30 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              <Activity className="h-3.5 w-3.5" /> Attendance
            </button>
            <button
              onClick={() => setTab("renewals")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-mono text-xs font-bold transition-all ${tab === "renewals" ? "bg-primary/10 border border-primary/30 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Renewals
              {renewals.length > 0 && (
                <span className="bg-primary/20 border border-primary/40 text-primary rounded-sm px-1 text-[9px]">
                  {renewals.length}
                </span>
              )}
            </button>
          </div>
        </SheetHeader>

        <ScrollArea className="flex-1">
          {/* ── ATTENDANCE TAB ── */}
          {tab === "attendance" && (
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
          )}

          {/* ── RENEWALS TAB ── */}
          {tab === "renewals" && (
            <div className="p-6 space-y-4">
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
                        {/* Header row */}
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
                            </div>
                          </div>
                          {isFirst && (
                            <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-sm bg-primary/10 border border-primary/30 text-primary">
                              LATEST
                            </span>
                          )}
                        </div>

                        {/* Package row */}
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <Package className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-muted-foreground">Package:</span>
                          <span className="font-bold text-foreground">{r.packageName || "—"}</span>
                        </div>

                        {/* Expiry transition */}
                        <div className="border border-border/60 rounded-sm bg-background/50 p-3 grid grid-cols-2 gap-3 text-[10px] font-mono">
                          <div>
                            <div className="text-muted-foreground uppercase tracking-wider mb-1">Previous Expiry</div>
                            <div className="text-destructive/80 font-bold">
                              {r.oldEndDate ? new Date(r.oldEndDate).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                            </div>
                          </div>
                          <div>
                            <div className="text-muted-foreground uppercase tracking-wider mb-1">New Expiry</div>
                            <div className="text-primary font-bold">
                              {r.newEndDate ? new Date(r.newEndDate).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                            </div>
                          </div>
                        </div>

                        {/* Payment row */}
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
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
