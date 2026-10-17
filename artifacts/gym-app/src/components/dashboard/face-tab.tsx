import { useEffect, useState, useRef } from "react";
import { useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Camera, Search, Upload, Trash2, CheckCircle2, XCircle,
  RefreshCw, Users, Scan, AlertTriangle, Eye, Send,
} from "lucide-react";
import { toast } from "sonner";
import WebcamCapture from "./webcam-capture";
import { localSyncAuthHeaders, localSyncUrl } from "@/lib/local-sync-client";

const JOHN_FACE_READBACK_EMPLOYEE_NO = "MBR15769";

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  endDate?: string;
  computedStatus?: string;
  hasFaceEnrolled?: boolean;
  lastSyncedAt?: string;
  photoUrl?: string | null;
  facePhotoUrl?: string | null;
}

interface LocalSyncDevice {
  id: string;
  name: string;
  ready: boolean;
}

interface TerminalFacePreview {
  deviceId: string;
  deviceName: string;
  url: string;
}

async function uploadFaceBase64(memberId: string, base64: string): Promise<void> {
  const token = localStorage.getItem("deffizzy_token");
  const res = await fetch(`/api/hik/members/${encodeURIComponent(memberId)}/sync-to-devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ photoBase64: base64 }),
  });
  const d = await res.json() as { error?: string; success?: boolean };
  if (!res.ok || d.success === false) {
    throw new Error(d.error || "Face was not accepted by any device — check device connection");
  }
}

async function uploadFace(memberId: string, file: File): Promise<void> {
  const reader = new FileReader();
  const base64: string = await new Promise((resolve, reject) => {
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  await uploadFaceBase64(memberId, base64);
}

async function removeFaceFromDevices(employeeNo: string): Promise<void> {
  const token = localStorage.getItem("deffizzy_token");

  // Fetch all devices first
  const devRes = await fetch("/api/hik/devices", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const devData = await devRes.json() as { devices?: { id: string }[] };
  const devices = devData.devices ?? [];

  // Delete face from each device (best effort)
  await Promise.allSettled(
    devices.map((d) =>
      fetch(`/api/hik/devices/${d.id}/faces/${encodeURIComponent(employeeNo)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
    ),
  );
}

