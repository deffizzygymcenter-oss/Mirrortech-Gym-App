import { Terminal, RefreshCw, Download } from "lucide-react";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";

interface LogLine {
  ts: string;
  level: "INFO" | "WARN" | "ERROR" | "DEBUG";
  msg: string;
}

const levelColor: Record<string, string> = {
  INFO: "text-primary",
  WARN: "text-amber-400",
  ERROR: "text-destructive",
  DEBUG: "text-muted-foreground",
};

export default function LogsTab() {
  const [logs, setLogs] = useState<LogLine[]>([
    { ts: new Date().toISOString(), level: "INFO", msg: "Deffizzy API server started on port 8080" },
    { ts: new Date().toISOString(), level: "INFO", msg: "JSON storage initialized — members, attendance, devices" },
    { ts: new Date().toISOString(), level: "INFO", msg: "Attendance SSE stream ready" },
    { ts: new Date().toISOString(), level: "DEBUG", msg: "Hikvision client loaded (Digest Auth)" },
  ]);
  const [filter, setFilter] = useState<string>("ALL");

  useEffect(() => {
    const interval = setInterval(() => {
      setLogs((prev) => [
        ...prev,
        {
          ts: new Date().toISOString(),
          level: "DEBUG" as const,
          msg: `Heartbeat — ${prev.length + 1} log entries`,
        },
      ].slice(-200));
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  const filtered = filter === "ALL" ? logs : logs.filter((l) => l.level === filter);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">System Logs</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Real-time server and access control logs</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-none border-border font-mono text-xs" onClick={() => setLogs([])} data-testid="button-clear-logs">
            Clear
          </Button>
          <Button variant="outline" size="sm" className="rounded-none border-border font-mono text-xs" data-testid="button-export-logs">
            <Download className="h-3 w-3 mr-1" /> Export
          </Button>
          <Button size="sm" className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs" data-testid="button-refresh-logs">
            <RefreshCw className="h-3 w-3 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        {["ALL", "INFO", "WARN", "ERROR", "DEBUG"].map((l) => (
          <button
            key={l}
            onClick={() => setFilter(l)}
            data-testid={`filter-${l}`}
            className={`px-3 py-1 text-xs font-mono rounded-sm border transition-all ${filter === l ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <div className="border border-border bg-black/60 rounded-sm font-mono text-xs h-[500px] overflow-y-auto p-4 space-y-1">
        <div className="flex items-center gap-2 text-primary/50 border-b border-border/30 pb-2 mb-3">
          <Terminal className="h-3 w-3" />
          <span>Deffizzy System Console — {filtered.length} entries</span>
        </div>
        {filtered.map((log, i) => (
          <div key={i} className="flex gap-3 hover:bg-white/5 px-1 rounded-sm">
            <span className="text-muted-foreground/40 flex-shrink-0">{log.ts.slice(11, 19)}</span>
            <span className={`flex-shrink-0 w-12 ${levelColor[log.level] || "text-muted-foreground"}`}>[{log.level}]</span>
            <span className="text-foreground/80">{log.msg}</span>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="text-muted-foreground/30 text-center py-8">No log entries</div>
        )}
      </div>
    </div>
  );
}
