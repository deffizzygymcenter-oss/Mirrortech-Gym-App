import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { CheckCircle2, Loader2, LogOut, RefreshCw, ShieldCheck, Wifi, WifiOff, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";

type LocalDevice = {
  id: string;
  name: string;
  ready: boolean;
};

type DeviceStatus = {
  online: boolean;
  model?: string;
  error?: string;
};

type SyncRow = {
  employeeNo: string;
  name: string;
  pushed: boolean;
  cardPushed?: boolean;
  facePushed?: boolean;
  error?: string;
};

type SyncResult = {
  deviceName: string;
  results: SyncRow[];
  pushed: number;
  failed: number;
  total: number;
  error?: string;
};

function apiHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const localSyncMode = import.meta.env.VITE_LOCAL_SYNC_MODE === "true";
const localSyncApiOrigin = localSyncMode ? "" : "http://127.0.0.1:18081";

function localSyncUrl(path: string): string {
  return `${localSyncApiOrigin}/api${path}`;
}

export default function LocalSyncPage() {
  const { user, token, loading: authLoading, logout } = useAuth();
  const [, setLocation] = useLocation();
  const [devices, setDevices] = useState<LocalDevice[]>([]);
  const [statuses, setStatuses] = useState<Record<string, DeviceStatus>>({});
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(localSyncUrl("/local-sync/devices"), { headers: apiHeaders(token) });
      const data = (await response.json()) as { devices?: LocalDevice[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load local devices");
      setDevices(data.devices ?? []);
    } catch (err) {
      const message = (err as Error).message;
      setError(
        message === "Failed to fetch"
          ? "The local sync helper is not reachable. Open the public gym URL on the gym front-desk PC while its local services are running."
          : message,
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!authLoading && !user) setLocation("/");
  }, [authLoading, user, setLocation]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const checkStatus = async (device: LocalDevice) => {
    if (!token) return;
    setStatuses((current) => ({ ...current, [device.id]: { online: false } }));
    try {
      const response = await fetch(localSyncUrl(`/local-sync/devices/${encodeURIComponent(device.id)}/status`), {
        headers: apiHeaders(token),
      });
      const data = (await response.json()) as DeviceStatus;
      setStatuses((current) => ({ ...current, [device.id]: data }));
    } catch (err) {
      setStatuses((current) => ({
        ...current,
        [device.id]: { online: false, error: (err as Error).message },
      }));
    }
  };

  const pushMembers = async (device: LocalDevice) => {
    if (!token || !device.ready) return;
    setSyncingId(device.id);
    setSyncResult(null);
    setError(null);
    try {
      const response = await fetch(localSyncUrl(`/local-sync/devices/${encodeURIComponent(device.id)}/push-members`), {
        method: "POST",
        headers: apiHeaders(token),
      });
      const data = (await response.json()) as SyncResult;
      if (!response.ok && !data.results) throw new Error(data.error || "Local member sync failed");
      setSyncResult(data);
      await checkStatus(device);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncingId(null);
    }
  };

  const signOut = () => {
    logout();
    setLocation("/");
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60 bg-card/80">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-primary">iSHIELD front desk</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight">Local member sync</h1>
          </div>
          <Button variant="outline" size="sm" onClick={signOut}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-4xl space-y-5 px-5 py-6">
        <section className="border border-primary/25 bg-primary/5 p-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              <h2 className="font-semibold">LAN-only sync channel</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Signed in as <span className="font-medium text-foreground">{user.username}</span>. This workstation
                sends member records, cards, and face photos to the configured local terminal. Cloud admin traffic is unchanged.
              </p>
            </div>
          </div>
        </section>

        {error && (
          <div className="flex items-start gap-2 border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <section className="border border-border/60 bg-card">
          <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
            <div>
              <h2 className="font-semibold">Local sync terminal</h2>
              <p className="text-xs text-muted-foreground">The terminal address is managed by an administrator.</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void loadDevices()} disabled={loading}>
              <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
            </Button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading terminals…
            </div>
          ) : devices.length === 0 ? (
            <div className="px-4 py-8 text-sm text-muted-foreground">No Hikvision terminals are configured.</div>
          ) : (
            <div className="divide-y divide-border/60">
              {devices.map((device) => {
                const status = statuses[device.id];
                const busy = syncingId === device.id;
                return (
                  <div key={device.id} className="space-y-3 px-4 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {status?.online ? (
                          <Wifi className="mt-0.5 h-5 w-5 text-emerald-500" />
                        ) : (
                          <WifiOff className="mt-0.5 h-5 w-5 text-muted-foreground" />
                        )}
                        <div>
                          <h3 className="font-medium">{device.name}</h3>
                          {status && (
                            <p className={`mt-1 text-xs ${status.online ? "text-emerald-500" : "text-destructive"}`}>
                              {status.online
                                 ? `Online${status.model ? ` · ${status.model}` : ""}`
                                : status.error || "Offline"}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => void checkStatus(device)}>
                          <RefreshCw /> Check status
                        </Button>
                        <Button size="sm" onClick={() => void pushMembers(device)} disabled={!device.ready || busy}>
                          {busy ? <Loader2 className="animate-spin" /> : <Wifi />}
                          {busy ? "Syncing…" : "Sync active members"}
                        </Button>
                      </div>
                    </div>
                    {!device.ready && (
                      <p className="text-xs text-amber-500">Ask an administrator to configure this terminal’s LAN IP.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {syncResult && (
          <section className="border border-border/60 bg-card">
            <div className="border-b border-border/60 px-4 py-3">
              <h2 className="font-semibold">Latest sync: {syncResult.deviceName}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {syncResult.pushed} of {syncResult.total} active members pushed successfully.
                {syncResult.failed ? ` ${syncResult.failed} need attention.` : ""}
              </p>
            </div>
            <div className="max-h-80 divide-y divide-border/40 overflow-y-auto">
              {syncResult.results.map((row) => (
                <div key={row.employeeNo} className="flex items-start gap-3 px-4 py-3 text-sm">
                  {row.pushed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium">{row.name} <span className="font-mono text-xs text-muted-foreground">({row.employeeNo})</span></p>
                    <p className="text-xs text-muted-foreground">
                      User {row.pushed ? "pushed" : "failed"}
                      {row.cardPushed !== undefined ? ` · Card ${row.cardPushed ? "pushed" : "failed"}` : ""}
                      {row.facePushed !== undefined ? ` · Face ${row.facePushed ? "pushed" : "failed"}` : ""}
                    </p>
                    {row.error && <p className="mt-1 text-xs text-destructive">{row.error}</p>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}