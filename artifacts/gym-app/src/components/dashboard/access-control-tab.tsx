import { useState } from "react";
import { useListDevices, useAddDevice, useRemoveDevice, useGetDeviceStatus, getListDevicesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Lock, Unlock, ShieldAlert, Plus, Trash2, RefreshCw, Users,
  CheckCircle, XCircle, Loader2, ChevronDown, ChevronUp,
  Wifi, WifiOff, Info, AlertTriangle, Globe,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import { useUnlockDoor, useLockDoor, useLockdownDevice, useNormalModeDevice } from "@workspace/api-client-react";

/* ── Decode raw error strings into human-readable reasons ── */
function diagnoseError(err: string | null | undefined): { label: string; hint: string; kind: "route" | "auth" | "refused" | "tls" | "other" } {
  if (!err) return { label: "No response", hint: "Device did not respond.", kind: "other" };
  const e = err.toLowerCase();
  if (e.includes("etimedout") || e.includes("timed out") || e.includes("timeout"))
    return {
      label: "Connection timed out",
      hint: "The server cannot reach this IP. The device must be reachable from the internet — use a public IP or DDNS hostname, not a local LAN address (192.168.x.x / 10.x.x.x).",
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

export default function AccessControlTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListDevices();
  const addDevice = useAddDevice();
  const removeDevice = useRemoveDevice();

  const unlockDoor = useUnlockDoor();
  const lockDoor = useLockDoor();
  const lockdownDevice = useLockdownDevice();
  const normalModeDevice = useNormalModeDevice();

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [showNetInfo, setShowNetInfo] = useState(false);
  const [formData, setFormData] = useState({
    name: "", host: "", username: "", password: "", port: 80, protocol: "http",
  });

  const devices = data?.devices || [];

  const handleAddDevice = () => {
    if (!formData.host || !formData.username || !formData.password) return;
    addDevice.mutate(
      { data: { name: formData.name || formData.host, host: formData.host, port: Number(formData.port), username: formData.username, password: formData.password } },
      {
        onSuccess: () => {
          setIsAddOpen(false);
          setFormData({ name: "", host: "", username: "", password: "", port: 80, protocol: "http" });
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
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNetInfo((v) => !v)}
            className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-amber-400 bg-amber-400/10 border border-amber-400/20 px-3 py-1.5 rounded-sm hover:bg-amber-400/20 transition-colors"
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
            <DeviceCard key={device.id} device={device} onDelete={handleDelete} onAction={handleAction} />
          ))
        )}
      </div>
    </div>
  );
}

function DeviceCard({
  device, onDelete, onAction,
}: {
  device: any;
  onDelete: (id: string) => void;
  onAction: (action: any, id: string) => void;
}) {
  const { data: status, isLoading, refetch } = useGetDeviceStatus(device.id, {
    query: { enabled: true, queryKey: ["deviceStatus", device.id], refetchInterval: 30000 },
  });
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [bulkResults, setBulkResults] = useState<{ employeeNo: string; name: string; pushed: boolean; error?: string }[] | null>(null);
  const [showBulkResults, setShowBulkResults] = useState(false);
  const [showErrorDetail, setShowErrorDetail] = useState(false);
  const token = typeof window !== "undefined" ? localStorage.getItem("ishield_token") : null;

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
        <Badge variant="outline" className={`font-mono text-[10px] uppercase tracking-wider flex-shrink-0 flex items-center gap-1 ${isOnline ? "border-primary text-primary bg-primary/10" : "border-destructive text-destructive bg-destructive/10"}`}>
          {isLoading ? (
            <><Loader2 className="h-2.5 w-2.5 animate-spin" /> PINGING</>
          ) : isOnline ? (
            <><Wifi className="h-2.5 w-2.5" /> ONLINE</>
          ) : (
            <><WifiOff className="h-2.5 w-2.5" /> OFFLINE</>
          )}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-3">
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
            className="font-mono text-xs border-primary/50 text-primary hover:bg-primary/20 hover:text-primary"
            onClick={() => onAction("unlock", device.id)}
            disabled={!isOnline}
          >
            <Unlock className="mr-2 h-3 w-3" /> UNLOCK
          </Button>
          <Button
            variant="outline" size="sm"
            className="font-mono text-xs border-secondary/50 text-secondary hover:bg-secondary/20 hover:text-secondary"
            onClick={() => onAction("lock", device.id)}
            disabled={!isOnline}
          >
            <Lock className="mr-2 h-3 w-3" /> SECURE
          </Button>
          <Button
            variant="outline" size="sm"
            className="font-mono text-xs border-destructive text-destructive hover:bg-destructive hover:text-black col-span-2"
            onClick={() => onAction("lockdown", device.id)}
            disabled={!isOnline}
          >
            <ShieldAlert className="mr-2 h-3 w-3" /> INITIATE LOCKDOWN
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
