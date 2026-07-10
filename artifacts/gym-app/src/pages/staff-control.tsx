import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { useListDevices, useGetDeviceStatus, useUnlockDoor, useLockDoor, useLockdownDevice, useNormalModeDevice } from "@workspace/api-client-react";
import { Unlock, Lock, ShieldAlert, RotateCcw, Wifi, WifiOff, Loader2, RefreshCw, ArrowLeft, ShieldCheck } from "lucide-react";

function DevicePanel({ device }: { device: any }) {
  const { data: status, isLoading, refetch } = useGetDeviceStatus(device.id, {
    query: { enabled: true, queryKey: ["deviceStatus-ctrl", device.id], refetchInterval: 20000 },
  });
  const unlockDoor = useUnlockDoor();
  const lockDoor = useLockDoor();
  const lockdownDevice = useLockdownDevice();
  const normalModeDevice = useNormalModeDevice();
  const [feedback, setFeedback] = useState<{ msg: string; ok: boolean } | null>(null);

  const isOnline = status?.online;
  const busy =
    unlockDoor.isPending || lockDoor.isPending ||
    lockdownDevice.isPending || normalModeDevice.isPending;

  const act = (action: "unlock" | "lock" | "lockdown" | "normal") => {
    const cb = {
      onSuccess: () => setFeedback({ msg: action === "unlock" ? "Unlocked" : action === "lock" ? "Secured" : action === "lockdown" ? "Lockdown active" : "Normal mode", ok: true }),
      onError: () => setFeedback({ msg: "Command failed", ok: false }),
    };
    if (action === "unlock") unlockDoor.mutate({ deviceId: device.id, doorNo: 1 }, cb);
    else if (action === "lock") lockDoor.mutate({ deviceId: device.id, doorNo: 1 }, cb);
    else if (action === "lockdown") lockdownDevice.mutate({ deviceId: device.id }, cb);
    else normalModeDevice.mutate({ deviceId: device.id }, cb);
    setTimeout(() => setFeedback(null), 3000);
  };

  return (
    <div className="bg-card/60 border border-border rounded-2xl overflow-hidden">
      <div className={`h-1.5 w-full ${isOnline ? "bg-primary" : "bg-destructive"}`} />
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display font-bold text-xl text-white">{device.name}</div>
            <div className="font-mono text-xs text-muted-foreground mt-0.5">{device.location || device.host}</div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => refetch()} className="text-muted-foreground hover:text-primary transition-colors p-1">
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
            <div className={`flex items-center gap-1.5 text-xs font-mono font-bold uppercase px-2.5 py-1 rounded-full border ${isOnline ? "border-primary/50 text-primary bg-primary/10" : "border-destructive/50 text-destructive bg-destructive/10"}`}>
              {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isLoading ? "..." : isOnline ? "Online" : "Offline"}
            </div>
          </div>
        </div>

        {isOnline && status?.model && (
          <div className="font-mono text-xs text-muted-foreground bg-black/30 rounded-lg px-3 py-2">
            {status.model}{status.firmware ? ` · FW ${status.firmware}` : ""}
          </div>
        )}

        {feedback && (
          <div className={`text-sm font-mono text-center py-2 rounded-lg ${feedback.ok ? "bg-primary/15 text-primary border border-primary/30" : "bg-destructive/15 text-destructive border border-destructive/30"}`}>
            {feedback.msg}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => act("unlock")}
            disabled={!isOnline || busy}
            className="flex flex-col items-center justify-center gap-2 py-5 rounded-xl border-2 border-primary/40 text-primary bg-primary/10 active:bg-primary/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors touch-manipulation"
          >
            <Unlock className="h-8 w-8" />
            <span className="font-mono font-bold text-sm uppercase tracking-wider">Unlock</span>
          </button>

          <button
            onClick={() => act("lock")}
            disabled={!isOnline || busy}
            className="flex flex-col items-center justify-center gap-2 py-5 rounded-xl border-2 border-secondary/40 text-secondary bg-secondary/10 active:bg-secondary/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors touch-manipulation"
          >
            <Lock className="h-8 w-8" />
            <span className="font-mono font-bold text-sm uppercase tracking-wider">Secure</span>
          </button>

          <button
            onClick={() => act("lockdown")}
            disabled={!isOnline || busy}
            className="flex flex-col items-center justify-center gap-2 py-4 rounded-xl border-2 border-destructive text-destructive bg-destructive/10 active:bg-destructive/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors touch-manipulation"
          >
            <ShieldAlert className="h-7 w-7" />
            <span className="font-mono font-bold text-sm uppercase tracking-wider">Lockdown</span>
          </button>

          <button
            onClick={() => act("normal")}
            disabled={!isOnline || busy}
            className="flex flex-col items-center justify-center gap-2 py-4 rounded-xl border-2 border-border text-muted-foreground bg-white/5 active:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors touch-manipulation"
          >
            <RotateCcw className="h-7 w-7" />
            <span className="font-mono font-bold text-sm uppercase tracking-wider">Normal</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StaffControlPage() {
  const { token } = useAuth();
  const [, navigate] = useLocation();
  const { data, isLoading } = useListDevices();

  useEffect(() => {
    if (!token) navigate("/");
  }, [token, navigate]);

  const devices = data?.devices || [];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="sticky top-0 z-10 bg-background/90 backdrop-blur-sm border-b border-border">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <a href="/dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="h-5 w-5" />
            </a>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <span className="font-display font-bold text-primary tracking-widest text-sm uppercase">Deffizzy Control</span>
            </div>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Staff Panel</span>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : devices.length === 0 ? (
          <div className="text-center py-20 space-y-3">
            <ShieldCheck className="h-12 w-12 text-muted-foreground/40 mx-auto" />
            <p className="font-mono text-muted-foreground text-sm">No devices registered yet.</p>
            <a href="/dashboard" className="text-primary font-mono text-sm underline">Go to Dashboard → Access Control</a>
          </div>
        ) : (
          devices.map((d: any) => <DevicePanel key={d.id} device={d} />)
        )}
      </div>
    </div>
  );
}