export default function FaceTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListMembers({ query: { queryKey: getListMembersQueryKey(), staleTime: 5 * 60_000 } });
  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "enrolled" | "missing">("all");
  const [uploading, setUploading] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [webcamMember, setWebcamMember] = useState<Member | null>(null);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [terminalFaceMember, setTerminalFaceMember] = useState<Member | null>(null);
  const [terminalFaceDevices, setTerminalFaceDevices] = useState<LocalSyncDevice[]>([]);
  const [terminalFaceDevicesLoading, setTerminalFaceDevicesLoading] = useState(false);
  const [terminalFaceError, setTerminalFaceError] = useState<string | null>(null);
  const [readingTerminalDeviceId, setReadingTerminalDeviceId] = useState<string | null>(null);
  const [terminalFacePreview, setTerminalFacePreview] = useState<TerminalFacePreview | null>(null);
  const [johnLocalFaceMember, setJohnLocalFaceMember] = useState<Member | null>(null);
  const [johnLocalFacePushing, setJohnLocalFacePushing] = useState(false);
  const [johnLocalFacePreviewLoaded, setJohnLocalFacePreviewLoaded] = useState(false);
  const [johnLocalFacePreviewError, setJohnLocalFacePreviewError] = useState<string | null>(null);
  const [johnLocalFacePushError, setJohnLocalFacePushError] = useState<string | null>(null);

  useEffect(() => {
    const url = terminalFacePreview?.url;
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [terminalFacePreview?.url]);

  const filtered = members.filter((m) => {
    const q = search.toLowerCase();
    const matchSearch =
      m.name.toLowerCase().includes(q) || m.employeeNo.toLowerCase().includes(q);
    const matchFilter =
      filter === "all" ||
      (filter === "enrolled" && m.hasFaceEnrolled) ||
      (filter === "missing" && !m.hasFaceEnrolled);
    return matchSearch && matchFilter;
  });

  const enrolledCount = members.filter((m) => m.hasFaceEnrolled).length;
  const missingCount = members.length - enrolledCount;
  const coverage = members.length > 0 ? Math.round((enrolledCount / members.length) * 100) : 0;

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });

  const handleOpenTerminalFace = async (member: Member) => {
    if (member.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO) return;
    setTerminalFaceMember(member);
    setTerminalFaceDevices([]);
    setTerminalFacePreview(null);
    setTerminalFaceError(null);
    setTerminalFaceDevicesLoading(true);

    try {
      const token = localStorage.getItem("deffizzy_token");
      const response = await fetch(localSyncUrl("/local-sync/devices"), {
        headers: localSyncAuthHeaders(token),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        devices?: LocalSyncDevice[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "The gym staff PC local-sync service is unavailable.");
      }
      const devices = Array.isArray(data.devices) ? data.devices : [];
      setTerminalFaceDevices(devices);
      if (!devices.some((device) => device.ready)) {
        setTerminalFaceError("No ready local terminal is configured on this staff PC.");
      }
    } catch (error) {
      setTerminalFaceError((error as Error).message);
    } finally {
      setTerminalFaceDevicesLoading(false);
    }
  };

  const handleReadTerminalFace = async (device: LocalSyncDevice) => {
    if (
      !terminalFaceMember ||
      terminalFaceMember.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO ||
      !device.ready
    ) {
      return;
    }

    setReadingTerminalDeviceId(device.id);
    setTerminalFaceError(null);
    setTerminalFacePreview(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const response = await fetch(
        localSyncUrl(
          `/hik/members/${encodeURIComponent(terminalFaceMember.id)}/devices/${encodeURIComponent(device.id)}/face-photo`,
        ),
        {
          headers: localSyncAuthHeaders(token),
          cache: "no-store",
        },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Terminal photo readback failed (${response.status}).`);
      }
      if (!(response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) {
        throw new Error("The terminal returned an unexpected response instead of a face image.");
      }

      const url = URL.createObjectURL(await response.blob());
      const deviceLabel = terminalFaceDevices.length > 1
        ? `${device.name} · ${device.id.slice(-6)}`
        : device.name;
      setTerminalFacePreview({ deviceId: device.id, deviceName: deviceLabel, url });
    } catch (error) {
      setTerminalFaceError((error as Error).message);
    } finally {
      setReadingTerminalDeviceId(null);
    }
  };

  const handleOpenJohnLocalFacePush = (member: Member) => {
    if (member.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO) return;
    setJohnLocalFaceMember(member);
    setJohnLocalFacePreviewLoaded(false);
    setJohnLocalFacePreviewError(null);
    setJohnLocalFacePushError(null);
  };

  const handlePushJohnLocalFace = async () => {
    const member = johnLocalFaceMember;
    if (
      !member ||
      member.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO ||
      !member.photoUrl?.trim() ||
      !johnLocalFacePreviewLoaded ||
      johnLocalFacePushing
    ) {
      return;
    }

    setJohnLocalFacePushing(true);
    setJohnLocalFacePushError(null);
    try {
      const token = localStorage.getItem("deffizzy_token");
      const response = await fetch(localSyncUrl("/local-sync/john-face/push"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...localSyncAuthHeaders(token),
        },
        body: JSON.stringify({ expectedProfilePhotoUrl: member.photoUrl }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        terminalHost?: string;
      };
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `Local face push failed (${response.status}).`);
      }

      toast.success(`John’s profile face was pushed to ${data.terminalHost || "the local terminal"}.`);
      setJohnLocalFaceMember(null);
    } catch (error) {
      const message = (error as Error).message;
      setJohnLocalFacePushError(message);
      toast.error(message, { duration: 5000 });
    } finally {
      setJohnLocalFacePushing(false);
    }
  };

  const handleUpload = async (member: Member, file: File) => {
    setUploading(member.id);
    try {
      await uploadFace(member.id, file);
      toast.success(`Face enrolled for ${member.name}`, { duration: 3000 });
      refresh();
    } catch (e) {
      toast.error((e as Error).message, { duration: 4000 });
    } finally {
      setUploading(null);
      if (fileRefs.current[member.id]) fileRefs.current[member.id]!.value = "";
    }
  };

  const handleWebcamCapture = async (member: Member, dataUrl: string) => {
    setWebcamMember(null);
    setUploading(member.id);
    try {
      const base64 = dataUrl.split(",")[1];
      await uploadFaceBase64(member.id, base64);
      toast.success(`Face enrolled for ${member.name}`, { duration: 3000 });
      refresh();
    } catch (e) {
      toast.error((e as Error).message, { duration: 4000 });
    } finally {
      setUploading(null);
    }
  };

  const handleRemove = async (member: Member) => {
    if (!confirm(`Remove face data for ${member.name} from all devices?`)) return;
    setRemoving(member.id);
    try {
      await removeFaceFromDevices(member.employeeNo);
      toast.success(`Face removed for ${member.name}`, { duration: 3000 });
      refresh();
    } catch (e) {
      toast.error((e as Error).message, { duration: 4000 });
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white flex items-center gap-2">
            <Scan className="h-6 w-6 text-primary" /> FACE ID MANAGEMENT
          </h2>
          <p className="text-muted-foreground font-mono text-sm mt-0.5">
            Enrol and manage biometric face credentials across all devices
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          className="font-mono text-xs border-border hover:border-primary/50 gap-1.5"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {/* Coverage stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total Members", value: members.length, Icon: Users, accent: "text-foreground" },
          { label: "Face Enrolled", value: enrolledCount, Icon: CheckCircle2, accent: "text-primary" },
          { label: "Not Enrolled", value: missingCount, Icon: XCircle, accent: "text-destructive" },
        ].map(({ label, value, Icon, accent }) => (
          <div key={label} className="border border-border bg-card rounded-sm p-4 space-y-1">
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Icon className={`h-3.5 w-3.5 ${accent}`} />
              <span className="font-mono text-[10px] uppercase tracking-wider">{label}</span>
            </div>
            <div className={`text-2xl font-display font-bold ${accent}`}>{value}</div>
          </div>
        ))}
      </div>

      {/* Coverage bar */}
      {members.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            <span>Face Coverage</span>
            <span className={coverage >= 80 ? "text-primary" : coverage >= 50 ? "text-amber-400" : "text-destructive"}>
              {coverage}%
            </span>
          </div>
          <div className="h-1.5 bg-border rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${coverage >= 80 ? "bg-primary" : coverage >= 50 ? "bg-amber-400" : "bg-destructive"}`}
              style={{ width: `${coverage}%` }}
            />
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search by name or ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background border-border font-mono text-sm"
          />
        </div>
        <div className="flex gap-1 border border-border rounded-sm p-0.5 bg-background">
          {(["all", "enrolled", "missing"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-sm font-mono text-[10px] uppercase tracking-wider transition-all ${filter === f ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"}`}
            >
              {f === "all" ? `All (${members.length})` : f === "enrolled" ? `Enrolled (${enrolledCount})` : `Missing (${missingCount})`}
            </button>
          ))}
        </div>
      </div>

      {/* Member face grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-sm" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-dashed border-border rounded-sm p-12 flex flex-col items-center gap-3 text-center">
          <Camera className="h-10 w-10 text-muted-foreground/20" />
          <div className="font-mono text-sm text-muted-foreground">No members match this filter</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => {
            const enrolled = m.hasFaceEnrolled;
            const isUploading = uploading === m.id;
            const isRemoving = removing === m.id;
            const isBusy = isUploading || isRemoving;

            return (
              <div
                key={m.id}
                className={`border rounded-sm p-4 space-y-3 transition-all ${enrolled ? "border-border bg-card" : "border-border/50 bg-card/60"}`}
              >
                {/* Member info */}
                <div className="flex items-start gap-3">
                  <div
                    className={`w-12 h-12 rounded-sm flex items-center justify-center flex-shrink-0 font-display font-bold text-sm relative ${enrolled ? "bg-primary/10 border border-primary/30" : "bg-muted/30 border border-border"}`}
                  >
                    <span className={enrolled ? "text-primary" : "text-muted-foreground"}>
                      {(m.name || "?").slice(0, 2).toUpperCase()}
                    </span>
                    {enrolled && (
                      <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-primary rounded-full border-2 border-card flex items-center justify-center">
                        <Camera className="h-2 w-2 text-black" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-foreground text-sm truncate">{m.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{m.employeeNo}</div>
                    {m.packageName && (
                      <div className="font-mono text-[10px] text-muted-foreground/60 truncate mt-0.5">{m.packageName}</div>
                    )}
                  </div>
                  <Badge
                    className={`flex-shrink-0 text-[9px] font-mono tracking-wider rounded-sm border px-1.5 ${m.computedStatus === "active" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}
                  >
                    {(m.computedStatus ?? "").toUpperCase()}
                  </Badge>
                </div>

                {/* Face status */}
                <div className={`flex items-center gap-2 rounded-sm p-2.5 border ${enrolled ? "bg-primary/5 border-primary/20" : "bg-muted/20 border-border"}`}>
                  {enrolled ? (
                    <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  )}
                  <span className={`font-mono text-xs font-bold ${enrolled ? "text-primary" : "text-muted-foreground"}`}>
                    {enrolled ? "Face Enrolled" : "No Face Data"}
                  </span>
                  {m.lastSyncedAt && (
                    <span className="ml-auto font-mono text-[9px] text-muted-foreground/50">
                      synced {new Date(m.lastSyncedAt).toLocaleDateString("en-GH", { month: "short", day: "numeric" })}
                    </span>
                  )}
                </div>

                {/* Actions */}
                <div className="flex gap-2">
                  {/* Hidden file input */}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    ref={(el) => { fileRefs.current[m.id] = el; }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUpload(m, file);
                    }}
                  />
                  <Button
                    size="sm"
                    onClick={() => setWebcamMember(m)}
                    disabled={isBusy}
                    className="flex-1 h-8 rounded-sm font-mono text-[10px] bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 hover:border-primary/50 gap-1.5"
                    variant="ghost"
                  >
                    {isUploading ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    Camera
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => fileRefs.current[m.id]?.click()}
                    disabled={isBusy}
                    className="flex-1 h-8 rounded-sm font-mono text-[10px] border border-border text-muted-foreground hover:bg-muted/20 hover:border-border/80 gap-1.5"
                    variant="ghost"
                  >
                    {isUploading ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {enrolled ? "Re-enrol" : "Upload"}
                  </Button>

                  {enrolled && (
                    <Button
                      size="sm"
                      onClick={() => handleRemove(m)}
                      disabled={isBusy}
                      variant="ghost"
                      className="h-8 w-8 p-0 rounded-sm border border-destructive/20 text-destructive/70 hover:bg-destructive/10 hover:border-destructive/40 hover:text-destructive flex-shrink-0"
                      title="Remove face from all devices"
                    >
                      {isRemoving ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  )}
                </div>

                {m.employeeNo === JOHN_FACE_READBACK_EMPLOYEE_NO && (
                  <div className="space-y-2">
                    <Button
                      size="sm"
                      onClick={() => handleOpenJohnLocalFacePush(m)}
                      className="w-full h-8 rounded-sm font-mono text-[10px] bg-primary/10 border border-primary/40 text-primary hover:bg-primary/20 gap-1.5"
                      data-testid="button-push-john-local-face"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Push profile face to staff terminal
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleOpenTerminalFace(m)}
                      className="w-full h-8 rounded-sm font-mono text-[10px] border border-primary/30 text-primary hover:bg-primary/10 gap-1.5"
                      data-testid="button-read-john-terminal-face"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View terminal face (read-only)
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Info banner */}
      <div className="border border-border/50 bg-card/30 rounded-sm p-4 flex items-start gap-3">
        <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
        <div className="font-mono text-xs text-muted-foreground space-y-1">
          <p>Face photos are uploaded to all registered Hikvision access control devices automatically.</p>
          <p>Supported formats: JPEG, PNG, WebP. Recommended: clear frontal photo with good lighting.</p>
        </div>
      </div>

      {/* Webcam capture dialog */}
      <Dialog open={!!webcamMember} onOpenChange={(o) => { if (!o) setWebcamMember(null); }}>
        <DialogContent className="bg-card border border-primary/40 text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-lg tracking-wider text-primary flex items-center gap-2">
              <Camera className="h-4 w-4" /> Capture Face — {webcamMember?.name}
            </DialogTitle>
          </DialogHeader>
          {webcamMember && (
            <WebcamCapture
              onCapture={(dataUrl) => handleWebcamCapture(webcamMember, dataUrl)}
              onCancel={() => setWebcamMember(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!terminalFaceMember}
        onOpenChange={(open) => {
          if (!open) {
            setTerminalFaceMember(null);
            setTerminalFaceDevices([]);
            setTerminalFaceError(null);
            setTerminalFacePreview(null);
          }
        }}
      >
        <DialogContent className="bg-card border border-primary/40 text-foreground max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-lg tracking-wider text-primary flex items-center gap-2">
              <Eye className="h-4 w-4" />
              Terminal face — {terminalFaceMember?.name} ({terminalFaceMember?.employeeNo})
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <p className="font-mono text-xs text-muted-foreground">
              John-only diagnostic. Choose the local terminal to read its stored face photo.
              This action does not upload, delete, or change any face data.
            </p>

            {terminalFaceDevicesLoading && (
              <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                Checking local terminal…
              </div>
            )}

            {!terminalFaceDevicesLoading && terminalFaceDevices.length > 0 && (
              <div className="space-y-2">
                {terminalFaceDevices.map((device) => (
                  <div
                    key={device.id}
                    className="flex items-center justify-between gap-3 rounded-sm border border-border p-3"
                  >
                    <span className="min-w-0 truncate font-mono text-xs text-foreground">
                      {terminalFaceDevices.length > 1
                        ? `${device.name} · ${device.id.slice(-6)}`
                        : device.name}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleReadTerminalFace(device)}
                      disabled={!device.ready || readingTerminalDeviceId !== null}
                      className="shrink-0 font-mono text-[10px]"
                    >
                      {readingTerminalDeviceId === device.id ? (
                        <><RefreshCw className="mr-1 h-3 w-3 animate-spin" /> Reading…</>
                      ) : (
                        "Read stored face"
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {terminalFaceError && (
              <div
                role="alert"
                data-testid="status-john-terminal-face-error"
                className="rounded-sm border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive"
              >
                {terminalFaceError}
              </div>
            )}

            {terminalFacePreview && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-sm border border-border p-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    John’s profile photo
                  </p>
                  {terminalFaceMember?.photoUrl || terminalFaceMember?.facePhotoUrl ? (
                    <img
                      src={terminalFaceMember.photoUrl || terminalFaceMember.facePhotoUrl || ""}
                      alt="John Soretire profile face"
                      className="h-36 w-full rounded-sm bg-black object-contain"
                    />
                  ) : (
                    <div className="flex h-36 items-center justify-center rounded-sm bg-black/30 font-mono text-xs text-muted-foreground">
                      No profile photo URL is available.
                    </div>
                  )}
                </div>
                <div className="space-y-2 rounded-sm border border-primary/30 p-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-primary">
                    Stored on {terminalFacePreview.deviceName}
                  </p>
                  <img
                    src={terminalFacePreview.url}
                    alt={`Face photo stored for John Soretire on ${terminalFacePreview.deviceName}`}
                    data-testid="img-john-terminal-face"
                    className="h-36 w-full rounded-sm bg-black object-contain"
                  />
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!johnLocalFaceMember}
        onOpenChange={(open) => {
          if (!open && !johnLocalFacePushing) {
            setJohnLocalFaceMember(null);
            setJohnLocalFacePushError(null);
          }
        }}
      >
        <DialogContent className="bg-card border border-primary/40 text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-lg tracking-wider text-primary flex items-center gap-2">
              <Send className="h-4 w-4" />
              Push John’s profile face
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <p className="font-mono text-xs text-muted-foreground">
              Review the saved profile photo below. Confirming sends only John’s face photo from this staff PC
              to the local terminal at 192.168.0.118. It does not change the member record, create or update
              his terminal user/card, or push any other member.
            </p>

            {johnLocalFaceMember?.photoUrl?.trim() ? (
              <div className="flex min-h-40 items-center justify-center rounded-sm border border-border bg-background p-3">
                <img
                  src={johnLocalFaceMember.photoUrl}
                  alt={`Saved profile photo for ${johnLocalFaceMember.name}`}
                  className="max-h-56 max-w-full rounded-sm object-contain"
                  onLoad={() => {
                    setJohnLocalFacePreviewLoaded(true);
                    setJohnLocalFacePreviewError(null);
                  }}
                  onError={() => {
                    setJohnLocalFacePreviewLoaded(false);
                    setJohnLocalFacePreviewError("The saved profile photo could not be previewed. No face was pushed.");
                  }}
                />
              </div>
            ) : (
              <div className="rounded-sm border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive">
                No saved profile photo is available for John. No face was pushed.
              </div>
            )}

            {!johnLocalFacePreviewLoaded && !johnLocalFacePreviewError && johnLocalFaceMember?.photoUrl?.trim() && (
              <p className="font-mono text-xs text-muted-foreground">Loading the saved profile photo…</p>
            )}
            {johnLocalFacePreviewError && (
              <p className="rounded-sm border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive">
                {johnLocalFacePreviewError}
              </p>
            )}
            {johnLocalFacePushError && (
              <p role="alert" className="rounded-sm border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive">
                {johnLocalFacePushError}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setJohnLocalFaceMember(null)}
              disabled={johnLocalFacePushing}
              className="font-mono text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handlePushJohnLocalFace()}
              disabled={
                johnLocalFacePushing ||
                !johnLocalFaceMember?.photoUrl?.trim() ||
                !johnLocalFacePreviewLoaded ||
                !!johnLocalFacePreviewError
              }
              className="font-mono text-xs"
              data-testid="button-confirm-push-john-local-face"
            >
              {johnLocalFacePushing ? (
                <><RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" />Pushing…</>
              ) : (
                "Push face to local terminal"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
