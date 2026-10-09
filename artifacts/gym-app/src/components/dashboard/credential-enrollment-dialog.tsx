import { useState, useRef, useEffect, useCallback } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CreditCard, Camera, Fingerprint, Wifi, WifiOff, CheckCircle,
  XCircle, Loader2, Upload, X, AlertTriangle, RefreshCw,
  ShieldCheck, Zap, Key,
} from "lucide-react";
import { localSyncAuthHeaders, localSyncUrl } from "@/lib/local-sync-client";
import WebcamCapture from "./webcam-capture";

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  credentialType?: string;
  startDate?: string;
  endDate?: string;
}

interface DeviceStatus {
  deviceId: string;
  deviceName: string;
  online: boolean;
  hasCard: boolean;
  hasFace: boolean;
  hasFingerprint: boolean;
  error?: string;
}

interface SyncResult {
  deviceId: string;
  deviceName: string;
  userPush: boolean;
  cardPush?: boolean;
  facePush?: boolean;
  error?: string;
}

interface Props {
  member: Member | null;
  open: boolean;
  onClose: () => void;
  fingerprintOnly?: boolean;
  nonModal?: boolean;
}

type Section = "rfid" | "face" | "fingerprint";

async function apiPost(url: string, body: unknown) {
  const token = localStorage.getItem("deffizzy_token");
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
  return data;
}

async function apiGet(url: string) {
  const token = localStorage.getItem("deffizzy_token");
  const r = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
  return data;
}

