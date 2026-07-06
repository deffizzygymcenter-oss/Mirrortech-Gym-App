import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Camera, X, Loader2, AlertTriangle } from "lucide-react";

export default function WebcamCapture({
  onCapture, onCancel,
}: { onCapture: (dataUrl: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // NOTE: the camera stream is tracked in a ref (not state). Using state here
  // previously caused a stale-closure bug: the useEffect cleanup captured the
  // `stream` value from the initial render (always null, since it fires once
  // with `[]` deps), so cancelling out of face capture WITHOUT hitting
  // "Capture" never released the camera. Repeatedly opening/cancelling the
  // dialog stacked up live getUserMedia streams, which is a known cause of
  // webcam-driver/GPU-process crashes (the browser window closing/quitting)
  // on lower-spec Windows machines — this is the real device behind that bug.
  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: 640, height: 480 } })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.onloadedmetadata = () => setReady(true);
        }
      })
      .catch(() => setError("Camera access denied. Allow camera permissions and try again."));
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const capture = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    const dataUrl = c.toDataURL("image/jpeg", 0.92);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    onCapture(dataUrl);
  }, [onCapture]);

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
