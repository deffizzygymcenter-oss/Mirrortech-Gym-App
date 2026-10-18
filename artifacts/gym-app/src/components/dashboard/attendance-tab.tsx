import { useState, useEffect, useRef } from "react";
import {
  useListAttendance,
  useClearAllAttendance,
  getListAttendanceQueryKey,
  getBaseUrl,
} from "@workspace/api-client-react";
import { useMemberSummaries } from "@/hooks/use-member-summaries";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Trash2,
  Activity,
  LogIn,
  LogOut,
  Search,
  UserCheck,
  ChevronRight,
  FileText,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { MemberHistorySheet, type HistoryTarget } from "@/components/dashboard/member-history-sheet";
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

/* ─── Manual Check-In Form ─────────────────────────────────────────────────── */

function ManualCheckInForm({ onSuccess }: { onSuccess: () => void }) {
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState<"entry" | "exit">("entry");
  const [selected, setSelected] = useState<MemberSuggestion | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: membersData } = useMemberSummaries();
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
        <div class="bar" style="height:${pct}px;background:${isPeak ? "#F59E0B" : "rgba(245,158,11,0.25)"}"></div>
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
<title>Deffizzy Daily Attendance Report — ${dateStr}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Courier New',monospace;background:#0a0a0f;color:#e2e8f0;padding:40px;max-width:900px;margin:auto}
  .print-bar{position:fixed;top:0;left:0;right:0;background:#111;border-bottom:1px solid #F59E0B33;padding:10px 24px;display:flex;align-items:center;gap:12px;z-index:99}
  .print-bar button{background:#F59E0B;color:#000;border:none;padding:6px 18px;font-family:'Courier New',monospace;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
  .print-bar button.sec{background:transparent;color:#666;border:1px solid #333}
  .print-bar .spacer{flex:1}
  @media print{
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    .print-bar{display:none}
    body{padding:20px;background:#fff !important;color:#000000 !important;font-weight:600 !important;text-shadow:none !important}
    *,body,p,span,div,td,th,table{color:#000000 !important;background:#fff !important;text-shadow:none !important;font-weight:600 !important}
    .logo-row .brand{color:#000000 !important;font-weight:800 !important}
    .stat .num,.stat.red .num{color:#000000 !important}
    h2{color:#000000 !important;border-left-color:#000000 !important}
  }
  .logo-row{margin-top:52px;display:flex;align-items:center;gap:16px;border-bottom:2px solid #F59E0B33;padding-bottom:20px;margin-bottom:28px}
  .logo-row .brand{font-size:22px;font-weight:700;letter-spacing:.2em;color:#F59E0B;text-transform:uppercase}
  .logo-row .sub{font-size:11px;color:#64748b;margin-top:4px}
  .meta{font-size:11px;color:#64748b;text-align:right;margin-left:auto}
  h2{font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#64748b;margin-bottom:12px;border-left:3px solid #F59E0B;padding-left:8px}
  .stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:28px}
  .stat{border:1px solid #1e293b;background:#0f172a;padding:16px;border-radius:2px}
  .stat .num{font-size:32px;font-weight:700;color:#F59E0B;line-height:1}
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
  <span style="font-size:11px;color:#F59E0B;letter-spacing:.15em;text-transform:uppercase">Deffizzy Daily Report</span>
  <div class="spacer"></div>
  <button class="sec" onclick="window.close()">Close</button>
  <button onclick="window.print()">⇓ Print / Save PDF</button>
</div>

<div class="logo-row">
  <div>
    <div class="brand">Deffizzy Gym &amp; Fitness Center</div>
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

<div class="footer">Deffizzy Gym Management System · Confidential · ${dateStr}</div>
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
  const [sseConnected, setSseConnected] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<HistoryTarget | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const liveBootstrapped = useRef(false);

  // Once the list query loads records, seed the live feed with the most recent
  // entry-only ones so staff see history immediately rather than "AWAITING SIGNAL...".
  useEffect(() => {
    if (liveBootstrapped.current) return;
    const existing = (data?.records ?? []) as unknown as AttendanceRecord[];
    const entryOnly = existing.filter((r) => r.direction !== "exit");
    if (entryOnly.length > 0) {
      liveBootstrapped.current = true;
      setLiveEvents(entryOnly.slice(0, 20));
    }
  }, [data]);

  useEffect(() => {
    // Use the configured API base URL so the EventSource goes to the correct
    // server in both dev (Replit proxy) and production (gym PC, where the API
    // is on a different port than the frontend).
    const apiBase = getBaseUrl() ?? "";
    const sse = new EventSource(`${apiBase}/api/attendance/stream`);

    sse.onopen = () => setSseConnected(true);

    sse.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data as string) as {
          type?: string;
          record?: AttendanceRecord;
        };
        if (event.type === "connected") {
          setSseConnected(true);
        } else if (event.record && event.record.direction !== "exit") {
          liveBootstrapped.current = true;
          setLiveEvents((prev) => [event.record!, ...prev].slice(0, 50));
          // Refresh the list query so new arrivals appear in the log table too
          queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
        }
      } catch {}
    };
    sse.onerror = () => {
      setSseConnected(false);
      // Browser will auto-reconnect; nothing to do here
    };
    return () => sse.close();
  }, [queryClient]);

  async function handleSyncDevices() {
    setSyncing(true);
    try {
      const apiBase = getBaseUrl() ?? "";
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch(`${apiBase}/api/attendance/sync-devices`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ years: 1 }),
      });
      const json = await res.json() as { inserted?: number; skipped?: number; devices?: number; message?: string };
      if (!res.ok) throw new Error((json as { error?: string }).error ?? "Sync failed");
      if (json.devices === 0) {
        toast.info("No devices registered. Add a Hikvision device in the Devices tab first.");
      } else {
        toast.success(
          `Synced ${json.devices} device(s) — ${json.inserted ?? 0} new records imported`,
        );
        queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
      }
    } catch (err) {
      toast.error((err as Error).message || "Device sync failed");
    } finally {
      setSyncing(false);
    }
  }

  function openHistory(record: AttendanceRecord) {
    setHistoryTarget({ employeeNo: record.employeeNo, name: record.name || record.memberName || record.employeeNo });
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

  // Deduplicate: one entry per member per calendar day (keep the earliest of the day)
  const rawRecords = (data?.records ?? []) as unknown as AttendanceRecord[];
  const records = (() => {
    const seen = new Set<string>();
    return rawRecords.filter((r) => {
      const day = r.timestamp.slice(0, 10); // YYYY-MM-DD
      const key = `${r.employeeNo}|${day}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  })();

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
            onClick={handleSyncDevices}
            disabled={syncing}
            className="font-mono text-xs uppercase tracking-wider border-primary/40 text-primary hover:border-primary hover:bg-primary/10"
            title="Pull attendance history from all registered Hikvision devices"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing…" : "Sync Devices"}
          </Button>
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
                      {record.membershipStatus === "expired" ? (
                        <Badge
                          variant="outline"
                          className="border-destructive text-destructive bg-destructive/10"
                        >
                          EXPIRED
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-primary text-primary bg-primary/10"
                        >
                          ACTIVE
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
          <div className="p-3 border-b border-primary/30 flex items-center justify-between bg-primary/10">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary animate-pulse" />
              <span className="font-display font-bold text-primary tracking-widest text-sm">
                LIVE FEED
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {sseConnected ? (
                <Wifi className="h-3 w-3 text-primary" />
              ) : (
                <WifiOff className="h-3 w-3 text-muted-foreground" />
              )}
              <span className={`font-mono text-[10px] uppercase tracking-widest ${sseConnected ? "text-primary" : "text-muted-foreground"}`}>
                {sseConnected ? "Live" : "Connecting…"}
              </span>
            </div>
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
        target={historyTarget}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  );
}