/* ── Fingerprint section ── */
function FingerprintSection({
  member, onTriggered,
}: { member: Member; onTriggered: () => void }) {
  const REQUIRED_CAPTURES = 3;
  const [templateB64, setTemplateB64] = useState<string | null>(null);
  const [captureQuality, setCaptureQuality] = useState<number | null>(null);
  const [captureStep, setCaptureStep] = useState(0);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [fingerNo, setFingerNo] = useState(1);
  const [pushing, setPushing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [bridgeReady, setBridgeReady] = useState<boolean | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [pushResults, setPushResults] = useState<{ deviceId: string; deviceName: string; pushed: boolean; error?: string }[] | null>(null);
  const [localPushAvailability, setLocalPushAvailability] = useState<"checking" | "available" | "unavailable">("checking");
  const [localPushAvailabilityError, setLocalPushAvailabilityError] = useState<string | null>(null);
  const [localPushCheckAttempt, setLocalPushCheckAttempt] = useState(0);

  const pushedCount = pushResults?.filter((result) => result.pushed).length ?? 0;
  const failedCount = pushResults?.filter((result) => !result.pushed).length ?? 0;
  const registrationComplete = pushedCount > 0;
  const bridgeUrl = import.meta.env.VITE_FINGERPRINT_BRIDGE_URL || "http://127.0.0.1:18082";

  const checkBridge = useCallback(async () => {
    setBridgeError(null);
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1800);
      const response = await fetch(`${bridgeUrl}/healthz`, { signal: controller.signal });
      window.clearTimeout(timeout);
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Scanner bridge is not ready");
      setBridgeReady(true);
    } catch (error) {
      setBridgeReady(false);
      setBridgeError(error instanceof Error ? error.message : "USB scanner bridge is unavailable");
    }
  }, [bridgeUrl]);

  useEffect(() => {
    void checkBridge();
  }, [checkBridge]);

  useEffect(() => {
    let cancelled = false;
    const checkLocalPushAvailability = async () => {
      setLocalPushAvailability("checking");
      setLocalPushAvailabilityError(null);

      try {
        const token = localStorage.getItem("deffizzy_token");
        const response = await fetch(localSyncUrl("/local-sync/devices"), {
          headers: localSyncAuthHeaders(token),
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({})) as {
          devices?: Array<{ ready?: boolean }>;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error || "Could not check the staff-PC sync service.");
        }
        if (!Array.isArray(data.devices) || !data.devices.some((device) => device.ready)) {
          throw new Error("No local Hikvision terminal is configured on this staff PC.");
        }

        if (!cancelled) setLocalPushAvailability("available");
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Could not check local sync availability.";
        setLocalPushAvailability("unavailable");
        setLocalPushAvailabilityError(
          message === "Failed to fetch"
            ? "Local fingerprint push is available only on the gym staff PC while its local sync service is running."
            : message,
        );
      }
    };

    void checkLocalPushAvailability();
    return () => {
      cancelled = true;
    };
  }, [localPushCheckAttempt]);

  const captureFingerprint = async () => {
    setCapturing(true);
    setTemplateB64(null);
    setCaptureQuality(null);
    setCaptureStep(0);
    setTemplateError(null);
    setPushResults(null);

    const samples: { templateBase64: string; quality: number }[] = [];

    try {
      for (let sample = 0; sample < REQUIRED_CAPTURES; sample++) {
        const currentCapture = sample + 1;
        setCaptureStep(currentCapture);
        // Give the member time to read the instruction and lift/reposition
        // before the SDK starts waiting for the next scan.
        await new Promise((resolve) => window.setTimeout(resolve, 700));

        const response = await fetch(`${bridgeUrl}/capture`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        const data = await response.json() as {
          ok?: boolean;
          templateBase64?: string;
          quality?: number;
          error?: string;
        };
        if (!response.ok || !data.ok || !data.templateBase64) {
          throw new Error(data.error || `Fingerprint capture ${currentCapture} failed`);
        }

        samples.push({
          templateBase64: data.templateBase64,
          quality: typeof data.quality === "number" ? data.quality : 0,
        });

        if (currentCapture < REQUIRED_CAPTURES) {
          await new Promise((resolve) => window.setTimeout(resolve, 700));
        }
      }

      const bestSample = samples.reduce((best, current) =>
        current.quality > best.quality ? current : best,
      );
      setTemplateB64(bestSample.templateBase64);
      setCaptureQuality(bestSample.quality);
      setBridgeReady(true);
    } catch (error) {
      if (error instanceof TypeError) setBridgeReady(false);
      setTemplateError(error instanceof Error ? error.message : "Fingerprint capture failed");
    } finally {
      setCapturing(false);
    }
  };

  const pushTemplate = async () => {
    if (!templateB64 || localPushAvailability !== "available") return;
    setPushing(true);
    setPushResults(null);
    setTemplateError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const response = await fetch(localSyncUrl(`/hik/members/${encodeURIComponent(member.id)}/fingerprint-to-devices`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...localSyncAuthHeaders(token),
        },
        body: JSON.stringify({
          templateBase64: templateB64,
          fingerNo,
          fingerType: "normalFP",
        }),
      });
      const res = await response.json().catch(() => ({})) as {
        results?: { deviceId: string; deviceName: string; pushed: boolean; error?: string }[];
        pushed?: number;
        total?: number;
        error?: string;
      };
      const results = res.results ?? [];
      setPushResults(results);
      if ((res.pushed ?? 0) > 0) onTriggered();

      if (!response.ok) {
        const deviceErrors = results
          .filter((result) => !result.pushed && result.error)
          .map((result) => `${result.deviceName}: ${result.error}`)
          .join("; ");
        if (results.length === 0) {
          setTemplateError(res.error || deviceErrors || `Fingerprint was not accepted by the device (${response.status})`);
        }
      }
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : "Could not enroll fingerprint on the devices");
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="space-y-4">
        <div className="space-y-3">
          <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
            <span className="text-primary font-bold">How it works: </span>
            Capture directly from the Hikvision USB reader. Place the same finger on the scanner three separate times when prompted. The best-quality scan is sent straight to the terminals and no file is created.
          </div>

          <div className="space-y-3">
            {capturing && (
              <div
                className="border border-primary/30 bg-primary/5 rounded-sm p-3 text-xs font-mono text-primary space-y-1"
                aria-live="polite"
              >
                <div className="font-bold">
                  Capture {captureStep} of {REQUIRED_CAPTURES}
                </div>
                <div className="text-muted-foreground">
                  {captureStep === 1
                    ? "Place the same finger flat on the scanner."
                    : "Lift your finger, then place the same finger again."}
                </div>
                <div className="text-muted-foreground/80">
                  Keep the finger still until the scanner finishes.
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <select
                value={fingerNo}
                onChange={(e) => setFingerNo(Number(e.target.value))}
                className="bg-background border border-border rounded-sm px-3 py-2 text-xs font-mono text-foreground focus:border-primary outline-none w-44"
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>Finger {i + 1}</option>
                ))}
              </select>
              <Button
                variant="outline"
                onClick={captureFingerprint}
                disabled={capturing || bridgeReady === false}
                className="flex-1 rounded-none font-mono text-xs"
              >
                {capturing ? (
                  <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Capture {captureStep} of {REQUIRED_CAPTURES}…</>
                ) : (
                  <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Capture Fingerprint</>
                )}
              </Button>
            </div>
            {bridgeReady === false && (
              <div className="border border-amber-400/30 bg-amber-400/5 rounded-sm p-3 text-xs font-mono text-amber-200 space-y-2">
                <div className="font-bold">USB scanner bridge is not ready</div>
                <div>{bridgeError || "Start the iSHIELD fingerprint bridge on this gym PC, then try again."}</div>
                <Button variant="outline" onClick={checkBridge} className="rounded-none font-mono text-[10px] h-7">
                  <RefreshCw className="h-3 w-3 mr-1.5" /> Check Scanner
                </Button>
              </div>
            )}
            {templateError && (
              <div className="border border-destructive/40 bg-destructive/10 rounded-sm p-3 flex items-start gap-2" role="alert">
                <XCircle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
                <div className="text-xs font-mono">
                  <div className="font-bold text-destructive">Registration could not be completed</div>
                  <div className="text-destructive/90 mt-0.5">{templateError}</div>
                </div>
              </div>
            )}
            {localPushAvailability === "checking" && (
              <div className="border border-border/50 bg-card/40 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-muted-foreground" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Checking local staff-PC sync…
              </div>
            )}
            {localPushAvailability === "available" && (
              <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 text-xs font-mono text-muted-foreground">
                Fingerprint push is ready and will use this staff PC’s configured local terminal. No cloud device push is used.
              </div>
            )}
            {localPushAvailability === "unavailable" && (
              <div className="border border-amber-400/30 bg-amber-400/5 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-amber-200" role="status">
                <WifiOff className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="flex-1">{localPushAvailabilityError || "Local fingerprint push is unavailable."}</span>
                <Button
                  variant="outline"
                  onClick={() => setLocalPushCheckAttempt((attempt) => attempt + 1)}
                  className="rounded-none font-mono text-[10px] h-7"
                >
                  <RefreshCw className="h-3 w-3 mr-1.5" /> Check again
                </Button>
              </div>
            )}

            {templateB64 && !registrationComplete && (
              <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 flex items-center gap-2">
                <Fingerprint className="h-4 w-4 text-primary flex-shrink-0" />
                <div className="flex-1 min-w-0 text-xs font-mono">
                  <div className="text-primary font-bold">Three scans captured — ready to register</div>
                  <div className="text-muted-foreground">
                    Best scan quality: {captureQuality ?? "—"} · Finger {fingerNo} · no file upload
                  </div>
                </div>
                <button onClick={() => setTemplateB64(null)} className="text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}

            {pushedCount > 0 && (
              <div
                className="border border-primary/40 bg-primary/10 rounded-sm p-3 flex items-center gap-2"
                data-testid="status-fingerprint-registered"
                role="status"
              >
                <CheckCircle className="h-5 w-5 text-primary flex-shrink-0" />
                <div className="text-xs font-mono">
                  <div className="text-primary font-bold">Fingerprint registration complete</div>
                  <div className="text-muted-foreground">
                    Registered on {pushedCount} {pushedCount === 1 ? "device" : "devices"}
                    {failedCount > 0 ? `; ${failedCount} ${failedCount === 1 ? "device needs attention" : "devices need attention"}.` : "."}
                  </div>
                </div>
              </div>
            )}

            {pushResults && (
              <div className="space-y-1.5">
                {pushResults.map((r) => (
                  <div key={r.deviceId} className={`flex items-center gap-2 p-2 rounded-sm border text-xs font-mono ${r.pushed ? "border-primary/20 bg-primary/5" : "border-destructive/20 bg-destructive/5"}`}>
                    {r.pushed ? <CheckCircle className="h-3.5 w-3.5 text-primary flex-shrink-0" /> : <XCircle className="h-3.5 w-3.5 text-destructive flex-shrink-0" />}
                    <span className="flex-1 truncate">{r.deviceName}</span>
                    {r.error && <span className="text-destructive text-[10px] truncate">{r.error}</span>}
                  </div>
                ))}
              </div>
            )}

            <Button
              onClick={pushTemplate}
              disabled={!templateB64 || pushing || capturing || localPushAvailability !== "available" || registrationComplete}
              className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
            >
              {pushing ? (
                <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Pushing Locally…</>
              ) : registrationComplete ? (
                <><CheckCircle className="h-3.5 w-3.5 mr-1.5" /> Fingerprint Registered</>
              ) : (
                <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Push Fingerprint Locally</>
              )}
            </Button>

            {registrationComplete && (
              <Button
                variant="outline"
                onClick={captureFingerprint}
                disabled={capturing || bridgeReady === false}
                className="w-full rounded-none font-mono text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Register Another Finger
              </Button>
            )}
          </div>
        </div>
    </div>
  );
}

