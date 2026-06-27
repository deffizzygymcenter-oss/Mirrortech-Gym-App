import { useState, useEffect, useRef } from "react";
import {
  useListAttendance,
  useClearAllAttendance,
  getListAttendanceQueryKey,
  useListMembers,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Trash2,
  Activity,
  LogIn,
  LogOut,
  Search,
  UserCheck,
  Calendar,
  Clock,
  TrendingUp,
  ChevronRight,
  Download,
  FileText,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

interface AttendanceRecord {
  id: string;
  timestamp: string;
  employeeNo: string;
  name: string;
  direction: string;
  deviceName?: string;
  deviceId?: string;
  credentialType?: string;
  membershipStatus?: string;
  allowed?: boolean;
  memberName?: string;
}

interface MemberSuggestion {
  employeeNo: string;
  name: string;
  packageName?: string;
  memberStatus?: string;
}

/* ─── Member History Sheet ─────────────────────────────────────────────────── */

function MemberHistorySheet({
  record,
  open,
  onClose,
}: {
  record: AttendanceRecord | null;
  open: boolean;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !record) return;
    setLoading(true);
    setHistory([]);
    fetch(`/api/attendance/member/${encodeURIComponent(record.employeeNo)}`)
      .then((r) => r.json())
      .then((d: { records?: AttendanceRecord[] }) => setHistory(d.records ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, record?.employeeNo]);

  const name = record?.name || record?.memberName || record?.employeeNo || "Member";

  function downloadCSV() {
    if (history.length === 0) return;
    const header = "timestamp,employeeNo,name,direction,deviceName,credentialType,membershipStatus\n";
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
    a.download = `attendance-${record?.employeeNo || "member"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV downloaded", { duration: 3000 });
  }

  /* derived stats */
  const total = history.length;
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const thisWeek = history.filter((r) => new Date(r.timestamp) >= startOfWeek).length;
  const thisMonth = history.filter((r) => new Date(r.timestamp) >= startOfMonth).length;
  const lastSeen = history[0]?.timestamp ?? null;

  /* visits by hour (entries only) */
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
        {/* Header */}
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
                {record?.employeeNo} · Attendance History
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
            {/* Stats grid */}
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Total Visits", value: loading ? "—" : total, Icon: TrendingUp },
                { label: "This Month", value: loading ? "—" : thisMonth, Icon: Calendar },
                { label: "This Week", value: loading ? "—" : thisWeek, Icon: Clock },
                {
                  label: "Last Seen",
                  value: lastSeen
                    ? new Date(lastSeen).toLocaleDateString([], { month: "short", day: "numeric" })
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

            {/* Peak hour bar chart */}
            {!loading && total > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Visits by Hour (entries)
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
                      title={`${hour.toString().padStart(2, "0")}:00 — ${count} visits`}
                      className="flex-1 bg-primary/20 hover:bg-primary/50 transition-colors rounded-sm"
                      style={{
                        height: count > 0 ? `${Math.max(8, (count / maxHourCount) * 48)}px` : "2px",
                        opacity: count > 0 ? 1 : 0.3,
                        backgroundColor: count === peakHour.count && count > 0
                          ? "hsl(var(--primary) / 0.8)"
                          : undefined,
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

            {/* Visit timeline */}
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
                <div className="text-center font-mono text-xs text-muted-foreground py-8">
                  No records found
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
                              className={`h-3.5 w-3.5 ${isExpired ? "text-destructive" : "text-primary"}`}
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
                            {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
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

/* ─── Manual Check-In Form ─────────────────────────────────────────────────── */

function ManualCheckInForm({ onSuccess }: { onSuccess: () => void }) {
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState<"entry" | "exit">("entry");
  const [selected, setSelected] = useState<MemberSuggestion | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: membersData } = useListMembers();
  const members: MemberSuggestion[] = (membersData?.members ?? []) as MemberSuggestion[];

  const filtered =
    query.length >= 1
      ? members
          .filter(
            (m) =>
              m.name?.toLowerCase().includes(query.toLowerCase()) ||
              m.employeeNo?.toLowerCase().includes(query.toLowerCase())
          )
          .slice(0, 8)
      : [];

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  function handleSelect(m: MemberSuggestion) {
    setSelected(m);
    setQuery(m.name || m.employeeNo);
    setOpen(false);
  }

  function handleQueryChange(val: string) {
    setQuery(val);
    setSelected(null);
    setOpen(val.length >= 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected && !query.trim()) return;

    const payload = selected
      ? {
          employeeNo: selected.employeeNo,
          name: selected.name,
          direction,
          deviceName: "Manual Entry",
          credentialType: "manual",
        }
      : {
          employeeNo: query.trim(),
          name: query.trim(),
          direction,
          deviceName: "Manual Entry",
          credentialType: "manual",
        };

    setLoading(true);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as { record?: { membershipStatus?: string } };
      const isExpired = data.record?.membershipStatus === "expired";
      if (isExpired) {
        toast.error(`Expired membership — ${payload.name}`, {
          description: "Manual check-in logged with expired status",
          duration: 8000,
        });
      } else {
        toast.success(
          `${direction === "entry" ? "Entry" : "Exit"} logged — ${payload.name}`,
          { description: "Manual check-in recorded", duration: 4000 }
        );
      }
      setQuery("");
      setSelected(null);
      onSuccess();
    } catch {
      toast.error("Failed to log check-in");
    } finally {
      setLoading(false);
    }
  }

  const canSubmit = query.trim().length > 0 && !loading;

  return (
    <form
      onSubmit={handleSubmit}
      className="border border-primary/30 bg-black/40 rounded-md p-4 space-y-3"
    >
      <div className="flex items-center gap-2 mb-1">
        <UserCheck className="h-4 w-4 text-primary" />
        <span className="font-display font-bold text-primary tracking-widest text-sm">
          MANUAL CHECK-IN
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onFocus={() => query.length >= 1 && setOpen(true)}
            placeholder="Search by name or member ID…"
            className="pl-8 font-mono text-xs bg-black/60 border-border focus:border-primary/50 h-9"
            autoComplete="off"
          />
          {open && filtered.length > 0 && (
            <div
              ref={dropdownRef}
              className="absolute z-50 top-full mt-1 left-0 right-0 bg-card border border-border rounded-md shadow-lg overflow-hidden"
            >
              {filtered.map((m) => (
                <button
                  key={m.employeeNo}
                  type="button"
                  onClick={() => handleSelect(m)}
                  className="w-full text-left px-3 py-2 text-xs font-mono hover:bg-primary/10 flex items-center justify-between gap-2 border-b border-border last:border-0"
                >
                  <span className="text-white font-medium truncate">{m.name}</span>
                  <span className="text-muted-foreground flex-shrink-0">{m.employeeNo}</span>
                </button>
              ))}
            </div>
          )}
          {open && query.length >= 1 && filtered.length === 0 && (
            <div
              ref={dropdownRef}
              className="absolute z-50 top-full mt-1 left-0 right-0 bg-card border border-border rounded-md shadow-lg px-3 py-2 text-xs font-mono text-muted-foreground"
            >
              No members found — will log as manual ID
            </div>
          )}
        </div>

        <div className="flex rounded-sm overflow-hidden border border-border flex-shrink-0">
          <button
            type="button"
            onClick={() => setDirection("entry")}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-mono font-bold transition-all ${
              direction === "entry"
                ? "bg-primary text-black"
                : "bg-black/40 text-muted-foreground hover:text-foreground"
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            ENTRY
          </button>
          <button
            type="button"
            onClick={() => setDirection("exit")}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-mono font-bold transition-all border-l border-border ${
              direction === "exit"
                ? "bg-primary text-black"
                : "bg-black/40 text-muted-foreground hover:text-foreground"
            }`}
          >
            <LogOut className="h-3.5 w-3.5" />
            EXIT
          </button>
        </div>

        <Button
          type="submit"
          disabled={!canSubmit}
          className="font-mono text-xs uppercase tracking-wider flex-shrink-0 h-9"
        >
          {loading ? "Logging…" : "Log Check-in"}
        </Button>
      </div>
    </form>
  );
}

