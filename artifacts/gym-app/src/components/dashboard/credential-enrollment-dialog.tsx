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
}

type Section = "rfid" | "face" | "fingerprint";

async function apiPost(url: string, body: unknown) {
  const token = localStorage.getItem("ishield_token");
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return r.json();
}

async function apiGet(url: string) {
  const token = localStorage.getItem("ishield_token");
  const r = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return r.json();
}

/* ── Fingerprint section ── */
function FingerprintSection({
  member, deviceStatuses, onTriggered,
}: { member: Member; deviceStatuses: DeviceStatus[]; onTriggered: () => void }) {
  const [fpMode, setFpMode] = useState<"template" | "webhid" | "terminal">("template");
  const [templateB64, setTemplateB64] = useState<string | null>(null);
  const [fingerNo, setFingerNo] = useState(1);
  const [pushing, setPushing] = useState(false);
  const [pushResults, setPushResults] = useState<{ deviceId: string; deviceName: string; pushed: boolean; error?: string }[] | null>(null);
  const [triggering, setTriggering] = useState<string | null>(null);
  const [triggerResult, setTriggerResult] = useState<Record<string, { ok: boolean; message: string }>>({});
  const fpFileRef = useRef<HTMLInputElement>(null);
  // WebHID state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [hidDevice, setHidDevice] = useState<any>(null);
  const [hidCapturing, setHidCapturing] = useState(false);
  const [hidPackets, setHidPackets] = useState<number[]>([]);
  const [hidCaptured, setHidCaptured] = useState(false);
  const hidTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onlineDevices = deviceStatuses.filter((d) => d.online);

  const loadTemplate = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const ab = e.target?.result as ArrayBuffer;
      const b64 = btoa(Array.from(new Uint8Array(ab)).map((b) => String.fromCharCode(b)).join(""));
      setTemplateB64(b64);
    };
    reader.readAsArrayBuffer(file);
  };

  const pushTemplate = async () => {
    if (!templateB64) return;
    setPushing(true);
    setPushResults(null);
    try {
      const res = await apiPost(`/api/hik/members/${member.id}/fingerprint-to-devices`, {
        templateBase64: templateB64,
        fingerNo,
        fingerType: "normalFP",
      });
      setPushResults(res.results ?? []);
      if (res.pushed > 0) onTriggered();
    } catch {
      setPushResults([]);
    } finally {
      setPushing(false);
    }
  };

  const triggerCapture = async (deviceId: string) => {
    setTriggering(deviceId);
    try {
      const res = await apiPost(`/api/hik/devices/${deviceId}/fingerprints/capture`, {
        employeeNo: member.employeeNo,
        fingerNo: 0,
      });
      setTriggerResult((prev) => ({
        ...prev,
        [deviceId]: { ok: !!res.triggered, message: res.message || (res.error ?? "Unknown response") },
      }));
      if (res.triggered) onTriggered();
    } catch (err) {
      setTriggerResult((prev) => ({
        ...prev,
        [deviceId]: { ok: false, message: String(err) },
      }));
    } finally {
      setTriggering(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mode selector */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { key: "template" as const, label: "Upload Template", sub: "USB reader + iVMS" },
          { key: "webhid" as const, label: "WebHID Scanner", sub: "Direct USB capture" },
          { key: "terminal" as const, label: "Terminal Trigger", sub: "At-sensor enrollment" },
        ].map(({ key, label, sub }) => (
          <button key={key} onClick={() => setFpMode(key)}
            className={`p-3 rounded-sm border text-left transition-all ${fpMode === key ? "bg-primary/10 border-primary/50 text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
            <div className="font-mono text-xs font-bold">{label}</div>
            <div className="text-[9px] font-mono text-muted-foreground/60 mt-0.5">{sub}</div>
          </button>
        ))}
      </div>

      {/* ── Template Upload Mode ── */}
      {fpMode === "template" && (
        <div className="space-y-3">
          <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
            <span className="text-primary font-bold">How it works: </span>
            Capture the fingerprint template using a Hikvision USB reader (DS-K1F820F) via iVMS-4200 or the biometric SDK on this desk PC, export the template file (.bin / .dat), then upload it here to push directly to all Hikvision access terminals via API.
          </div>

          <div className="space-y-3">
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
              <Button variant="outline" onClick={() => fpFileRef.current?.click()} className="flex-1 rounded-none font-mono text-xs">
                <Upload className="h-3.5 w-3.5 mr-1.5" /> {templateB64 ? "Replace Template" : "Load Template File"}
              </Button>
            </div>
            <input ref={fpFileRef} type="file" accept=".bin,.dat,.fp,.raw" className="hidden"
              onChange={(e) => { if (e.target.files?.[0]) loadTemplate(e.target.files[0]); }} />

            {templateB64 && (
              <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-primary flex-shrink-0" />
                <div className="flex-1 min-w-0 text-xs font-mono">
                  <div className="text-primary font-bold">Template loaded</div>
                  <div className="text-muted-foreground">{Math.round((templateB64.length * 3) / 4)} bytes · Finger {fingerNo}</div>
                </div>
                <button onClick={() => setTemplateB64(null)} className="text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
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
              disabled={!templateB64 || pushing || onlineDevices.length === 0}
              className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
            >
              {pushing ? (
                <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Pushing to Devices…</>
              ) : (
                <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Push Fingerprint to All Devices</>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* ── WebHID Scanner Mode ── */}
      {fpMode === "webhid" && (
        <div className="space-y-3">
          {"hid" in navigator ? (
            <>
              <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
                <span className="text-primary font-bold">How it works: </span>
                Connect a Hikvision USB fingerprint reader (e.g. DS-K1F820F) to this computer. Click "Connect Scanner", select the device in the browser prompt, then "Capture" to read the fingerprint template directly. The template is pushed to all Hikvision access terminals via API.
              </div>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      const devices = await (navigator as any).hid.requestDevice({ filters: [] });
                      if (devices[0]) {
                        await devices[0].open();
                        setHidDevice(devices[0]);
                        setHidPackets([]);
                        setHidCaptured(false);
                        devices[0].addEventListener("inputreport", (e: Event) => {
                          const evt = e as unknown as { data: DataView };
                          const bytes = Array.from(new Uint8Array(evt.data.buffer));
                          setHidPackets((prev) => [...prev, ...bytes]);
                        });
                      }
                    } catch { /* user cancelled */ }
                  }}
                  className="flex-1 rounded-none font-mono text-xs"
                  disabled={!!hidDevice}
                >
                  {hidDevice ? (
                    <><CheckCircle className="h-3.5 w-3.5 mr-1.5 text-primary" /> {hidDevice.productName || "Scanner Connected"}</>
                  ) : (
                    <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Connect Scanner</>
                  )}
                </Button>
                {hidDevice && (
                  <Button
                    variant="outline"
                    onClick={async () => {
                      try { await hidDevice.close(); } catch { /* ignore */ }
                      setHidDevice(null);
                      setHidPackets([]);
                      setHidCaptured(false);
                    }}
                    className="rounded-none font-mono text-xs px-3"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>

              {hidDevice && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <select
                      value={fingerNo}
                      onChange={(e) => setFingerNo(Number(e.target.value))}
                      className="bg-background border border-border rounded-sm px-3 py-2 text-xs font-mono text-foreground focus:border-primary outline-none w-36"
                    >
                      {Array.from({ length: 10 }, (_, i) => (
                        <option key={i + 1} value={i + 1}>Finger {i + 1}</option>
                      ))}
                    </select>
                    <Button
                      onClick={() => {
                        setHidPackets([]);
                        setHidCaptured(false);
                        setHidCapturing(true);
                        if (hidTimerRef.current) clearTimeout(hidTimerRef.current);
                        hidTimerRef.current = setTimeout(() => {
                          setHidCapturing(false);
                          setHidCaptured(true);
                          const b64 = btoa(String.fromCharCode(...hidPackets));
                          setTemplateB64(b64);
                        }, 6000);
                      }}
                      disabled={hidCapturing}
                      className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs"
                    >
                      {hidCapturing ? (
                        <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Place finger on scanner…</>
                      ) : hidCaptured ? (
                        <><CheckCircle className="h-3.5 w-3.5 mr-1.5" /> Captured — Re-Capture</>
                      ) : (
                        <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Capture Fingerprint</>
                      )}
                    </Button>
                  </div>

                  {hidPackets.length > 0 && (
                    <div className="border border-primary/20 bg-primary/5 rounded-sm p-2 text-[10px] font-mono text-primary">
                      {hidPackets.length} bytes received · {hidCaptured ? "Template ready" : "Scanning…"}
                    </div>
                  )}

                  {hidCaptured && templateB64 && (
                    <Button
                      onClick={pushTemplate}
                      disabled={pushing || onlineDevices.length === 0}
                      className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40"
                    >
                      {pushing ? (
                        <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Pushing to Devices…</>
                      ) : (
                        <><Fingerprint className="h-3.5 w-3.5 mr-1.5" /> Push Captured Template to All Devices</>
                      )}
                    </Button>
                  )}
                </div>
              )}

              <p className="text-[10px] font-mono text-muted-foreground/50">
                WebHID is supported in Chrome/Edge. The template packet format is device-specific; ensure the Hikvision reader firmware version matches your access control terminals.
              </p>
            </>
          ) : (
            <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-4 flex items-start gap-3">
              <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="text-xs font-mono text-muted-foreground space-y-1">
                <div className="font-bold text-foreground">WebHID not available</div>
                <p>WebHID requires Chrome or Edge on desktop. Use "Upload Template" instead — capture the template with iVMS-4200 and upload the file here.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Terminal Trigger Mode ── */}
      {fpMode === "terminal" && (
        <div className="space-y-3">
          <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
            <span className="text-primary font-bold">How it works: </span>
            Click "Trigger" on a terminal below. The device enters fingerprint capture mode — the member walks to that terminal and places their finger on the sensor to complete enrollment. No template file or USB scanner needed.
          </div>

          {onlineDevices.length === 0 ? (
            <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="text-xs font-mono text-muted-foreground">No terminals online. Push the member's user record to a device first (RFID tab), then trigger enrollment here.</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {onlineDevices.map((d) => {
                const result = triggerResult[d.deviceId];
                return (
                  <div key={d.deviceId} className={`border rounded-sm p-3 flex items-center gap-3 ${result?.ok ? "border-primary/20 bg-primary/5" : result?.ok === false ? "border-destructive/20 bg-destructive/5" : "border-border bg-card/40"}`}>
                    <Fingerprint className="h-4 w-4 text-primary flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-xs font-bold text-foreground">{d.deviceName}</div>
                      {result ? (
                        <div className={`text-[10px] font-mono mt-0.5 ${result.ok ? "text-primary" : "text-destructive"}`}>{result.message}</div>
                      ) : (
                        <div className="text-[10px] font-mono text-muted-foreground/50">Member must be provisioned on this device first</div>
                      )}
                    </div>
                    <Button size="sm" onClick={() => triggerCapture(d.deviceId)} disabled={triggering === d.deviceId}
                      className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-[10px] flex-shrink-0">
                      {triggering === d.deviceId ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Triggering…</> :
                       result?.ok ? <><CheckCircle className="h-3 w-3 mr-1" /> Triggered</> :
                       <><Fingerprint className="h-3 w-3 mr-1" /> Trigger</>}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[10px] font-mono text-muted-foreground/50">Each finger must be scanned twice for template verification. Terminal will beep on completion.</p>
        </div>
      )}
    </div>
  );
}

/* ── Webcam capture ── */
function WebcamCapture({
  onCapture, onCancel,
}: { onCapture: (dataUrl: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: 640, height: 480 } })
      .then((s) => {
        setStream(s);
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.onloadedmetadata = () => setReady(true);
        }
      })
      .catch(() => setError("Camera access denied. Allow camera permissions and try again."));
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const capture = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    const dataUrl = c.toDataURL("image/jpeg", 0.92);
    stream?.getTracks().forEach((t) => t.stop());
    onCapture(dataUrl);
  }, [stream, onCapture]);

  return (
    <div className="space-y-3">
      {error ? (
        <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-4 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
          <p className="text-xs font-mono text-destructive">{error}</p>
        </div>
      ) : (
        <div className="relative bg-black rounded-sm overflow-hidden aspect-video">
          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="h-8 w-8 text-primary animate-spin" />
            </div>
          )}
          {ready && (
            <div className="absolute inset-0 flex items-end justify-center pb-3">
              <div className="text-[10px] font-mono text-white/60 bg-black/50 px-2 py-1 rounded">
                Position face in frame · good lighting required
              </div>
            </div>
          )}
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />
      <div className="flex gap-2">
        <Button variant="outline" onClick={onCancel} className="flex-1 rounded-none font-mono text-xs">
          <X className="h-3.5 w-3.5 mr-1.5" /> Cancel
        </Button>
        <Button onClick={capture} disabled={!ready || !!error} className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
          <Camera className="h-3.5 w-3.5 mr-1.5" /> Capture
        </Button>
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
export default function CredentialEnrollmentDialog({ member, open, onClose }: Props) {
  const [section, setSection] = useState<Section>("rfid");
  const [cardNo, setCardNo] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [showWebcam, setShowWebcam] = useState(false);
  const [syncResults, setSyncResults] = useState<SyncResult[] | null>(null);
  const [deviceStatuses, setDeviceStatuses] = useState<DeviceStatus[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanDetected, setScanDetected] = useState(false);
  const lastKeyTimeRef = useRef<number>(0);
  const rapidKeyCountRef = useRef<number>(0);

  const reset = () => {
    setSection("rfid");
    setCardNo("");
    setPhotoDataUrl(null);
    setShowWebcam(false);
    setSyncResults(null);
    setDeviceStatuses(null);
  };

  const handleClose = () => { reset(); onClose(); };

  const loadStatus = useCallback(async () => {
    if (!member) return;
    setStatusLoading(true);
    try {
      const r = await apiGet(`/api/hik/members/${member.id}/sync-status`);
      setDeviceStatuses(r.statuses ?? []);
    } catch {
      setDeviceStatuses([]);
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
    try {
      const body: Record<string, unknown> = {};
      if (section === "rfid" && cardNo.trim()) body.cardNo = cardNo.trim();
      if (section === "face" && photoDataUrl) body.photoBase64 = photoDataUrl;
      const r = await apiPost(`/api/hik/members/${member.id}/sync-to-devices`, body);
      setSyncResults(r.results ?? []);
      await loadStatus();
    } catch {
      setSyncResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSyncAll = async () => {
    if (!member) return;
    setSyncAllLoading(true);
    setSyncResults(null);
    try {
      // Empty body — server uses stored cardNo + stored face file from disk
      const r = await apiPost(`/api/hik/members/${member.id}/sync-to-devices`, {});
      setSyncResults(r.results ?? []);
      await loadStatus();
    } catch {
      setSyncResults([]);
    } finally {
      setSyncAllLoading(false);
    }
  };

  const canSync = section === "rfid" ? cardNo.trim().length > 0 : section === "face" ? !!photoDataUrl : false;
  const noDevices = deviceStatuses !== null && deviceStatuses.length === 0;

  if (!member) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-card border border-primary/40 text-foreground max-w-xl max-h-[90vh] overflow-y-auto">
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
        <div className="grid grid-cols-3 gap-2">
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
        </div>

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
          <FingerprintSection member={member} deviceStatuses={deviceStatuses ?? []} onTriggered={loadStatus} />
        )}

        {/* ── Sync results ── */}
        {syncResults && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <Zap className="h-3.5 w-3.5 text-primary" /> Sync Results
            </div>
            {syncResults.length === 0 ? (
              <p className="text-xs font-mono text-muted-foreground text-center py-2">No devices configured in the system.</p>
            ) : (
              syncResults.map((r) => <SyncRow key={r.deviceId} r={r} />)
            )}
          </div>
        )}

        {/* ── Device status panel ── */}
        <div className="space-y-2 border-t border-border pt-4">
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
        </div>

        {/* ── Action footer ── */}
        <div className="space-y-2 border-t border-border pt-4">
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