/* ── Device status row ── */
function DeviceRow({ d }: { d: DeviceStatus }) {
  return (
    <div className="flex items-center gap-3 py-2 px-3 border border-border/50 rounded-sm bg-card/40">
      {d.online ? (
        <Wifi className="h-4 w-4 text-primary flex-shrink-0" />
      ) : (
        <WifiOff className="h-4 w-4 text-muted-foreground/40 flex-shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <div className="font-mono text-xs font-bold text-foreground truncate">{d.deviceName}</div>
        {d.error && <div className="text-[10px] font-mono text-destructive truncate">{d.error}</div>}
      </div>
      {d.online && (
        <div className="flex gap-2 items-center flex-shrink-0">
          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${d.hasCard ? "text-primary border-primary/30 bg-primary/5" : "text-muted-foreground/40 border-border"}`}>
            CARD
          </span>
          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${d.hasFace ? "text-secondary border-secondary/30 bg-secondary/5" : "text-muted-foreground/40 border-border"}`}>
            FACE
          </span>
          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${d.hasFingerprint ? "text-primary border-primary/30 bg-primary/5" : "text-muted-foreground/40 border-border"}`}>
            FP
          </span>
        </div>
      )}
      {!d.online && <span className="text-[10px] font-mono text-muted-foreground/40 flex-shrink-0">offline</span>}
    </div>
  );
}

/* ── Sync result row ── */
function SyncRow({ r }: { r: SyncResult }) {
  const ok = r.userPush && !r.error;
  return (
    <div className={`flex items-center gap-3 py-2 px-3 border rounded-sm ${ok ? "border-primary/20 bg-primary/5" : "border-destructive/20 bg-destructive/5"}`}>
      {ok ? <CheckCircle className="h-4 w-4 text-primary flex-shrink-0" /> : <XCircle className="h-4 w-4 text-destructive flex-shrink-0" />}
      <div className="flex-1 min-w-0">
        <div className="font-mono text-xs font-bold text-foreground">{r.deviceName}</div>
        {r.error && <div className="text-[10px] font-mono text-destructive truncate">{r.error}</div>}
      </div>
      <div className="flex gap-1.5 flex-shrink-0 text-[9px] font-mono">
        <span className={r.userPush ? "text-primary" : "text-muted-foreground/40"}>USER</span>
        {r.cardPush !== undefined && <span className={r.cardPush ? "text-primary" : "text-destructive"}>CARD</span>}
        {r.facePush !== undefined && <span className={r.facePush ? "text-secondary" : "text-destructive"}>FACE</span>}
      </div>
    </div>
  );
}

/* ── Main Dialog ── */
export default function CredentialEnrollmentDialog({
  member,
  open,
  onClose,
  fingerprintOnly = false,
  nonModal = false,
}: Props) {
  const [section, setSection] = useState<Section>(fingerprintOnly ? "fingerprint" : "rfid");
  const [cardNo, setCardNo] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [showWebcam, setShowWebcam] = useState(false);
  const [syncResults, setSyncResults] = useState<SyncResult[] | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [deviceStatuses, setDeviceStatuses] = useState<DeviceStatus[] | null>(null);
  const [deviceStatusError, setDeviceStatusError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanDetected, setScanDetected] = useState(false);
  const lastKeyTimeRef = useRef<number>(0);
  const rapidKeyCountRef = useRef<number>(0);

  const reset = () => {
    setSection(fingerprintOnly ? "fingerprint" : "rfid");
    setCardNo("");
    setPhotoDataUrl(null);
    setShowWebcam(false);
    setSyncResults(null);
    setSyncError(null);
    setDeviceStatuses(null);
    setDeviceStatusError(null);
  };

  const handleClose = () => { reset(); onClose(); };

  const loadStatus = useCallback(async () => {
    if (!member) return;
    setStatusLoading(true);
    setDeviceStatusError(null);
    try {
      const r = await apiGet(`/api/hik/members/${member.id}/sync-status`);
      setDeviceStatuses(r.statuses ?? []);
    } catch (error) {
      setDeviceStatuses(null);
      setDeviceStatusError(error instanceof Error ? error.message : "Could not check device status");
    } finally {
      setStatusLoading(false);
    }
  }, [member]);

  useEffect(() => {
    if (open && member) { loadStatus(); }
  }, [open, member, loadStatus]);

  const handlePhotoFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => setPhotoDataUrl(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  const [syncAllLoading, setSyncAllLoading] = useState(false);

  const handleSync = async () => {
    if (!member) return;
    setLoading(true);
    setSyncResults(null);
    setSyncError(null);
    try {
      const body: Record<string, unknown> = {};
      if (section === "rfid" && cardNo.trim()) body.cardNo = cardNo.trim();
      if (section === "face" && photoDataUrl) body.photoBase64 = photoDataUrl;
      const r = await apiPost(`/api/hik/members/${member.id}/sync-to-devices`, body);
      setSyncResults(r.results ?? []);
      if (r.success === false) setSyncError(r.error || "Sync failed — nothing was pushed to any device");
      await loadStatus();
    } catch (error) {
      setSyncResults([]);
      setSyncError(error instanceof Error ? error.message : "Network error — could not reach the server");
    } finally {
      setLoading(false);
    }
  };

  const handleSyncAll = async () => {
    if (!member) return;
    setSyncAllLoading(true);
    setSyncResults(null);
    setSyncError(null);
    try {
      // Empty body — server uses stored cardNo + stored face file from disk
      const r = await apiPost(`/api/hik/members/${member.id}/sync-to-devices`, {});
      setSyncResults(r.results ?? []);
      if (r.success === false) setSyncError(r.error || "Sync failed — nothing was pushed to any device");
      await loadStatus();
    } catch (error) {
      setSyncResults([]);
      setSyncError(error instanceof Error ? error.message : "Network error — could not reach the server");
    } finally {
      setSyncAllLoading(false);
    }
  };

  const canSync = section === "rfid" ? cardNo.trim().length > 0 : section === "face" ? !!photoDataUrl : false;
  const noDevices = deviceStatuses !== null && deviceStatuses.length === 0;

  if (!member) return null;

  return (
    <Dialog modal={!nonModal} open={open} onOpenChange={handleClose}>
      <DialogContent
        hideOverlay={nonModal}
        onFocusOutside={nonModal ? (event) => event.preventDefault() : undefined}
        onPointerDownOutside={nonModal ? (event) => event.preventDefault() : undefined}
        className="bg-card border border-primary/40 text-foreground max-w-xl max-h-[90vh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary flex items-center gap-2">
            <Key className="h-5 w-5" /> CREDENTIAL ENROLLMENT
          </DialogTitle>
        </DialogHeader>

        {/* Member header */}
        <div className="border border-border bg-background/40 rounded-sm p-3 flex items-center gap-3">
          <div className="w-10 h-10 rounded-sm bg-primary/10 border border-primary/30 flex items-center justify-center font-display font-bold text-primary text-sm flex-shrink-0">
            {member.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-foreground truncate">{member.name}</div>
            <div className="font-mono text-xs text-primary/70">{member.employeeNo}</div>
          </div>
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider border border-border px-2 py-1 rounded-sm">
            {member.credentialType || "qr"}
          </div>
        </div>

        {/* Credential type tabs */}
        {!fingerprintOnly && <div className="grid grid-cols-3 gap-2">
          {([
            { key: "rfid" as Section, label: "RFID Card", icon: CreditCard, sub: "Physical card swipe" },
            { key: "face" as Section, label: "Face ID", icon: Camera, sub: "Photo capture/upload" },
            { key: "fingerprint" as Section, label: "Fingerprint", icon: Fingerprint, sub: "USB scanner req." },
          ]).map(({ key, label, icon: Icon, sub }) => (
            <button key={key} onClick={() => { setSection(key); setSyncResults(null); }}
              className={`p-3 rounded-sm border text-center transition-all ${section === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
              <Icon className={`h-4 w-4 mx-auto mb-1.5 ${section === key ? "text-primary" : "text-muted-foreground/60"}`} />
              <div className="font-mono text-xs font-bold">{label}</div>
              <div className="text-[9px] font-mono text-muted-foreground/50 mt-0.5">{sub}</div>
            </button>
          ))}
        </div>}

        {/* ── RFID Section ── */}
        {section === "rfid" && (
          <div className="space-y-4">
            <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
              <span className="text-primary font-bold">How it works: </span>
              Enter the card number manually, or plug in a USB card reader — when you click in the field below and swipe the card, the reader types the number automatically.
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                <CreditCard className="h-3 w-3" /> Card Number *
              </label>
              <div className="relative">
                <Input
                  value={cardNo}
                  onChange={(e) => setCardNo(e.target.value)}
                  onKeyDown={(e) => {
                    const now = Date.now();
                    const gap = now - lastKeyTimeRef.current;
                    lastKeyTimeRef.current = now;
                    if (gap < 80) {
                      rapidKeyCountRef.current += 1;
                    } else {
                      rapidKeyCountRef.current = 0;
                    }
                    if (e.key === "Enter" && rapidKeyCountRef.current >= 3) {
                      e.preventDefault();
                      setScanDetected(true);
                      rapidKeyCountRef.current = 0;
                      setTimeout(() => setScanDetected(false), 2000);
                    }
                  }}
                  placeholder="e.g. 0123456789 (swipe card here)"
                  className={`bg-background font-mono text-sm focus-visible:border-primary transition-all duration-300 ${scanDetected ? "border-primary shadow-[0_0_8px_hsl(var(--primary)/0.5)]" : "border-border"}`}
                  autoFocus
                />
                {scanDetected && (
                  <div className="absolute inset-0 flex items-center justify-end pr-3 pointer-events-none">
                    <span className="flex items-center gap-1 text-[10px] font-mono text-primary animate-pulse">
                      <CheckCircle className="h-3 w-3" /> Card Scanned
                    </span>
                  </div>
                )}
              </div>
              <p className="text-[10px] font-mono text-muted-foreground/60">
                USB card readers emulate keyboard input — focus this field and swipe. Card number auto-detects on scan.
              </p>
            </div>
          </div>
        )}

        {/* ── Face ID Section ── */}
        {section === "face" && (
          <div className="space-y-4">
            <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
              <span className="text-primary font-bold">How it works: </span>
              Capture a photo using your webcam or upload one. The photo is sent directly to Hikvision face recognition terminals via API — no need to visit the device.
            </div>

            {showWebcam ? (
              <WebcamCapture
                onCapture={(d) => { setPhotoDataUrl(d); setShowWebcam(false); }}
                onCancel={() => setShowWebcam(false)}
              />
            ) : photoDataUrl ? (
              <div className="space-y-3">
                <div className="relative">
                  <img src={photoDataUrl} alt="Captured" className="w-full max-h-48 object-cover rounded-sm border border-primary/20" />
                  <button
                    onClick={() => setPhotoDataUrl(null)}
                    className="absolute top-2 right-2 w-6 h-6 rounded-full bg-card border border-border flex items-center justify-center hover:border-destructive hover:text-destructive text-muted-foreground transition-all"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div className="absolute bottom-2 left-2 text-[10px] font-mono bg-black/60 text-white px-2 py-1 rounded">
                    Photo ready — click Push to Devices below
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setShowWebcam(true)} className="flex-1 rounded-none font-mono text-xs">
                    <Camera className="h-3.5 w-3.5 mr-1.5" /> Retake
                  </Button>
                  <Button variant="outline" onClick={() => fileRef.current?.click()} className="flex-1 rounded-none font-mono text-xs">
                    <Upload className="h-3.5 w-3.5 mr-1.5" /> Replace File
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button onClick={() => setShowWebcam(true)} className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
                  <Camera className="h-3.5 w-3.5 mr-1.5" /> Open Webcam
                </Button>
                <Button variant="outline" onClick={() => fileRef.current?.click()} className="flex-1 rounded-none font-mono text-xs">
                  <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload Photo
                </Button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => { if (e.target.files?.[0]) handlePhotoFile(e.target.files[0]); }}
            />
          </div>
        )}

        {/* ── Fingerprint Section ── */}
        {section === "fingerprint" && (
          <FingerprintSection
            member={member}
            onTriggered={loadStatus}
          />
        )}

        {/* ── Sync results ── */}
        {syncResults && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <Zap className="h-3.5 w-3.5 text-primary" /> Sync Results
            </div>
            {syncError && (
              <div className="flex items-start gap-2 border border-destructive/40 bg-destructive/10 rounded-sm p-2.5">
                <XCircle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
                <p className="text-xs font-mono text-destructive">{syncError}</p>
              </div>
            )}
            {syncResults.length === 0 ? (
              <p className="text-xs font-mono text-muted-foreground text-center py-2">No devices configured in the system.</p>
            ) : (
              syncResults.map((r) => <SyncRow key={r.deviceId} r={r} />)
            )}
          </div>
        )}

        {/* ── Device status panel ── */}
        {!fingerprintOnly && <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Device Sync Status
            </div>
            <button onClick={loadStatus} disabled={statusLoading} className="text-[10px] font-mono text-muted-foreground hover:text-primary flex items-center gap-1 disabled:opacity-40 transition-colors">
              <RefreshCw className={`h-3 w-3 ${statusLoading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
          {statusLoading ? (
            <div className="flex items-center gap-2 py-3 text-xs font-mono text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking devices…
            </div>
          ) : deviceStatusError ? (
            <p className="text-xs font-mono text-destructive py-2" role="alert">
              Could not check device status: {deviceStatusError}
            </p>
          ) : noDevices ? (
            <p className="text-xs font-mono text-muted-foreground py-2 flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              No Hikvision devices configured. Add devices in the Access Control tab first.
            </p>
          ) : (
            <div className="space-y-1.5">
              {(deviceStatuses ?? []).map((d) => <DeviceRow key={d.deviceId} d={d} />)}
            </div>
          )}
        </div>}

        {/* ── Action footer ── */}
        <div className="space-y-2 border-t border-border pt-4">
          {!fingerprintOnly && (
            <Button
              variant="outline"
              onClick={handleSyncAll}
              disabled={syncAllLoading || noDevices}
              className="w-full rounded-none font-mono text-xs border-primary/30 text-primary hover:bg-primary/5 disabled:opacity-40"
            >
              {syncAllLoading ? (
                <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Syncing All Stored…</>
              ) : (
                <><ShieldCheck className="h-3.5 w-3.5 mr-1.5" /> Sync All Stored Credentials to Devices</>
              )}
            </Button>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleClose} className="flex-1 rounded-none font-mono text-xs">
              Close
            </Button>
            {section !== "fingerprint" && (
              <Button
                onClick={handleSync}
                disabled={!canSync || loading || noDevices}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
              >
                {loading ? (
                  <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Syncing…</>
                ) : (
                  <><Zap className="h-3.5 w-3.5 mr-1.5" /> Push to Devices</>
                )}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
