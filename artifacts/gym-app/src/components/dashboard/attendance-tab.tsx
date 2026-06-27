import { useState, useEffect, useRef } from "react";
import { useListAttendance, useClearAllAttendance, getListAttendanceQueryKey, useListMembers } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Trash2, Activity, LogIn, LogOut, Search, UserCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";

interface MemberSuggestion {
  employeeNo: string;
  name: string;
  packageName?: string;
  memberStatus?: string;
}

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

  const filtered = query.length >= 1
    ? members.filter((m) =>
        m.name?.toLowerCase().includes(query.toLowerCase()) ||
        m.employeeNo?.toLowerCase().includes(query.toLowerCase())
      ).slice(0, 8)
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
      const data = await res.json() as { record?: { membershipStatus?: string } };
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
        {/* Member search */}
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

        {/* Direction toggle */}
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

export default function AttendanceTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListAttendance();
  const clearAttendance = useClearAllAttendance();
  const [liveEvents, setLiveEvents] = useState<any[]>([]);

  useEffect(() => {
    const sse = new EventSource('/api/attendance/stream');
    sse.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data);
        setLiveEvents(prev => [event, ...prev].slice(0, 50));
      } catch (err) {}
    };
    return () => sse.close();
  }, []);

  const handleClear = () => {
    if (confirm("Clear all attendance records? This cannot be undone.")) {
      clearAttendance.mutate(undefined, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
        }
      });
    }
  };

  function refreshAttendance() {
    queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
  }

  const records = data?.records || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">ATTENDANCE LOG</h2>
          <p className="text-muted-foreground font-mono text-sm">Real-time access events</p>
        </div>
        <Button 
          variant="destructive" 
          onClick={handleClear}
          disabled={clearAttendance.isPending || records.length === 0}
          className="font-mono text-xs uppercase"
        >
          <Trash2 className="mr-2 h-4 w-4" /> Purge Log
        </Button>
      </div>

      <ManualCheckInForm onSuccess={refreshAttendance} />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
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
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-border">
                    <TableCell colSpan={6}><Skeleton className="h-6 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : records.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center font-mono text-muted-foreground">
                    No records found
                  </TableCell>
                </TableRow>
              ) : (
                records.map((record) => (
                  <TableRow key={record.id} className="border-border border-b hover:bg-primary/5">
                    <TableCell className="font-mono text-xs">{new Date(record.timestamp).toLocaleString()}</TableCell>
                    <TableCell className="font-mono">{record.employeeNo}</TableCell>
                    <TableCell className="font-medium text-white">{record.memberName || 'Unknown'}</TableCell>
                    <TableCell className="text-muted-foreground">{record.deviceName || record.deviceId || 'N/A'}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase">{(record as unknown as Record<string, unknown>)['credentialType'] as string || 'Card'}</Badge>
                    </TableCell>
                    <TableCell>
                      {record.allowed ? (
                        <Badge variant="outline" className="border-primary text-primary bg-primary/10">ALLOWED</Badge>
                      ) : (
                        <Badge variant="outline" className="border-destructive text-destructive bg-destructive/10">DENIED</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col h-[500px] border border-primary/30 bg-black/60 rounded-md relative overflow-hidden">
          <div className="p-3 border-b border-primary/30 flex items-center gap-2 bg-primary/10">
            <Activity className="h-4 w-4 text-primary animate-pulse" />
            <span className="font-display font-bold text-primary tracking-widest text-sm">LIVE FEED</span>
          </div>
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-3">
              {liveEvents.length === 0 ? (
                <div className="text-center font-mono text-xs text-primary/50 py-10">AWAITING SIGNAL...</div>
              ) : (
                liveEvents.map((evt, i) => {
                  const rec = evt.record ?? evt;
                  const name = rec.name || rec.employeeNo || "UNK";
                  const dir = rec.direction;
                  const isEntry = dir === "entry";
                  const isExpired = rec.membershipStatus === "expired";
                  return (
                    <div key={i} className="text-xs font-mono border-l-2 border-primary pl-2 py-1 animate-in slide-in-from-left-2">
                      <div className="text-primary/70">{new Date(rec.timestamp || Date.now()).toLocaleTimeString()}</div>
                      <div className="text-white">{name}</div>
                      <div className={isExpired ? "text-destructive" : isEntry ? "text-primary" : "text-muted-foreground"}>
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
    </div>
  );
}
