import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useListDevices, useAddDevice, useRemoveDevice, useGetDeviceStatus, useGetDeviceAlerts, getListDevicesQueryKey, getListMembersQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Lock, Unlock, ShieldAlert, Plus, Trash2, RefreshCw, Users,
  CheckCircle, XCircle, Loader2, ChevronDown, ChevronUp,
  Wifi, WifiOff, Info, AlertTriangle, Globe, Download, Search, Terminal,
  Bell, ExternalLink, Smartphone, UserPlus, Settings2, History,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import { useUnlockDoor, useLockDoor, useLockdownDevice, useNormalModeDevice } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

/* ── Decode raw error strings into human-readable reasons ── */
function diagnoseError(err: string | null | undefined): { label: string; hint: string; kind: "route" | "auth" | "refused" | "tls" | "other" } {
  if (!err) return { label: "No response", hint: "Device did not respond.", kind: "other" };
  const e = err.toLowerCase();
  if (e.includes("etimedout") || e.includes("timed out") || e.includes("timeout"))
    return {
      label: "Connection timed out",
      hint: "The server cannot reach this IP. If using a local IP (192.168.x.x), the API server must be running on the same local network as the device.",
      kind: "route",
    };
  if (e.includes("econnrefused") || e.includes("connection refused"))
    return {
      label: "Connection refused",
      hint: "The device is reachable but rejected the connection. Check that the port is correct and the Hikvision web service is running.",
      kind: "refused",
    };
  if (e.includes("enotfound") || e.includes("getaddrinfo") || e.includes("dns"))
    return {
      label: "Host not found",
      hint: "The hostname could not be resolved. Use an IP address or a valid DDNS hostname.",
      kind: "route",
    };
  if (e.includes("econnreset") || e.includes("socket hang up"))
    return {
      label: "Connection reset",
      hint: "Device closed the connection unexpectedly. Verify the IP/port and try again.",
      kind: "refused",
    };
  if (e.includes("unauthorized") || e.includes("401") || e.includes("403") || e.includes("digest"))
    return {
      label: "Authentication failed",
      hint: "Username or password is incorrect. Re-register with the correct credentials.",
      kind: "auth",
    };
  if (e.includes("ssl") || e.includes("tls") || e.includes("cert"))
    return {
      label: "TLS/SSL error",
      hint: "Certificate mismatch. Try registering the device with HTTP instead of HTTPS.",
      kind: "tls",
    };
  return { label: "Unknown error", hint: err, kind: "other" };
}

type SyncHistoryFailure = {
  employeeNo: string;
  name: string;
  userPushed: boolean;
  cardPushed?: boolean;
  facePushed?: boolean;
  error: string;
};

type SyncHistoryEntry = {
  id: string;
  operator: { username: string; name: string; role: string };
  deviceName: string;
  startedAt: string;
  completedAt: string;
  status: "success" | "partial" | "failed";
  total: number;
  pushed: number;
  failed: number;
  cardsPushed: number;
  facesPushed: number;
  failures: SyncHistoryFailure[];
  error: string | null;
};

type SyncHistoryFilters = {
  from: string;
  to: string;
  deviceId: string;
  operator: string;
  status: "" | "success" | "partial" | "failed";
};

const EMPTY_SYNC_HISTORY_FILTERS: SyncHistoryFilters = {
  from: "",
  to: "",
  deviceId: "",
  operator: "",
  status: "",
};

function formatSyncDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function LocalSyncHistoryPanel({ devices }: { devices: Array<{ id: string; name: string }> }) {
  const [history, setHistory] = useState<SyncHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<SyncHistoryFilters>(EMPTY_SYNC_HISTORY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<SyncHistoryFilters>(EMPTY_SYNC_HISTORY_FILTERS);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const token = typeof window !== "undefined" ? localStorage.getItem("deffizzy_token") : null;

  const requestHistory = useCallback(async (
    activeFilters: SyncHistoryFilters,
    cursor: string | null,
    append: boolean,
  ) => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (append) setLoadingOlder(true);
    else setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "25" });
      for (const [key, value] of Object.entries(activeFilters)) {
        if (value) params.set(key, value);
      }
      if (cursor) params.set("cursor", cursor);

      const response = await fetch(`/api/hik/local-sync-history?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json() as {
        history?: SyncHistoryEntry[];
        nextCursor?: string | null;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "Could not load sync history");
      const rows = data.history ?? [];
      setHistory((current) => append ? [...current, ...rows] : rows);
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      if (append) setLoadingOlder(false);
      else setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    setExpandedId(null);
    void requestHistory(appliedFilters, null, false);
  }, [appliedFilters, requestHistory]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedFilters({ ...filters });
  };

  const clearFilters = () => {
    setFilters(EMPTY_SYNC_HISTORY_FILTERS);
    setAppliedFilters({ ...EMPTY_SYNC_HISTORY_FILTERS });
  };

  return (
    <Card className="bg-card/40 border-border relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-secondary/70" />
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="font-display font-bold text-lg text-white tracking-wide flex items-center gap-2">
            <History className="h-4 w-4 text-secondary" /> LOCAL SYNC AUDIT HISTORY
          </CardTitle>
          <p className="font-mono text-xs text-muted-foreground mt-1">
            Recent terminal sync attempts from the front-desk workstation
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setAppliedFilters({ ...filters })}
          disabled={loading}
          className="font-mono text-[10px] shrink-0"
        >
          <RefreshCw className={loading ? "animate-spin" : ""} /> REFRESH
        </Button>
      </CardHeader>
      <CardContent>
        <form onSubmit={applyFilters} className="mb-4 grid grid-cols-1 gap-3 border border-border/60 bg-background/30 p-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-1">
            <label htmlFor="sync-history-from" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">From</label>
            <Input
              id="sync-history-from"
              type="date"
              value={filters.from}
              onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
              className="h-8 bg-background border-border font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sync-history-to" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">To</label>
            <Input
              id="sync-history-to"
              type="date"
              value={filters.to}
              onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
              className="h-8 bg-background border-border font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sync-history-device" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Terminal</label>
            <select
              id="sync-history-device"
              value={filters.deviceId}
              onChange={(event) => setFilters((current) => ({ ...current, deviceId: event.target.value }))}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="">All terminals</option>
              {devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sync-history-operator" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Operator</label>
            <Input
              id="sync-history-operator"
              value={filters.operator}
              onChange={(event) => setFilters((current) => ({ ...current, operator: event.target.value }))}
              className="h-8 bg-background border-border font-mono text-xs"
              placeholder="Name or username"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sync-history-status" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Outcome</label>
            <select
              id="sync-history-status"
              value={filters.status}
              onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value as SyncHistoryFilters["status"] }))}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="">All outcomes</option>
              <option value="success">Success</option>
              <option value="partial">Partial</option>
              <option value="failed">Failed</option>
            </select>
          </div>
          <div className="flex items-end gap-2 md:col-span-2 xl:col-span-5">
            <Button type="submit" size="sm" className="font-mono text-[10px]">APPLY FILTERS</Button>
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters} className="font-mono text-[10px] text-muted-foreground">
              CLEAR
            </Button>
            <span className="ml-auto hidden self-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground md:inline">
              Showing {history.length} loaded attempt{history.length === 1 ? "" : "s"}
            </span>
          </div>
        </form>
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading sync history…
          </div>
        ) : error ? (
          <div className="flex items-start gap-2 border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-destructive">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
          </div>
        ) : history.length === 0 ? (
          <div className="border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            No local sync attempts match these filters.
          </div>
        ) : (
          <div className="divide-y divide-border/50 border border-border/60">
            {history.map((entry) => {
              const expanded = expandedId === entry.id;
              const statusClass = entry.status === "success"
                ? "border-primary/40 bg-primary/10 text-primary"
                : entry.status === "partial"
                  ? "border-amber-400/40 bg-amber-400/10 text-amber-400"
                  : "border-destructive/40 bg-destructive/10 text-destructive";
              return (
                <div key={entry.id} className="p-3">
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => setExpandedId(expanded ? null : entry.id)}
                    aria-expanded={expanded}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${statusClass}`}>
                            {entry.status}
                          </span>
                          <span className="font-medium text-sm">{entry.deviceName}</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatSyncDate(entry.startedAt)} · {entry.operator.name || entry.operator.username} ({entry.operator.role})
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-right text-xs">
                        <span className="text-muted-foreground">
                          <strong className="text-foreground">{entry.pushed}</strong>/{entry.total} members
                        </span>
                        <span className="text-muted-foreground">
                          {entry.failures.length ? `${entry.failures.length} issue${entry.failures.length === 1 ? "" : "s"}` : "No issues"}
                        </span>
                        {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                      </div>
                    </div>
                  </button>
                  {expanded && (
                    <div className="mt-3 space-y-3 border-t border-border/50 pt-3">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        <span>Cards pushed: <strong className="text-foreground">{entry.cardsPushed}</strong></span>
                        <span>Faces pushed: <strong className="text-foreground">{entry.facesPushed}</strong></span>
                        <span>Completed: <strong className="text-foreground">{formatSyncDate(entry.completedAt)}</strong></span>
                      </div>
                      {entry.error && (
                        <p className="border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{entry.error}</p>
                      )}
                      {entry.failures.length > 0 && (
                        <div className="space-y-2">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Member failures</p>
                          {entry.failures.map((failure) => (
                            <div key={`${entry.id}-${failure.employeeNo}`} className="border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs">
                              <p className="font-medium">
                                {failure.name} <span className="font-mono text-[10px] text-muted-foreground">({failure.employeeNo})</span>
                              </p>
                              <p className="mt-1 text-destructive">{failure.error}</p>
                              <p className="mt-1 text-[10px] text-muted-foreground">
                                User {failure.userPushed ? "pushed" : "failed"}
                                {failure.cardPushed !== undefined ? ` · Card ${failure.cardPushed ? "pushed" : "failed"}` : ""}
                                {failure.facePushed !== undefined ? ` · Face ${failure.facePushed ? "pushed" : "failed"}` : ""}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {!loading && !error && nextCursor && (
          <div className="mt-4 flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void requestHistory(appliedFilters, nextCursor, true)}
              disabled={loadingOlder}
              className="font-mono text-[10px]"
            >
              {loadingOlder ? <Loader2 className="animate-spin" /> : <ChevronDown />}
              {loadingOlder ? "LOADING…" : "LOAD OLDER ATTEMPTS"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function AccessControlTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useListDevices();
  const addDevice = useAddDevice();
  const removeDevice = useRemoveDevice();

  const actionLabels: Record<string, string> = {
    unlock: "Unlock",
    lock: "Secure",
    lockdown: "Lockdown",
    normal: "Normal mode",
  };

  const handleActionResult = (action: string) => (result: any) => {
    const label = actionLabels[action] ?? action;
    if (result?.success) {
      toast({ title: `${label} sent`, description: "Device confirmed the command." });
    } else {
      const reason = result?.result?.statusString || result?.result?.errorMsg || "Device rejected the command.";
      toast({ title: `${label} failed`, description: reason, variant: "destructive" });
    }
  };

  const handleActionError = (action: string) => (err: unknown) => {
    const label = actionLabels[action] ?? action;
    toast({
      title: `${label} failed`,
      description: err instanceof Error ? err.message : "Could not reach the device.",
      variant: "destructive",
    });
  };

  const unlockDoor = useUnlockDoor({
    mutation: { onSuccess: handleActionResult("unlock"), onError: handleActionError("unlock") },
  });
  const lockDoor = useLockDoor({
    mutation: { onSuccess: handleActionResult("lock"), onError: handleActionError("lock") },
  });
  const lockdownDevice = useLockdownDevice({
    mutation: { onSuccess: handleActionResult("lockdown"), onError: handleActionError("lockdown") },
  });
  const normalModeDevice = useNormalModeDevice({
    mutation: { onSuccess: handleActionResult("normal"), onError: handleActionError("normal") },
  });

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [showNetInfo, setShowNetInfo] = useState(false);
  const [showDiscovery, setShowDiscovery] = useState(false);
  const [formData, setFormData] = useState({
    name: "", host: "", username: "", password: "", port: 80, protocol: "http", localIp: "", localPort: 80,
  });

  const devices = data?.devices || [];

  const handleAddDevice = () => {
    if (!formData.host || !formData.username || !formData.password) return;
    addDevice.mutate(
      {
        data: {
          name: formData.name || formData.host,
          host: formData.host,
          port: Number(formData.port),
          username: formData.username,
          password: formData.password,
          ...(formData.localIp ? { localIp: formData.localIp } : {}),
          ...(formData.localPort ? { localPort: Number(formData.localPort) } : {}),
        },
      },
      {
        onSuccess: () => {
          setIsAddOpen(false);
          setFormData({ name: "", host: "", username: "", password: "", port: 80, protocol: "http", localIp: "", localPort: 80 });
          queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
        },
      },
    );
  };

  const handleDelete = (deviceId: string) => {
    if (confirm("Remove hardware unit from command center?")) {
      removeDevice.mutate({ deviceId }, {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
      });
    }
  };

  const handleAction = (action: "unlock" | "lock" | "lockdown" | "normal", deviceId: string) => {
    switch (action) {
      case "unlock": unlockDoor.mutate({ deviceId, doorNo: 1 }); break;
      case "lock": lockDoor.mutate({ deviceId, doorNo: 1 }); break;
      case "lockdown": lockdownDevice.mutate({ deviceId }); break;
      case "normal": normalModeDevice.mutate({ deviceId }); break;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">HARDWARE UPLINK</h2>
          <p className="text-muted-foreground font-mono text-sm">Access control endpoints</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/control"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-sm border text-secondary/80 bg-secondary/5 border-secondary/20 hover:bg-secondary/15 transition-colors"
            title="Open mobile-optimized staff control panel"
          >
            <Smartphone className="h-3 w-3" /> Staff Control
          </a>
          <button
            onClick={() => { setShowDiscovery((v) => !v); setShowNetInfo(false); }}
            className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-sm border transition-colors ${showDiscovery ? "bg-primary/20 border-primary/40 text-primary" : "text-primary/70 bg-primary/5 border-primary/20 hover:bg-primary/15"}`}
          >
            <Search className="h-3 w-3" /> Find Device
          </button>
          <button
            onClick={() => { setShowNetInfo((v) => !v); setShowDiscovery(false); }}
            className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-sm border transition-colors ${showNetInfo ? "bg-amber-400/20 border-amber-400/40 text-amber-400" : "text-amber-400/70 bg-amber-400/5 border-amber-400/20 hover:bg-amber-400/15"}`}
          >
            <Info className="h-3 w-3" /> Network Help
          </button>
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button className="bg-primary text-black hover:bg-primary/90 font-mono">
                <Plus className="mr-2 h-4 w-4" /> REGISTER HARDWARE
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border border-primary/50 text-foreground">
              <DialogHeader>
                <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary">NEW ENDPOINT</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4 font-mono">
                <div className="flex items-start gap-2 p-3 rounded border border-amber-400/30 bg-amber-400/5 text-amber-400 text-[11px]">
                  <Globe className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                  <span>Use a <strong>public IP or DDNS hostname</strong> — local LAN addresses (192.168.x.x) are not reachable from the cloud server.</span>
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Device Name</label>
                  <Input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="bg-black/50 border-border" placeholder="Front Door" />
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2 col-span-2">
                    <label className="text-xs uppercase text-muted-foreground">IP / Host (public)</label>
                    <Input value={formData.host} onChange={(e) => setFormData({ ...formData, host: e.target.value })} className="bg-black/50 border-border" placeholder="203.0.113.10 or mygym.ddns.net" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs uppercase text-muted-foreground">Port</label>
                    <Input type="number" value={formData.port} onChange={(e) => setFormData({ ...formData, port: Number(e.target.value) })} className="bg-black/50 border-border" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs uppercase text-muted-foreground">Username</label>
                    <Input value={formData.username} onChange={(e) => setFormData({ ...formData, username: e.target.value })} className="bg-black/50 border-border" placeholder="admin" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs uppercase text-muted-foreground">Password</label>
                    <Input type="password" value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="bg-black/50 border-border" />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Local LAN IP <span className="normal-case text-muted-foreground/60">(optional — for on-site sync)</span></label>
                  <Input value={formData.localIp} onChange={(e) => setFormData({ ...formData, localIp: e.target.value })} className="bg-black/50 border-border" placeholder="192.168.1.108" />
                  <p className="text-[10px] text-muted-foreground/60 leading-relaxed">Used only by the on-site front-desk sync service. The production host above remains unchanged.</p>
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Local LAN Port</label>
                  <Input type="number" min={1} max={65535} value={formData.localPort} onChange={(e) => setFormData({ ...formData, localPort: Number(e.target.value) })} className="bg-black/50 border-border" />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsAddOpen(false)}>CANCEL</Button>
                <Button onClick={handleAddDevice} disabled={addDevice.isPending} className="bg-primary text-black">
                  INITIALIZE
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* ── Find Your Device panel ── */}
      {showDiscovery && (
        <div className="border border-primary/30 bg-primary/5 rounded-lg p-4 space-y-4 font-mono text-sm">
          <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider">
            <Search className="h-4 w-4" /> Find Your Hikvision Device on the Network
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Because this app runs in the cloud, it cannot scan your gym's local Wi-Fi directly.
            Use one of these two methods to find your device's IP address:
          </p>

          {/* Option 1 — Script */}
          <div className="rounded border border-primary/20 bg-black/30 p-3 space-y-3">
            <div className="flex items-center gap-2 text-primary text-[11px] font-bold uppercase tracking-wider">
              <Terminal className="h-3.5 w-3.5" />
              Option 1 — Run the discovery script (recommended)
            </div>
            <ol className="text-muted-foreground text-xs space-y-1.5 pl-1 list-none">
              <li className="flex gap-2"><span className="text-primary font-bold flex-shrink-0">1.</span>Make sure <strong className="text-foreground">Node.js 18+</strong> is installed on a PC connected to your gym's Wi-Fi.</li>
              <li className="flex gap-2"><span className="text-primary font-bold flex-shrink-0">2.</span>Download the script below and open a terminal in the same folder.</li>
              <li className="flex gap-2"><span className="text-primary font-bold flex-shrink-0">3.</span>Run: <code className="bg-black/50 px-1.5 py-0.5 rounded text-primary border border-primary/20">node discover-hikvision.mjs</code></li>
              <li className="flex gap-2"><span className="text-primary font-bold flex-shrink-0">4.</span>The script prints a table of found devices. Note the <strong className="text-foreground">IP address</strong>.</li>
            </ol>
            <a
              href="/api/hik/discover-script"
              download="discover-hikvision.mjs"
              className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider bg-primary text-black hover:bg-primary/80 px-3 py-1.5 rounded-sm transition-colors font-bold"
            >
              <Download className="h-3.5 w-3.5" /> Download discover-hikvision.mjs
            </a>
            {/* Sample output */}
            <div>
              <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Sample output:</div>
              <pre className="text-[10px] leading-relaxed text-primary/80 bg-black/50 border border-primary/10 rounded p-2 overflow-x-auto">{`Deffizzy — Hikvision Network Discovery
Detected subnet(s): 192.168.1
Scanning 192.168.1.1 – 192.168.1.254 on port 80 ...
  Checked 254/254.

  Found 1 Hikvision device(s):

  IP Address         Port    Device Name              Model                   Serial Number         Auth?
  ---------------------------------------------------------------------------------------------------
  192.168.1.108      80      Deffizzy Access Door      DS-K1T671TM-3XF        DS-K1T0502FU2026001   no

  ✓ Next steps:
    1. Note the IP address above (this is your LOCAL LAN address).
    2. Port-forward port 80 → that IP on your router.
    3. Register with your PUBLIC IP in Deffizzy.`}</pre>
            </div>
          </div>

          {/* Option 2 — SADP */}
          <div className="rounded border border-border/50 bg-black/20 p-3 space-y-2">
            <div className="flex items-center gap-2 text-muted-foreground text-[11px] font-bold uppercase tracking-wider">
              <Globe className="h-3.5 w-3.5" />
              Option 2 — Hikvision SADP Tool (Windows only)
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Hikvision's free official tool scans your LAN for all Hikvision devices automatically.
            </p>
            <a
              href="https://www.hikvision.com/en/support/download/software/sadp-software/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground border border-border hover:text-foreground hover:border-foreground/50 px-3 py-1.5 rounded-sm transition-colors"
            >
              <Globe className="h-3 w-3" /> Open Hikvision SADP Download Page ↗
            </a>
          </div>

          <p className="text-muted-foreground/60 text-[10px] leading-relaxed">
            After finding the local IP, set up port-forwarding on your router and register the device here using your <strong className="text-foreground">public IP</strong> or <strong className="text-foreground">DDNS hostname</strong>.
          </p>
        </div>
      )}

      {/* Network connectivity help panel */}
      {showNetInfo && (
        <div className="border border-amber-400/30 bg-amber-400/5 rounded-lg p-4 space-y-3 font-mono text-sm">
          <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-wider">
            <AlertTriangle className="h-4 w-4" /> Network Connectivity Requirements
          </div>
          <div className="text-muted-foreground text-xs space-y-2 leading-relaxed">
            <p>
              This management system runs on a <strong className="text-foreground">cloud server</strong>. To control your Hikvision device, the device must be reachable over the internet:
            </p>
            <ul className="list-none space-y-1.5 pl-2">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-3.5 w-3.5 text-primary flex-shrink-0 mt-0.5" />
                <span><strong className="text-foreground">Port-forward</strong> the device's HTTP port (default 80) on your router to a public IP address.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-3.5 w-3.5 text-primary flex-shrink-0 mt-0.5" />
                <span>Use a <strong className="text-foreground">DDNS service</strong> (e.g. Hikvision HiDDNS, No-IP, DuckDNS) so you have a stable hostname.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-3.5 w-3.5 text-primary flex-shrink-0 mt-0.5" />
                <span>Register the device here with your <strong className="text-foreground">public IP or DDNS hostname</strong> — not the local LAN address (192.168.x.x / 10.x.x.x).</span>
              </li>
              <li className="flex items-start gap-2">
                <XCircle className="h-3.5 w-3.5 text-destructive flex-shrink-0 mt-0.5" />
                <span>Local LAN addresses are only accessible from devices on the <strong className="text-foreground">same network</strong> as the device — not from the cloud.</span>
              </li>
            </ul>
            <p className="text-amber-400/70 text-[11px] pt-1">
              Hikvision devices support HiDDNS natively under <em>System → Network → Advanced Settings → Platform Access</em>.
            </p>
          </div>
        </div>
      )}

      {/* Device grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {isLoading ? (
          <div className="col-span-full text-center py-10 font-mono text-muted-foreground">SCANNING NETWORK...</div>
        ) : devices.length === 0 ? (
          <div className="col-span-full py-16 text-center text-muted-foreground font-mono border border-dashed border-border rounded-lg bg-black/20">
            No hardware endpoints registered.
          </div>
        ) : (
          devices.map((device) => (
            <DeviceCard
              key={device.id}
              device={device}
              onDelete={handleDelete}
              onAction={handleAction}
              actionPending={
                (unlockDoor.isPending || lockDoor.isPending || lockdownDevice.isPending || normalModeDevice.isPending)
                  ? unlockDoor.variables?.deviceId === device.id && unlockDoor.isPending
                    ? "unlock"
                    : lockDoor.variables?.deviceId === device.id && lockDoor.isPending
                      ? "lock"
                      : lockdownDevice.variables?.deviceId === device.id && lockdownDevice.isPending
                        ? "lockdown"
                        : normalModeDevice.variables?.deviceId === device.id && normalModeDevice.isPending
                          ? "normal"
                          : null
                  : null
              }
            />
          ))
        )}
      </div>

      <LocalSyncHistoryPanel devices={devices} />
    </div>
  );
}

function DeviceCard({
  device, onDelete, onAction, actionPending,
}: {
  device: any;
  onDelete: (id: string) => void;
  onAction: (action: any, id: string) => void;
  actionPending?: "unlock" | "lock" | "lockdown" | "normal" | null;
}) {
  const { data: status, isLoading, refetch } = useGetDeviceStatus(device.id, {
    query: {
      enabled: true,
      queryKey: ["deviceStatus", device.id],
      refetchInterval: 60000,
      refetchIntervalInBackground: false,
    },
  });
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [bulkResults, setBulkResults] = useState<{ employeeNo: string; name: string; pushed: boolean; error?: string }[] | null>(null);
  const [showBulkResults, setShowBulkResults] = useState(false);
  const [showErrorDetail, setShowErrorDetail] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncingFaces, setSyncingFaces] = useState(false);
  const [pullingHistory, setPullingHistory] = useState(false);
  const [resettingValidity, setResettingValidity] = useState(false);
  const [localSettingsOpen, setLocalSettingsOpen] = useState(false);
  const [localIp, setLocalIp] = useState("");
  const [localPort, setLocalPort] = useState(80);
  const [savingLocalSettings, setSavingLocalSettings] = useState(false);
  const [productionSettingsOpen, setProductionSettingsOpen] = useState(false);
  const [productionHost, setProductionHost] = useState("");
  const [productionPort, setProductionPort] = useState(443);
  const [productionProtocol, setProductionProtocol] = useState<"http" | "https">("https");
  const [savingProductionSettings, setSavingProductionSettings] = useState(false);
  const token = typeof window !== "undefined" ? localStorage.getItem("deffizzy_token") : null;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleImportMembers = async () => {
    setImporting(true);
    try {
      const r = await fetch(`/api/hik/devices/${device.id}/import-members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({}),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Import failed");
      toast({
        title: "Import complete",
        description: `${data.imported} member${data.imported === 1 ? "" : "s"} imported, ${data.skipped} skipped (already exist)${data.failed ? `, ${data.failed} failed` : ""}. Fill in package, payment, and contact details for imported members.`,
      });
      if (data.imported > 0) {
        queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });
      }
    } catch (err) {
      toast({
        title: "Import failed",
        description: (err as Error).message,
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  const handleResetValidity = async () => {
    setResettingValidity(true);
    try {
      const r = await fetch(`/api/hik/devices/${device.id}/reset-validity`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({}),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Reset failed");
      toast({
        title: "Device validity reset",
        description: `${data.fixed} member${data.fixed === 1 ? "" : "s"} updated to Long-Term on device${data.failed ? `, ${data.failed} failed` : ""}.`,
      });
    } catch (err) {
      toast({ title: "Reset failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setResettingValidity(false);
    }
  };

  const handleSyncFaces = async () => {
    setSyncingFaces(true);
    try {
      const r = await fetch(`/api/hik/devices/${device.id}/sync-faces`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({}),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Face sync failed");
      toast({
        title: "Face sync complete",
        description: `${data.synced} face${data.synced === 1 ? "" : "s"} downloaded from device${data.skipped ? `, ${data.skipped} had no face on device` : ""}${data.failed ? `, ${data.failed} failed` : ""}.`,
      });
    } catch (err) {
      toast({ title: "Face sync failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setSyncingFaces(false);
    }
  };

  const handlePullHistory = async () => {
    setPullingHistory(true);
    try {
      const r = await fetch(`/api/hik/devices/${device.id}/pull-history`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ years: 1 }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "History pull failed");
      toast({
        title: "History pulled",
        description: `${data.inserted} access event${data.inserted === 1 ? "" : "s"} imported from device (${data.skipped} skipped). Check the Attendance tab for details.`,
      });
    } catch (err) {
      toast({ title: "Pull history failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setPullingHistory(false);
    }
  };

  const handleBulkSync = async () => {
    setBulkSyncing(true);
    setBulkResults(null);
    setShowBulkResults(false);
    try {
      const r = await fetch(`/api/hik/devices/${device.id}/bulk-sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({}),
      });
      const data = await r.json();
      setBulkResults(data.results ?? []);
      setShowBulkResults(true);
    } catch {
      setBulkResults([]);
      setShowBulkResults(true);
    } finally {
      setBulkSyncing(false);
    }
  };

  const isOnline = status?.online;
  const diag = diagnoseError(status?.error);

  const { data: alertsData } = useGetDeviceAlerts(device.id, {
    query: {
      enabled: !!isOnline,
      refetchInterval: 120000,
      refetchIntervalInBackground: false,
      queryKey: ["deviceAlerts", device.id],
    },
  });
  const [showAlerts, setShowAlerts] = useState(false);
  const alertCount = alertsData?.alerts?.length ?? 0;

  const openLocalSettings = (open: boolean) => {
    if (open) {
      setLocalIp(device.localIp ?? "");
      setLocalPort(Number(device.localPort ?? device.port ?? 80));
    }
    setLocalSettingsOpen(open);
  };

  const saveLocalSettings = async () => {
    setSavingLocalSettings(true);
    try {
      const response = await fetch(`/api/hik/devices/${encodeURIComponent(device.id)}/local-network`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          localIp: localIp.trim() || null,
          localPort: Number(localPort) || 80,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not save local network settings");
      toast({ title: "Local network settings saved", description: "Front Desk sync can now use the configured LAN endpoint." });
      setLocalSettingsOpen(false);
      queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
    } catch (err) {
      toast({ title: "Could not save local settings", description: (err as Error).message, variant: "destructive" });
    } finally {
      setSavingLocalSettings(false);
    }
  };

  const openProductionSettings = (open: boolean) => {
    if (open) {
      setProductionHost(device.host ?? "");
      setProductionPort(Number(device.port ?? 443));
      setProductionProtocol(device.protocol === "http" ? "http" : "https");
    }
    setProductionSettingsOpen(open);
  };

  const saveProductionSettings = async () => {
    setSavingProductionSettings(true);
    try {
      const response = await fetch(`/api/hik/devices/${encodeURIComponent(device.id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          host: productionHost.trim(),
          port: Number(productionPort),
          protocol: productionProtocol,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not save production endpoint");
      toast({
        title: "Production endpoint saved",
        description: "The device will now be checked through the updated cloud endpoint.",
      });
      setProductionSettingsOpen(false);
      await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
      await queryClient.invalidateQueries({ queryKey: ["deviceStatus", device.id] });
    } catch (err) {
      toast({
        title: "Could not save production endpoint",
        description: (err as Error).message,
        variant: "destructive",
      });
    } finally {
      setSavingProductionSettings(false);
    }
  };

  return (
    <Card className="bg-card/40 border-border relative overflow-hidden group">
      <div className={`absolute top-0 left-0 w-full h-1 ${isOnline ? "bg-primary shadow-[0_0_10px_hsl(var(--primary))]" : "bg-destructive shadow-[0_0_10px_hsl(var(--destructive))]"}`} />

      <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="font-display font-bold text-lg text-white tracking-wide truncate">{device.name}</CardTitle>
          <div className="font-mono text-xs text-muted-foreground mt-1 flex items-center gap-2">
            <span className="truncate">{device.host}:{device.port}</span>
            <button onClick={() => refetch()} className="hover:text-primary transition-colors flex-shrink-0" title="Refresh status">
              <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <Dialog open={localSettingsOpen} onOpenChange={openLocalSettings}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="sm" className="font-mono text-[10px] text-muted-foreground hover:text-primary">
                <Settings2 className="mr-1 h-3 w-3" /> LAN
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border border-primary/50 text-foreground">
              <DialogHeader>
                <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary">LOCAL LAN SYNC</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4 font-mono">
                <p className="text-xs text-muted-foreground">
                  Configure the on-site address separately from the production host. Only the local sync workstation uses these values.
                </p>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Local IP address</label>
                  <Input value={localIp} onChange={(e) => setLocalIp(e.target.value)} className="bg-black/50 border-border" placeholder="192.168.0.118" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Local port</label>
                  <Input type="number" min={1} max={65535} value={localPort} onChange={(e) => setLocalPort(Number(e.target.value))} className="bg-black/50 border-border" />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setLocalSettingsOpen(false)}>CANCEL</Button>
                <Button onClick={() => void saveLocalSettings()} disabled={savingLocalSettings} className="bg-primary text-black">
                  {savingLocalSettings ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Settings2 className="mr-2 h-4 w-4" />}
                  SAVE LAN SETTINGS
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Dialog open={productionSettingsOpen} onOpenChange={openProductionSettings}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="sm" className="font-mono text-[10px] text-muted-foreground hover:text-primary">
                <Globe className="mr-1 h-3 w-3" /> PROD
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border border-primary/50 text-foreground">
              <DialogHeader>
                <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary">PRODUCTION ENDPOINT</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4 font-mono">
                <p className="text-xs text-muted-foreground">
                  This is the endpoint used by Render and the cloud admin page. Keep the LAN address in the separate LAN settings.
                </p>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Public host</label>
                  <Input
                    value={productionHost}
                    onChange={(e) => setProductionHost(e.target.value)}
                    className="bg-black/50 border-border"
                    placeholder="audible-overprice-passover.ngrok-free.dev"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs uppercase text-muted-foreground">Port</label>
                    <Input
                      type="number"
                      min={1}
                      max={65535}
                      value={productionPort}
                      onChange={(e) => setProductionPort(Number(e.target.value))}
                      className="bg-black/50 border-border"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs uppercase text-muted-foreground">Protocol</label>
                    <select
                      value={productionProtocol}
                      onChange={(e) => setProductionProtocol(e.target.value as "http" | "https")}
                      className="h-10 w-full rounded-md border border-border bg-black/50 px-3 text-sm text-foreground"
                    >
                      <option value="https">HTTPS</option>
                      <option value="http">HTTP</option>
                    </select>
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setProductionSettingsOpen(false)}>CANCEL</Button>
                <Button onClick={() => void saveProductionSettings()} disabled={savingProductionSettings} className="bg-primary text-black">
                  {savingProductionSettings ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Globe className="mr-2 h-4 w-4" />}
                  SAVE PRODUCTION ENDPOINT
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          {alertCount > 0 && (
            <button
              onClick={() => setShowAlerts((v) => !v)}
              className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider border border-amber-400/50 text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded animate-pulse"
              title={`${alertCount} door alert${alertCount !== 1 ? "s" : ""}`}
            >
              <Bell className="h-2.5 w-2.5" /> {alertCount}
            </button>
          )}
          <Badge variant="outline" className={`font-mono text-[10px] uppercase tracking-wider flex items-center gap-1 ${isOnline ? "border-primary text-primary bg-primary/10" : "border-destructive text-destructive bg-destructive/10"}`}>
            {isLoading ? (
              <><Loader2 className="h-2.5 w-2.5 animate-spin" /> PINGING</>
            ) : isOnline ? (
              <><Wifi className="h-2.5 w-2.5" /> ONLINE</>
            ) : (
              <><WifiOff className="h-2.5 w-2.5" /> OFFLINE</>
            )}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* Alert panel */}
        {alertCount > 0 && showAlerts && (
          <div className="bg-amber-400/5 border border-amber-400/30 rounded p-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-amber-400 text-[11px] font-mono font-bold uppercase tracking-wider">
              <Bell className="h-3 w-3" /> Door Alerts — last 4h
            </div>
            <div className="max-h-28 overflow-y-auto space-y-1">
              {alertsData?.alerts?.map((a) => (
                <div key={a.eventId} className="flex items-start gap-2 text-[10px] font-mono">
                  <span className="text-amber-400/70 flex-shrink-0 mt-0.5">
                    {new Date(a.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <span className="text-foreground/80">{a.name}</span>
                  {(a.doorNo ?? 0) > 0 && <span className="text-muted-foreground/60 flex-shrink-0">Door {a.doorNo}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Info / Error box */}
        {isOnline ? (
          <div className="text-xs font-mono text-muted-foreground bg-black/40 p-2 rounded border border-white/5">
            {status?.deviceName && <div className="text-foreground font-bold truncate">{status.deviceName}</div>}
            {status?.model && <div>Model: {status.model}</div>}
            {status?.firmware && <div>FW: {status.firmware}</div>}
            {status?.location && <div>Location: {status.location}</div>}
          </div>
        ) : status && !isLoading ? (
          <div className="bg-destructive/5 border border-destructive/30 rounded p-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-destructive text-[11px] font-mono font-bold">
              <AlertTriangle className="h-3 w-3 flex-shrink-0" />
              {diag.label}
            </div>
            <p className="text-muted-foreground text-[10px] font-mono leading-relaxed">{diag.hint}</p>
            {diag.kind === "route" && (
              <div className="flex items-center gap-1.5 text-amber-400/80 text-[10px] font-mono pt-0.5">
                <Globe className="h-3 w-3 flex-shrink-0" />
                Registered host: <span className="font-bold text-amber-400">{device.host}</span>
              </div>
            )}
            {device.localIp && (
              <a
                href={`http://${device.localIp}:${device.port}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-primary text-[10px] font-mono hover:underline pt-0.5"
                title="Open device web interface on your local network"
              >
                <ExternalLink className="h-3 w-3 flex-shrink-0" />
                Direct access via local IP ({device.localIp})
              </a>
            )}
            {status.error != null && (
              <button
                onClick={() => setShowErrorDetail((v) => !v)}
                className="text-[9px] font-mono text-muted-foreground/50 hover:text-muted-foreground flex items-center gap-1"
              >
                {showErrorDetail ? <ChevronUp className="h-2.5 w-2.5" /> : <ChevronDown className="h-2.5 w-2.5" />}
                Raw error
              </button>
            )}
            {showErrorDetail && status.error != null && (
              <div className="text-[9px] font-mono text-destructive/70 bg-black/30 rounded p-1.5 break-all">{String(status.error)}</div>
            )}
          </div>
        ) : (
          <div className="h-12 bg-black/40 rounded border border-white/5 animate-pulse" />
        )}

        {/* Action buttons */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline" size="sm"
            className="font-mono text-xs border-primary/50 text-primary hover:bg-primary/20 hover:text-primary disabled:opacity-40"
            onClick={() => onAction("unlock", device.id)}
            disabled={!isOnline || !!actionPending}
          >
            {actionPending === "unlock" ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Unlock className="mr-2 h-3 w-3" />} UNLOCK
          </Button>
          <Button
            variant="outline" size="sm"
            className="font-mono text-xs border-secondary/50 text-secondary hover:bg-secondary/20 hover:text-secondary disabled:opacity-40"
            onClick={() => onAction("lock", device.id)}
            disabled={!isOnline || !!actionPending}
          >
            {actionPending === "lock" ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Lock className="mr-2 h-3 w-3" />} SECURE
          </Button>
          <Button
            variant="outline" size="sm"
            className="font-mono text-xs border-destructive text-destructive hover:bg-destructive hover:text-black col-span-2 disabled:opacity-40"
            onClick={() => onAction("lockdown", device.id)}
            disabled={!isOnline || !!actionPending}
          >
            {actionPending === "lockdown" ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <ShieldAlert className="mr-2 h-3 w-3" />} INITIATE LOCKDOWN
          </Button>
        </div>

        <Button
          variant="outline" size="sm"
          className="w-full font-mono text-xs border-primary/30 text-primary hover:bg-primary/10 disabled:opacity-40"
          onClick={handleBulkSync}
          disabled={!isOnline || bulkSyncing}
        >
          {bulkSyncing ? (
            <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Syncing Members…</>
          ) : (
            <><Users className="mr-2 h-3 w-3" /> Sync All Active Members</>
          )}
        </Button>

        <Button
          variant="outline" size="sm"
          className="w-full font-mono text-xs border-secondary/30 text-secondary hover:bg-secondary/10 disabled:opacity-40"
          onClick={handleImportMembers}
          disabled={!isOnline || importing}
          title="Pull members already on this device into the app — copies name, employee number, card, start date, and expiry date. Fill in package and payment info after."
        >
          {importing ? (
            <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Importing…</>
          ) : (
            <><UserPlus className="mr-2 h-3 w-3" /> Import Members From Device</>
          )}
        </Button>

        <Button
          variant="outline" size="sm"
          className="w-full font-mono text-xs border-destructive/30 text-destructive/70 hover:text-destructive hover:border-destructive/60 hover:bg-destructive/5 disabled:opacity-40"
          onClick={handleResetValidity}
          disabled={!isOnline || resettingValidity}
          title="Re-push all members to the device as Long-Term users, removing the fake today+1yr expiry dates the app previously wrote."
        >
          {resettingValidity ? (
            <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Resetting…</>
          ) : (
            <><RefreshCw className="mr-2 h-3 w-3" /> Reset Device Validity Dates</>
          )}
        </Button>

        <Button
          variant="outline" size="sm"
          className="w-full font-mono text-xs border-amber-400/30 text-amber-400 hover:bg-amber-400/10 disabled:opacity-40"
          onClick={handleSyncFaces}
          disabled={!isOnline || syncingFaces}
          title="Download face photos stored on the device and save them to member profiles."
        >
          {syncingFaces ? (
            <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Syncing Faces…</>
          ) : (
            <><Download className="mr-2 h-3 w-3" /> Pull Faces From Device</>
          )}
        </Button>

        <Button
          variant="outline" size="sm"
          className="w-full font-mono text-xs border-border text-muted-foreground hover:text-foreground hover:border-border/80 disabled:opacity-40"
          onClick={handlePullHistory}
          disabled={!isOnline || pullingHistory}
          title="Download the last 1 year of access events (card swipes, face scans) from the device into your attendance history."
        >
          {pullingHistory ? (
            <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Pulling History…</>
          ) : (
            <><Search className="mr-2 h-3 w-3" /> Pull Access History</>
          )}
        </Button>

        {bulkResults !== null && (
          <div className="space-y-1">
            <button
              onClick={() => setShowBulkResults((v) => !v)}
              className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground hover:text-foreground w-full"
            >
              {showBulkResults ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {bulkResults.filter((r) => r.pushed).length}/{bulkResults.length} members synced
            </button>
            {showBulkResults && (
              <div className="max-h-32 overflow-y-auto space-y-0.5 rounded border border-border/50 p-1.5">
                {bulkResults.map((r) => (
                  <div key={r.employeeNo} className={`flex items-center gap-2 text-[10px] font-mono py-0.5 px-1 rounded ${r.pushed ? "text-primary" : "text-destructive"}`}>
                    {r.pushed ? <CheckCircle className="h-2.5 w-2.5 flex-shrink-0" /> : <XCircle className="h-2.5 w-2.5 flex-shrink-0" />}
                    <span className="truncate flex-1">{r.name || r.employeeNo}</span>
                    {r.error && <span className="truncate text-destructive/70 max-w-[80px]" title={r.error}>err</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Delete button */}
        <Button
          variant="ghost" size="icon"
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive/20 h-8 w-8"
          onClick={() => onDelete(device.id)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  );
}
