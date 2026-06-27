import { useState, useRef, useCallback, useMemo } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import {
  QrCode, Download, Printer, Search, Users, RefreshCw,
  ChevronDown, CheckCircle, X, Shield, Package, Calendar,
  SlidersHorizontal, Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  packageName?: string;
  endDate?: string;
  computedStatus?: string;
}

type EcLevel = "L" | "M" | "Q" | "H";
type QrStyle = "square" | "dots";
type PayloadMode = "id" | "json";

interface QrConfig {
  size: number;
  ecLevel: EcLevel;
  fgColor: string;
  bgColor: string;
  payloadMode: PayloadMode;
}

const DEFAULT_CONFIG: QrConfig = {
  size: 200,
  ecLevel: "M",
  fgColor: "#00FFFF",
  bgColor: "#0A0A0F",
  payloadMode: "json",
};

// ─── Payload builder ──────────────────────────────────────────────────────────

function buildPayload(member: Partial<Member> & { employeeNo: string }, mode: PayloadMode): string {
  if (mode === "id") return member.employeeNo;
  return JSON.stringify({
    id: member.employeeNo,
    name: member.name || "",
    pkg: member.packageName || "",
    exp: member.endDate ? member.endDate.slice(0, 10) : "",
    iss: "iSHIELD",
  });
}

// ─── Download helper ──────────────────────────────────────────────────────────

function downloadCanvas(canvasEl: HTMLCanvasElement | null, filename: string) {
  if (!canvasEl) return;
  const link = document.createElement("a");
  link.href = canvasEl.toDataURL("image/png");
  link.download = filename;
  link.click();
}

// ─── Print helper ─────────────────────────────────────────────────────────────

function printCards(members: Member[], cfg: QrConfig, mode: PayloadMode) {
  const cards = members.map((m) => {
    const payload = buildPayload(m, mode);
    // Use a data URL canvas trick via a temporary off-screen element
    return `
      <div class="card">
        <div class="logo">iSHIELD</div>
        <div class="qr-placeholder" data-payload="${encodeURIComponent(payload)}" data-size="160"></div>
        <div class="name">${m.name}</div>
        <div class="meta">${m.employeeNo}</div>
        ${m.packageName ? `<div class="pkg">${m.packageName}</div>` : ""}
        ${m.endDate ? `<div class="exp">Expires ${new Date(m.endDate).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}</div>` : ""}
      </div>`;
  }).join("");

  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(`<!DOCTYPE html>
<html>
<head>
<title>iSHIELD QR Passes</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: monospace; background: #fff; padding: 16px; }
  .grid { display: flex; flex-wrap: wrap; gap: 12px; }
  .card {
    width: 200px; border: 2px solid #000; border-radius: 4px;
    padding: 12px; display: flex; flex-direction: column; align-items: center; gap: 6px;
    page-break-inside: avoid;
  }
  .logo { font-size: 10px; font-weight: bold; letter-spacing: 0.2em; color: #000; }
  .qr-placeholder { width: 160px; height: 160px; }
  .name { font-size: 12px; font-weight: bold; text-align: center; }
  .meta { font-size: 10px; color: #555; }
  .pkg { font-size: 10px; color: #333; background: #f0f0f0; padding: 2px 6px; border-radius: 2px; }
  .exp { font-size: 9px; color: #888; }
  @media print {
    body { padding: 0; }
    .grid { gap: 8px; }
  }
</style>
</head>
<body>
<div class="grid">${cards}</div>
<script>
  document.querySelectorAll('.qr-placeholder').forEach(function(el) {
    new QRCode(el, {
      text: decodeURIComponent(el.dataset.payload),
      width: 160, height: 160,
      colorDark: '#000', colorLight: '#fff',
      correctLevel: QRCode.CorrectLevel.M
    });
  });
  setTimeout(function() { window.print(); }, 800);
<\/script>
</body>
</html>`);
  win.document.close();
}

// ─── Single QR Card ───────────────────────────────────────────────────────────

interface SingleQrProps {
  member: Member | null;
  manual: string;
  cfg: QrConfig;
}