/* ─── Main Tab ─────────────────────────────────────────────────────────────── */

interface AttendanceStats {
  checkInsToday: number;
  uniqueMembersToday: number;
  totalAllTime: number;
  topCredential: string;
  credBreakdown: Record<string, number>;
  byHour: Record<string, number>;
  expiredAlertsToday: number;
  expiredUniqueMembersToday: number;
  recentExpired: AttendanceRecord[];
  lastEntry: AttendanceRecord | null;
}

async function generateDailyReport() {
  const [statsRes, recordsRes] = await Promise.all([
    fetch("/api/attendance/stats"),
    fetch("/api/attendance?limit=30"),
  ]);
  const stats: AttendanceStats = await statsRes.json();
  const { records }: { records: AttendanceRecord[] } = await recordsRes.json();
  const today = new Date();
  const dateStr = today.toLocaleDateString("en-US", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });
  const timeStr = today.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

  const hours = Object.entries(stats.byHour).map(([h, c]) => ({ h: Number(h), c: Number(c) }));
  const maxHour = Math.max(...hours.map((x) => x.c), 1);
  const peakHour = hours.reduce((a, b) => (b.c > a.c ? b : a), hours[0]);

  const barChart = hours
    .map(({ h, c }) => {
      const pct = Math.max(c > 0 ? 4 : 0, Math.round((c / maxHour) * 80));
      const isPeak = c === peakHour.c && c > 0;
      return `<div class="bar-wrap" title="${String(h).padStart(2,"0")}:00 — ${c}">
        <div class="bar" style="height:${pct}px;background:${isPeak ? "#00ffff" : "rgba(0,255,255,0.3)"}"></div>
        ${h % 6 === 0 ? `<div class="bar-label">${String(h).padStart(2,"0")}</div>` : ""}
      </div>`;
    })
    .join("");

  const credRows = Object.entries(stats.credBreakdown)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
    .join("");

  const recentRows = records.slice(0, 20).map((r) => {
    const isExpired = r.membershipStatus === "expired";
    return `<tr${isExpired ? ' class="expired-row"' : ""}>
      <td>${new Date(r.timestamp).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}</td>
      <td>${r.employeeNo || ""}</td>
      <td>${r.name || r.memberName || "—"}</td>
      <td>${r.direction || "—"}</td>
      <td>${r.deviceName || "—"}</td>
      <td>${isExpired ? "⚠ EXPIRED" : "Active"}</td>
    </tr>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>iSHIELD Daily Attendance Report — ${dateStr}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Courier New',monospace;background:#0a0a0f;color:#e2e8f0;padding:40px;max-width:900px;margin:auto}
  .print-bar{position:fixed;top:0;left:0;right:0;background:#111;border-bottom:1px solid #00ffff33;padding:10px 24px;display:flex;align-items:center;gap:12px;z-index:99}
  .print-bar button{background:#00ffff;color:#000;border:none;padding:6px 18px;font-family:'Courier New',monospace;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
  .print-bar button.sec{background:transparent;color:#666;border:1px solid #333}
  .print-bar .spacer{flex:1}
  @media print{.print-bar{display:none}body{padding:20px}}
  .logo-row{margin-top:52px;display:flex;align-items:center;gap:16px;border-bottom:2px solid #00ffff33;padding-bottom:20px;margin-bottom:28px}
  .logo-row .brand{font-size:22px;font-weight:700;letter-spacing:.2em;color:#00ffff;text-transform:uppercase}
  .logo-row .sub{font-size:11px;color:#64748b;margin-top:4px}
  .meta{font-size:11px;color:#64748b;text-align:right;margin-left:auto}
  h2{font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#64748b;margin-bottom:12px;border-left:3px solid #00ffff;padding-left:8px}
  .stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:28px}
  .stat{border:1px solid #1e293b;background:#0f172a;padding:16px;border-radius:2px}
  .stat .num{font-size:32px;font-weight:700;color:#00ffff;line-height:1}
  .stat.red .num{color:#f87171}
  .stat .lbl{font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:#64748b;margin-top:6px}
  .chart-wrap{margin-bottom:28px;background:#0f172a;border:1px solid #1e293b;padding:20px;border-radius:2px}
  .bars{display:flex;align-items:flex-end;gap:3px;height:80px;margin-bottom:4px}
  .bar-wrap{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px}
  .bar{width:100%;border-radius:1px 1px 0 0;min-height:2px;transition:none}
  .bar-label{font-size:8px;color:#64748b}
  table{width:100%;border-collapse:collapse;margin-bottom:28px;font-size:12px}
  th{text-align:left;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#64748b;border-bottom:1px solid #1e293b;padding:8px 6px}
  td{padding:8px 6px;border-bottom:1px solid #0f172a;color:#cbd5e1}
  tr:hover td{background:#0f172a}
  .expired-row td{color:#f87171}
  .footer{border-top:1px solid #1e293b;padding-top:16px;font-size:10px;color:#334155;text-align:center}
</style>
</head>
<body>
<div class="print-bar">
  <span style="font-size:11px;color:#00ffff;letter-spacing:.15em;text-transform:uppercase">iSHIELD Daily Report</span>
  <div class="spacer"></div>
  <button class="sec" onclick="window.close()">Close</button>
  <button onclick="window.print()">⇓ Print / Save PDF</button>
</div>

<div class="logo-row">
  <div>
    <div class="brand">iSHIELD Gym &amp; Fitness Center</div>
    <div class="sub">Daily Attendance Report</div>
  </div>
  <div class="meta">
    <div>${dateStr}</div>
    <div>Generated at ${timeStr}</div>
  </div>
</div>

<h2>Summary</h2>
<div class="stats-grid">
  <div class="stat"><div class="num">${stats.checkInsToday}</div><div class="lbl">Check-ins Today</div></div>
  <div class="stat"><div class="num">${stats.uniqueMembersToday}</div><div class="lbl">Unique Members</div></div>
  <div class="stat${stats.expiredAlertsToday > 0 ? " red" : ""}">
    <div class="num">${stats.expiredAlertsToday}</div>
    <div class="lbl">Expired Alerts</div>
  </div>
  <div class="stat"><div class="num">${stats.totalAllTime}</div><div class="lbl">All-time Records</div></div>
</div>

<div class="chart-wrap">
  <h2 style="margin-bottom:16px">Check-ins by Hour${peakHour.c > 0 ? ` — Peak ${String(peakHour.h).padStart(2,"0")}:00 (${peakHour.c} visits)` : ""}</h2>
  <div class="bars">${barChart}</div>
</div>

<h2>Credential Breakdown</h2>
<table>
  <thead><tr><th>Credential Type</th><th>Count</th></tr></thead>
  <tbody>${credRows || "<tr><td colspan='2'>No data</td></tr>"}</tbody>
</table>

${stats.recentExpired.length > 0 ? `
<h2>Expired Membership Alerts Today</h2>
<table>
  <thead><tr><th>Time</th><th>Member ID</th><th>Name</th><th>Device</th></tr></thead>
  <tbody>${stats.recentExpired.map((r) =>
    `<tr class="expired-row">
      <td>${new Date(r.timestamp).toLocaleTimeString("en-US",{hour:"2-digit",minute:"2-digit"})}</td>
      <td>${r.employeeNo}</td>
      <td>${r.name || "—"}</td>
      <td>${r.deviceName || "—"}</td>
    </tr>`
  ).join("")}</tbody>
</table>` : ""}

<h2>Recent Check-ins (last 20)</h2>
<table>
  <thead><tr><th>Time</th><th>ID</th><th>Name</th><th>Direction</th><th>Device</th><th>Status</th></tr></thead>
  <tbody>${recentRows || "<tr><td colspan='6'>No records today</td></tr>"}</tbody>
</table>

<div class="footer">iSHIELD Gym Management System · Confidential · ${dateStr}</div>
</body>
</html>`;

  const w = window.open("", "_blank");
  if (w) {
    w.document.write(html);
    w.document.close();
  } else {
    toast.error("Pop-up blocked — please allow pop-ups for this page");
  }
}

export default function AttendanceTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListAttendance();
  const clearAttendance = useClearAllAttendance();
  const [liveEvents, setLiveEvents] = useState<AttendanceRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);

  useEffect(() => {
    const sse = new EventSource("/api/attendance/stream");
    sse.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data as string) as { record?: AttendanceRecord };
        if (event.record) {
          setLiveEvents((prev) => [event.record!, ...prev].slice(0, 50));
        }
      } catch {}
    };
    return () => sse.close();
  }, []);

  function openHistory(record: AttendanceRecord) {
    setSelectedRecord(record);
    setSheetOpen(true);
  }

  const handleClear = () => {
    if (confirm("Clear all attendance records? This cannot be undone.")) {
      clearAttendance.mutate(undefined, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
        },
      });
    }
  };

  function refreshAttendance() {
    queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
  }

  const records = (data?.records ?? []) as AttendanceRecord[];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">ATTENDANCE LOG</h2>
          <p className="text-muted-foreground font-mono text-sm">
            Real-time access events · click any row for history
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              setReportLoading(true);
              try { await generateDailyReport(); }
              catch { toast.error("Failed to generate report"); }
              finally { setReportLoading(false); }
            }}
            disabled={reportLoading}
            className="font-mono text-xs uppercase tracking-wider border-border hover:border-primary/50 hover:text-primary"
          >
            <FileText className="mr-2 h-4 w-4" />
            {reportLoading ? "Generating…" : "Daily Report"}
          </Button>
          <Button
            variant="destructive"
            onClick={handleClear}
            disabled={clearAttendance.isPending || records.length === 0}
            className="font-mono text-xs uppercase"
          >
            <Trash2 className="mr-2 h-4 w-4" /> Purge Log
          </Button>
        </div>
      </div>

      <ManualCheckInForm onSuccess={refreshAttendance} />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Table */}
        <div className="lg:col-span-3 border border-border bg-card/50 rounded-md backdrop-blur">
          <Table>
            <TableHeader className="bg-black/40">
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Time</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">ID</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Name</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Device</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Type</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Status</TableHead>
                <TableHead className="w-6" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-border">
                    <TableCell colSpan={7}>
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : records.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="h-24 text-center font-mono text-muted-foreground"
                  >
                    No records found
                  </TableCell>
                </TableRow>
              ) : (
                records.map((record) => (
                  <TableRow
                    key={record.id}
                    className="border-border border-b hover:bg-primary/5 cursor-pointer group"
                    onClick={() => openHistory(record)}
                  >
                    <TableCell className="font-mono text-xs">
                      {new Date(record.timestamp).toLocaleString()}
                    </TableCell>
                    <TableCell className="font-mono">{record.employeeNo}</TableCell>
                    <TableCell className="font-medium text-white">
                      {record.memberName || record.name || "Unknown"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {record.deviceName || record.deviceId || "N/A"}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {record.credentialType || "Card"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {record.allowed ? (
                        <Badge
                          variant="outline"
                          className="border-primary text-primary bg-primary/10"
                        >
                          ALLOWED
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-destructive text-destructive bg-destructive/10"
                        >
                          DENIED
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity pr-3">
                      <ChevronRight className="h-3.5 w-3.5" />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Live Feed */}
        <div className="flex flex-col h-[500px] border border-primary/30 bg-black/60 rounded-md relative overflow-hidden">
          <div className="p-3 border-b border-primary/30 flex items-center gap-2 bg-primary/10">
            <Activity className="h-4 w-4 text-primary animate-pulse" />
            <span className="font-display font-bold text-primary tracking-widest text-sm">
              LIVE FEED
            </span>
          </div>
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-3">
              {liveEvents.length === 0 ? (
                <div className="text-center font-mono text-xs text-primary/50 py-10">
                  AWAITING SIGNAL...
                </div>
              ) : (
                liveEvents.map((rec, i) => {
                  const isEntry = rec.direction === "entry";
                  const isExpired = rec.membershipStatus === "expired";
                  const nm = rec.name || rec.employeeNo || "UNK";
                  return (
                    <div
                      key={i}
                      className="text-xs font-mono border-l-2 border-primary pl-2 py-1 animate-in slide-in-from-left-2 cursor-pointer hover:bg-primary/5 rounded-sm"
                      onClick={() => openHistory(rec)}
                    >
                      <div className="text-primary/70">
                        {new Date(rec.timestamp).toLocaleTimeString()}
                      </div>
                      <div className="text-white">{nm}</div>
                      <div
                        className={
                          isExpired
                            ? "text-destructive"
                            : isEntry
                            ? "text-primary"
                            : "text-muted-foreground"
                        }
                      >
                        {isExpired ? "EXPIRED" : isEntry ? "ENTRY" : "EXIT"}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </ScrollArea>
        </div>
      </div>

      {/* History Sheet */}
      <MemberHistorySheet
        record={selectedRecord}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  );
}