function SingleQrCard({ member, manual, cfg }: SingleQrProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const effectiveMember: Partial<Member> & { employeeNo: string } = member
    ?? { employeeNo: manual, name: manual };
  const payload = (effectiveMember.employeeNo || manual)
    ? buildPayload(effectiveMember, cfg.payloadMode) : "";

  const handleDownload = () => {
    // Find the hidden canvas rendered by QRCodeCanvas
    const canvas = document.getElementById("qr-download-canvas") as HTMLCanvasElement | null;
    downloadCanvas(canvas, `qr_${effectiveMember.employeeNo || "code"}.png`);
  };

  const handleCopy = () => {
    if (payload) navigator.clipboard.writeText(payload);
  };

  const handlePrint = () => {
    if (member) printCards([member], cfg, cfg.payloadMode);
  };

  if (!payload) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3 border border-dashed border-border rounded-sm bg-background/30">
        <QrCode className="h-12 w-12 text-muted-foreground/20" />
        <span className="text-xs font-mono text-muted-foreground">Select a member or enter an ID</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      {/* Live preview */}
      <div
        className="rounded-sm p-4 border border-primary/20 relative"
        style={{ background: cfg.bgColor }}
      >
        <QRCodeSVG
          value={payload}
          size={cfg.size}
          level={cfg.ecLevel}
          fgColor={cfg.fgColor}
          bgColor={cfg.bgColor}
        />
        {/* Hidden canvas for PNG download */}
        <QRCodeCanvas
          id="qr-download-canvas"
          value={payload}
          size={512}
          level={cfg.ecLevel}
          fgColor={cfg.fgColor}
          bgColor={cfg.bgColor}
          style={{ display: "none" }}
        />
        <div className="absolute bottom-5 left-0 right-0 text-center">
          <span className="text-[8px] font-mono tracking-widest" style={{ color: cfg.fgColor, opacity: 0.6 }}>
            iSHIELD
          </span>
        </div>
      </div>

      {/* Member info strip */}
      {member && (
        <div className="w-full space-y-1.5 text-center">
          <div className="font-display font-bold text-foreground">{member.name}</div>
          <div className="font-mono text-xs text-primary/70">{member.employeeNo}</div>
          <div className="flex items-center justify-center gap-3 text-[10px] font-mono text-muted-foreground">
            {member.packageName && (
              <span className="flex items-center gap-1"><Package className="h-3 w-3" />{member.packageName}</span>
            )}
            {member.endDate && (
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" />
                exp {new Date(member.endDate).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "2-digit" })}
              </span>
            )}
          </div>
          <span className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-sm border ${
            member.computedStatus === "active"
              ? "bg-primary/10 text-primary border-primary/30"
              : "bg-destructive/10 text-destructive border-destructive/30"
          }`}>
            <Shield className="h-2.5 w-2.5" />
            {(member.computedStatus ?? "").toUpperCase()}
          </span>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 w-full">
        <Button
          onClick={handleDownload}
          className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs"
          data-testid="button-download-qr"
        >
          <Download className="h-3.5 w-3.5 mr-1.5" /> PNG
        </Button>
        {member && (
          <Button
            onClick={handlePrint}
            variant="outline"
            className="flex-1 rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs"
            data-testid="button-print-qr"
          >
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print
          </Button>
        )}
        <Button
          onClick={handleCopy}
          variant="outline"
          size="icon"
          className="rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary flex-shrink-0"
          title="Copy payload"
          data-testid="button-copy-payload"
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

// ─── Main Tab ─────────────────────────────────────────────────────────────────

export default function QrStudioTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListMembers({
    query: { queryKey: getListMembersQueryKey() },
  });
  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];

  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [manualId, setManualId] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [cfg, setCfg] = useState<QrConfig>(DEFAULT_CONFIG);
  const [showSettings, setShowSettings] = useState(false);

  // Batch selection
  const [batchFilter, setBatchFilter] = useState<"active" | "expiring" | "all">("active");
  const [batchSelected, setBatchSelected] = useState<Set<string>>(new Set());
  const [batchPrinting, setBatchPrinting] = useState(false);

  const filteredMembers = useMemo(() => {
    const s = search.toLowerCase();
    return members.filter((m) =>
      m.name.toLowerCase().includes(s) || m.employeeNo.toLowerCase().includes(s)
    );
  }, [members, search]);

  const batchPool = useMemo(() => {
    const now = Date.now();
    const in30 = now + 30 * 86400000;
    if (batchFilter === "active") return members.filter((m) => m.computedStatus === "active");
    if (batchFilter === "expiring") return members.filter((m) => {
      if (!m.endDate) return false;
      const d = new Date(m.endDate).getTime();
      return d >= now && d <= in30;
    });
    return members;
  }, [members, batchFilter]);

  const handleSelectMember = (m: Member) => {
    setSelectedMember(m);
    setManualId("");
    setSearch(m.name);
    setDropdownOpen(false);
  };

  const toggleBatch = (id: string) => {
    setBatchSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAllBatch = () => {
    setBatchSelected(new Set(batchPool.map((m) => m.id)));
  };
  const clearBatch = () => setBatchSelected(new Set());

  const handleBatchPrint = () => {
    const toPrint = batchPool.filter((m) => batchSelected.has(m.id));
    if (!toPrint.length) return;
    setBatchPrinting(true);
    setTimeout(() => {
      printCards(toPrint, cfg, cfg.payloadMode);
      setBatchPrinting(false);
    }, 100);
  };

  const handleBatchDownload = () => {
    // For batch download we generate QR data URLs via canvas and zip them
    // Simple approach: open each in a new tab temporarily isn't feasible;
    // instead download each individually in sequence
    const toPrint = batchPool.filter((m) => batchSelected.has(m.id));
    toPrint.forEach((m, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = 512; canvas.height = 512;
      // We can't easily use the React QR lib outside React; notify user to use Print instead
      void m; void i;
    });
    // Delegate to print which is more reliable cross-browser
    handleBatchPrint();
  };

  const updateCfg = (key: keyof QrConfig, val: unknown) =>
    setCfg((c) => ({ ...c, [key]: val }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">QR Studio</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            Generate, customise, and print access QR passes for members
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowSettings((s) => !s)}
            className={`rounded-none font-mono text-xs ${showSettings ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-primary hover:border-primary"}`}
            data-testid="button-toggle-settings"
          >
            <SlidersHorizontal className="h-3 w-3 mr-1.5" /> Settings
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() })}
            className="rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs"
          >
            <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} /> Sync
          </Button>
        </div>
      </div>

      {/* QR Settings panel */}
      {showSettings && (
        <div className="border border-primary/20 bg-card rounded-sm p-5">
          <div className="flex items-center gap-2 mb-4">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">QR Settings</span>
            <span className="ml-auto text-[10px] font-mono text-muted-foreground">Changes apply to all generated codes</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {/* Size */}
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Size (px)</label>
              <div className="flex items-center gap-2">
                <input
                  type="range" min={100} max={400} step={20}
                  value={cfg.size}
                  onChange={(e) => updateCfg("size", Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none"
                  style={{ accentColor: "hsl(var(--primary))" }}
                  data-testid="range-qr-size"
                />
                <span className="text-xs font-mono text-foreground w-10 text-right">{cfg.size}</span>
              </div>
            </div>

            {/* Error correction */}
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Error Correction</label>
              <div className="flex gap-1">
                {(["L", "M", "Q", "H"] as EcLevel[]).map((l) => (
                  <button
                    key={l}
                    onClick={() => updateCfg("ecLevel", l)}
                    className={`flex-1 py-1 text-[10px] font-mono rounded-sm border transition-all ${cfg.ecLevel === l ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            {/* Payload mode */}
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Payload</label>
              <div className="flex gap-1">
                {(["id", "json"] as PayloadMode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => updateCfg("payloadMode", m)}
                    className={`flex-1 py-1 text-[10px] font-mono rounded-sm border transition-all ${cfg.payloadMode === m ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                    title={m === "id" ? "Encode employee ID only" : "Encode full member JSON"}
                  >
                    {m === "id" ? "ID only" : "Full JSON"}
                  </button>
                ))}
              </div>
            </div>

            {/* Colors */}
            <div className="space-y-2">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Colors</label>
              <div className="flex items-center gap-3">
                <div className="flex flex-col items-center gap-1">
                  <input type="color" value={cfg.fgColor} onChange={(e) => updateCfg("fgColor", e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent p-0" title="Foreground" />
                  <span className="text-[9px] font-mono text-muted-foreground/50">FG</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <input type="color" value={cfg.bgColor} onChange={(e) => updateCfg("bgColor", e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent p-0" title="Background" />
                  <span className="text-[9px] font-mono text-muted-foreground/50">BG</span>
                </div>
                <button
                  onClick={() => setCfg((c) => ({ ...c, fgColor: DEFAULT_CONFIG.fgColor, bgColor: DEFAULT_CONFIG.bgColor }))}
                  className="text-[9px] font-mono text-muted-foreground/50 hover:text-primary ml-auto transition-colors"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* ── Left: Single generator ── */}
        <div className="lg:col-span-2 space-y-4">
          <div className="border border-border bg-card rounded-sm p-5 space-y-4">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-primary" />
              <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Single Pass</span>
            </div>

            {/* Member picker */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Search Member</label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setSelectedMember(null);
                    setDropdownOpen(true);
                  }}
                  onFocus={() => setDropdownOpen(true)}
                  placeholder="Name or employee no…"
                  className="pl-9 bg-background border-border font-mono text-sm focus-visible:border-primary"
                  data-testid="input-member-search"
                />
                {search && (
                  <button onClick={() => { setSearch(""); setSelectedMember(null); setDropdownOpen(false); }}
                    className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground">
                    <X className="h-4 w-4" />
                  </button>
                )}
                {dropdownOpen && filteredMembers.length > 0 && !selectedMember && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1 border border-border bg-card rounded-sm shadow-xl max-h-52 overflow-y-auto">
                    {filteredMembers.slice(0, 20).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => handleSelectMember(m)}
                        className="w-full px-3 py-2.5 text-left hover:bg-primary/10 transition-colors flex items-center gap-3 border-b border-border/50 last:border-0"
                        data-testid={`option-member-${m.id}`}
                      >
                        <div className={`w-7 h-7 rounded-sm flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${m.computedStatus === "active" ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"}`}>
                          {m.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-foreground truncate">{m.name}</div>
                          <div className="text-[10px] font-mono text-muted-foreground">{m.employeeNo} · {m.packageName || "No package"}</div>
                        </div>
                        {m.computedStatus === "active" && <CheckCircle className="h-3 w-3 text-primary ml-auto flex-shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Divider */}
            <div className="flex items-center gap-2">
              <div className="flex-1 h-px bg-border" />
              <span className="text-[10px] font-mono text-muted-foreground">or enter manually</span>
              <div className="flex-1 h-px bg-border" />
            </div>

            {/* Manual ID */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Employee No. (manual)</label>
              <Input
                value={manualId}
                onChange={(e) => { setManualId(e.target.value); setSelectedMember(null); setSearch(""); }}
                placeholder="EMP001"
                className="bg-background border-border font-mono text-sm focus-visible:border-primary"
                data-testid="input-manual-id"
              />
            </div>

            {/* QR preview */}
            <SingleQrCard
              member={selectedMember}
              manual={manualId}
              cfg={cfg}
            />
          </div>
        </div>

        {/* ── Right: Batch generator ── */}
        <div className="lg:col-span-3 space-y-4">
          <div className="border border-border bg-card rounded-sm p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Batch Print</span>
              <span className="ml-auto text-[10px] font-mono text-muted-foreground">
                {batchSelected.size} selected
              </span>
            </div>

            {/* Filter tabs */}
            <div className="flex gap-1">
              {([
                { key: "active" as const, label: "Active Members", count: members.filter((m) => m.computedStatus === "active").length },
                { key: "expiring" as const, label: "Expiring (30d)", count: batchFilter === "expiring" ? batchPool.length : members.filter((m) => { if (!m.endDate) return false; const d = new Date(m.endDate).getTime(); return d >= Date.now() && d <= Date.now() + 30 * 86400000; }).length },
                { key: "all" as const, label: "All", count: members.length },
              ]).map(({ key, label, count }) => (
                <button
                  key={key}
                  onClick={() => { setBatchFilter(key); clearBatch(); }}
                  className={`px-3 py-1.5 text-[10px] font-mono rounded-sm border transition-all ${batchFilter === key ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  data-testid={`batch-filter-${key}`}
                >
                  {label} ({count})
                </button>
              ))}
              <div className="ml-auto flex gap-1">
                <button onClick={selectAllBatch} className="text-[10px] font-mono text-muted-foreground hover:text-primary px-2 transition-colors">
                  All
                </button>
                <span className="text-muted-foreground/30">·</span>
                <button onClick={clearBatch} className="text-[10px] font-mono text-muted-foreground hover:text-destructive px-2 transition-colors">
                  None
                </button>
              </div>
            </div>

            {/* Member checklist */}
            <div className="border border-border rounded-sm overflow-y-auto max-h-72">
              {isLoading ? (
                <div className="p-8 text-center text-muted-foreground font-mono text-xs flex items-center justify-center gap-2">
                  <RefreshCw className="h-4 w-4 animate-spin" /> Loading members…
                </div>
              ) : batchPool.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground font-mono text-xs">
                  No members in this group
                </div>
              ) : (
                batchPool.map((m) => {
                  const checked = batchSelected.has(m.id);
                  return (
                    <button
                      key={m.id}
                      onClick={() => toggleBatch(m.id)}
                      className={`w-full flex items-center gap-3 px-4 py-3 border-b border-border/50 last:border-0 transition-colors text-left ${checked ? "bg-primary/5" : "hover:bg-primary/3"}`}
                      data-testid={`batch-member-${m.id}`}
                    >
                      {/* Checkbox */}
                      <div className={`w-4 h-4 rounded-sm border flex items-center justify-center flex-shrink-0 transition-all ${checked ? "bg-primary border-primary" : "border-border"}`}>
                        {checked && <CheckCircle className="h-3 w-3 text-black" />}
                      </div>

                      {/* Avatar */}
                      <div className={`w-8 h-8 rounded-sm flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${m.computedStatus === "active" ? "bg-primary/10 text-primary border border-primary/20" : "bg-destructive/10 text-destructive border border-destructive/20"}`}>
                        {m.name.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-foreground truncate">{m.name}</div>
                        <div className="text-[10px] font-mono text-muted-foreground truncate">{m.employeeNo}{m.packageName ? ` · ${m.packageName}` : ""}</div>
                      </div>

                      {m.endDate && (
                        <div className="text-[10px] font-mono text-muted-foreground/50 flex-shrink-0 hidden sm:block">
                          exp {new Date(m.endDate).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Batch actions */}
            <div className="flex items-center gap-3 pt-1">
              <div className="text-xs font-mono text-muted-foreground flex-1">
                {batchSelected.size > 0
                  ? <span><span className="text-primary font-bold">{batchSelected.size}</span> passes selected</span>
                  : <span className="text-muted-foreground/40">Select members above</span>}
              </div>
              <Button
                onClick={handleBatchPrint}
                disabled={batchSelected.size === 0 || batchPrinting}
                className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs"
                data-testid="button-batch-print"
              >
                <Printer className="h-3.5 w-3.5 mr-1.5" />
                {batchPrinting ? "Opening…" : `Print ${batchSelected.size || ""} Passes`}
              </Button>
            </div>
          </div>

          {/* Payload preview */}
          {(selectedMember || manualId) && (
            <div className="border border-border bg-card rounded-sm p-4 space-y-2">
              <div className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 text-primary" />
                <span className="font-mono text-xs text-primary tracking-wider uppercase font-bold">Encoded Payload</span>
                <span className="ml-auto text-[10px] font-mono text-muted-foreground">{cfg.payloadMode === "json" ? "Full JSON" : "ID only"}</span>
              </div>
              <pre className="text-[10px] font-mono text-muted-foreground bg-background/50 rounded-sm p-3 overflow-x-auto whitespace-pre-wrap break-all">
                {selectedMember || manualId
                  ? buildPayload(
                    selectedMember ?? { employeeNo: manualId, name: manualId },
                    cfg.payloadMode
                  )
                  : "—"}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
