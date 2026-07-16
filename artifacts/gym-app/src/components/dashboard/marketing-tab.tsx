import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Mail, MessageSquare, Send, CheckCircle, XCircle, RefreshCw, Users, Clock,
  Settings, ChevronDown, ChevronUp, Loader2, History, CalendarClock, Play,
  ToggleLeft, ToggleRight, AlertTriangle, Cake, CreditCard, Bell,
} from "lucide-react";

/* ── Types ──────────────────────────────────────────────────────────────── */

interface ExpiringMember {
  id: string; employeeNo: string; name: string;
  phone: string; email: string; packageName: string;
  endDate: string; daysLeft: number;
}

interface BirthdayMember {
  id: string; employeeNo: string; name: string;
  phone: string; email: string; packageName: string;
  dateOfBirth: string; daysUntilBirthday: number;
}

interface Config {
  email: boolean;
  whatsapp: boolean;       /* Meta Cloud API configured */
  fonnte: boolean;          /* Fonnte token configured */
  whatsappReady: boolean;  /* true if either path is ready */
  whatsappTemplateConfigured: boolean;
  gymName: string;
}

interface SendResult {
  memberId: string; name: string;
  emailOk?: boolean; emailError?: string;
  waOk?: boolean; waError?: string;
}

interface NotifLog {
  id: string; memberName: string; channels: string[];
  sentAt: string; status: "ok" | "partial" | "failed";
  notificationType?: string; waError?: string; error?: string;
}

interface ScheduleConfig {
  enabled: boolean; hour: number; minute: number; days: number;
  channels: ("email" | "whatsapp")[]; message: string; subject: string;
  lastRun: string | null; lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

interface BirthdayConfig {
  enabled: boolean; hour: number; minute: number;
  channels: ("email" | "whatsapp")[]; message: string; subject: string;
  lastRun: string | null; lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

interface PaymentConfig {
  enabled: boolean; channels: ("email" | "whatsapp")[]; message: string; subject: string;
}

/* ── Constants ──────────────────────────────────────────────────────────── */

const DEFAULT_EXPIRY_MSG =
  "Hi {name}! 👋\n\nThis is a friendly reminder from Deffizzy Gym & Fitness Center.\n\nYour *{package}* membership expires on *{expiry_date}* — only *{days} day(s)* left!\n\nPlease visit us or contact our staff to renew and avoid losing access.\n\nThank you for being part of the Deffizzy family! 💪";

const DEFAULT_EXPIRY_SUBJECT = "Membership Renewal Reminder — {name}";

const EXPIRY_VARS = ["{name}", "{package}", "{days}", "{expiry_date}", "{employee_no}"];

const DEFAULT_BIRTHDAY_MSG =
  "🎂 Happy Birthday {name}!\n\nWishing you a wonderful birthday from all of us at Deffizzy Gym & Fitness Center! 🎉\n\nAs a birthday gift, show this message at the front desk for a free guest pass today.\n\nKeep crushing those fitness goals! 💪\n\n— The Deffizzy Gym Team";

const DEFAULT_BIRTHDAY_SUBJECT = "Happy Birthday {name}! 🎂 From Deffizzy Gym";

const DEFAULT_PAYMENT_MSG =
  "Hi {name}! 🏋️\n\nThank you for your payment at Deffizzy Gym & Fitness Center.\n\n💳 Receipt:\n• Package: {package}\n• Amount: GHS {amount}\n• Method: {method}\n• Ref: {ref}\n• Valid Until: {expiry_date}\n\nThank you for choosing Deffizzy Gym! 💪";

const DEFAULT_PAYMENT_SUBJECT = "Payment Receipt — Deffizzy Gym";

/* ── Helpers ────────────────────────────────────────────────────────────── */

function daysColor(d: number) {
  if (d <= 0) return "text-destructive";
  if (d <= 3) return "text-destructive";
  if (d <= 7) return "text-amber-400";
  return "text-primary";
}

function daysLabel(d: number) {
  if (d <= 0) return "Expired";
  if (d === 1) return "Tomorrow";
  return `${d}d`;
}

function authHeader(): Record<string, string> {
  const t = localStorage.getItem("deffizzy_token");
  return t ? { Authorization: `Bearer ${t}` } : {};
}

/* ── Channel toggle pill ─────────────────────────────────────────────────── */

function ChannelPills({
  channels, onChange, emailEnabled, whatsappEnabled,
}: {
  channels: ("email" | "whatsapp")[];
  onChange: (c: ("email" | "whatsapp")[]) => void;
  emailEnabled?: boolean;
  whatsappEnabled?: boolean;
}) {
  const toggle = (ch: "email" | "whatsapp") =>
    onChange(channels.includes(ch) ? channels.filter((c) => c !== ch) : [...channels, ch]);
  return (
    <div className="flex gap-2">
      <button
        onClick={() => toggle("email")}
        disabled={emailEnabled === false}
        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-sm border transition-all disabled:opacity-30 ${channels.includes("email") ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
      >
        <Mail className="h-3 w-3" /> Email
      </button>
      <button
        onClick={() => toggle("whatsapp")}
        disabled={whatsappEnabled === false}
        title={whatsappEnabled === false ? "Configure FONNTE_TOKEN (or Meta Cloud API credentials) in environment secrets to enable WhatsApp" : undefined}
        aria-label="WhatsApp channel"
        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-sm border transition-all disabled:opacity-30 ${channels.includes("whatsapp") ? "bg-green-500/10 text-green-400 border-green-500/30" : "border-border text-muted-foreground hover:text-foreground"}`}
      >
        <MessageSquare className="h-3 w-3" /> WhatsApp
      </button>
    </div>
  );
}

/* ── Config Status Bar ───────────────────────────────────────────────────── */

function ConfigBar({ config, onRefresh }: { config: Config | null; onRefresh: () => void }) {
  const [showSetup, setShowSetup] = useState(false);
  const [gymName, setGymName] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  // Seed local state whenever config loads/refreshes
  useEffect(() => {
    if (!config) return;
    setGymName(config.gymName ?? "");
    fetch("/api/settings", { headers: authHeader() })
      .then((r) => r.json())
      .then((d: { whatsappTemplateName?: string }) => setTemplateName(d.whatsappTemplateName ?? ""))
      .catch(() => {});
  }, [config]);

  if (!config) return null;

  const waMode = config.whatsapp ? "Meta Cloud API ✓" : config.fonnte ? "Fonnte ✓ (free-form)" : "not configured";
  const waColor = config.whatsapp ? "text-green-400" : config.fonnte ? "text-amber-400" : "text-muted-foreground";
  const waDot   = config.whatsapp ? "bg-green-400" : config.fonnte ? "bg-amber-400" : "bg-muted-foreground";

  async function saveNotifSettings() {
    setSaving(true);
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ gymName, whatsappTemplateName: templateName }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      onRefresh();
    } catch { /**/ } finally { setSaving(false); }
  }

  return (
    <div className="border border-border bg-card rounded-sm p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Settings className="h-3 w-3" /> Channels
          </span>
          <div className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${config.email ? "bg-primary" : "bg-muted-foreground"}`} />
            <span className={`font-mono text-[10px] ${config.email ? "text-primary" : "text-muted-foreground"}`}>
              Email {config.email ? "✓ Brevo" : "not configured"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${waDot}`} />
            <span className={`font-mono text-[10px] ${waColor}`}>
              WhatsApp — {waMode}
            </span>
          </div>
          {config.gymName && (
            <span className="font-mono text-[10px] text-muted-foreground">
              Gym: <span className="text-foreground">{config.gymName}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowSetup((v) => !v)} className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-primary flex items-center gap-1">
            Setup {showSetup ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          <button onClick={onRefresh} className="text-muted-foreground hover:text-primary"><RefreshCw className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      {showSetup && (
        <div className="mt-3 pt-3 border-t border-border space-y-4">
          {/* ── Notifications section ── */}
          <div className="space-y-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-foreground font-bold flex items-center gap-1.5">
              <Bell className="h-3 w-3 text-primary" /> Notifications
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Gym Name</label>
                <Input
                  value={gymName}
                  onChange={(e) => setGymName(e.target.value)}
                  placeholder="e.g. Deffizzy Gym & Fitness Center"
                  className={`bg-background font-mono text-xs h-8 ${config.whatsappReady && !gymName.trim() ? "border-amber-500 focus-visible:ring-amber-500/40" : "border-border"}`}
                  title={config.whatsappReady && !gymName.trim() ? "Gym name is required — WhatsApp renewal messages will show a blank {{3}} slot until this is set" : undefined}
                />
                {config.whatsappReady && !gymName.trim() ? (
                  <div className="flex items-center gap-1 font-mono text-[9px] text-amber-500">
                    <AlertTriangle className="h-2.5 w-2.5 flex-shrink-0" />
                    {"Gym name is blank — WhatsApp renewal messages will have an empty {{3}} slot"}
                  </div>
                ) : (
                  <div className="font-mono text-[9px] text-muted-foreground/60">{"Shown in WhatsApp renewal messages as {{3}}"}</div>
                )}
              </div>
              <div className="space-y-1">
                <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">WhatsApp Template Name</label>
                <Input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="e.g. renewal_reminder"
                  className="bg-background border-border font-mono text-xs h-8"
                />
                <div className="font-mono text-[9px] text-muted-foreground/60">Meta-approved template name (overrides WHATSAPP_TEMPLATE_NAME_RENEWAL env var)</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button
                onClick={() => void saveNotifSettings()}
                disabled={saving}
                variant="outline"
                className="font-mono text-[10px] uppercase tracking-wider h-7 px-3 border-primary/40 text-primary hover:bg-primary/10"
              >
                {saving ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Saving…</> : "Save"}
              </Button>
              {saved && <span className="font-mono text-[10px] text-primary">Saved ✓</span>}
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="ml-auto flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-green-400 transition-colors"
              >
                <MessageSquare className="h-3 w-3" />
                Preview message
                {showPreview ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
            {showPreview && (
              <div className="rounded-sm border border-green-500/20 bg-green-500/5 p-3 space-y-1.5">
                <div className="font-mono text-[9px] uppercase tracking-wider text-green-400 flex items-center gap-1.5">
                  <MessageSquare className="h-3 w-3" /> WhatsApp renewal message preview
                  <span className="text-muted-foreground/60 normal-case tracking-normal ml-1">— live, updates as you type</span>
                </div>
                <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-background/60 rounded-sm px-3 py-2.5 border border-border">
                  {`Hi *[Member Name]* 👋\n\nYour membership expires in *[X] day(s)*.\n\nRenew now to keep your access at *${gymName || "— enter gym name above —"}*.\n\nReply or visit us to renew. Thank you! 💪`}
                </div>
                <div className="font-mono text-[9px] text-muted-foreground/60">
                  {`{{3}} = "${gymName || ""}"`} · Actual template body is set in Meta Business Manager
                </div>
              </div>
            )}
          </div>

          {/* ── Channel setup docs ── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[10px] font-mono text-muted-foreground pt-3 border-t border-border">
            <div className="space-y-1">
              <div className="text-foreground font-bold mb-1">Email (Brevo SMTP)</div>
              {["SMTP_HOST → smtp-relay.brevo.com", "SMTP_PORT → 587", "SMTP_USER → your Brevo email", "SMTP_PASS → Brevo SMTP key"].map((s) => <div key={s}>{s}</div>)}
            </div>
            <div className="space-y-1">
              <div className="text-foreground font-bold mb-1">WhatsApp — two options (use one or both)</div>
              <div className="text-amber-400">Option A — Fonnte (free, works now with FONNTE_TOKEN)</div>
              <div>Sends free-form messages: renewal, birthday, payment confirmations</div>
              <div className="text-green-400 mt-1">Option B — Meta Cloud API (official templates, higher deliverability)</div>
              <div>WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN + WHATSAPP_TEMPLATE_NAME_RENEWAL</div>
              <div className="text-muted-foreground/60 mt-1">When both are set, Meta Cloud API is preferred for renewal reminders.</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   SECTION 1: BIRTHDAY ALERTS
   ══════════════════════════════════════════════════════════════════════════ */

const BD_SAMPLE = { name: "Kofi Mensah", packageName: "Premium", employeeNo: "EMP-001" };

function BirthdaySection({ config: sysConfig }: { config: Config | null }) {
  const [bdConfig, setBdConfig] = useState<BirthdayConfig | null>(null);
  const [nextRun, setNextRun] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<{ sent: number; failed: number; skipped: number } | null>(null);
  const [birthdays, setBirthdays] = useState<BirthdayMember[]>([]);
  const [loadingBd, setLoadingBd] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [previewMember, setPreviewMember] = useState<BirthdayMember | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendResults, setSendResults] = useState<Record<string, { ok: boolean; error?: string }>>({}); 
  const [showBdPreview, setShowBdPreview] = useState(false);;

  function fetchConfig() {
    fetch("/api/notifications/birthday/schedule")
      .then((r) => r.json())
      .then((d: { config: BirthdayConfig; nextRun: string | null }) => { setBdConfig(d.config); setNextRun(d.nextRun); })
      .catch(() => {});
  }

  function fetchBirthdays() {
    setLoadingBd(true);
    fetch("/api/notifications/birthdays?days=30")
      .then((r) => r.json())
      .then((d: { birthdays: BirthdayMember[] }) => setBirthdays(d.birthdays ?? []))
      .catch(() => {})
      .finally(() => setLoadingBd(false));
  }

  useEffect(() => { fetchConfig(); fetchBirthdays(); }, []);

  async function save(updates: Partial<BirthdayConfig>) {
    if (!bdConfig) return;
    const updated = { ...bdConfig, ...updates };
    setBdConfig(updated);
    setSaving(true);
    try {
      const r = await fetch("/api/notifications/birthday/schedule", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(updated),
      });
      const d = (await r.json()) as { config: BirthdayConfig; nextRun: string | null };
      setBdConfig(d.config); setNextRun(d.nextRun);
    } catch { /**/ } finally { setSaving(false); }
  }

  async function runNow() {
    setRunning(true); setRunResult(null);
    try {
      const r = await fetch("/api/notifications/birthday/run-now", { method: "POST", headers: authHeader() });
      const d = (await r.json()) as { sent: number; failed: number; skipped: number };
      setRunResult(d); fetchConfig();
    } catch { /**/ } finally { setRunning(false); }
  }

  async function sendToMember(m: BirthdayMember) {
    if (!bdConfig) return;
    setSendingId(m.id);
    try {
      const r = await fetch("/api/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ memberIds: [m.id], channels: bdConfig.channels, message: bdConfig.message, subject: bdConfig.subject }),
      });
      const d = (await r.json()) as { results: SendResult[] };
      const res = d.results?.[0];
      setSendResults((prev) => ({ ...prev, [m.id]: { ok: !!(res?.emailOk || res?.waOk), error: res?.emailError || res?.waError } }));
    } catch {
      setSendResults((prev) => ({ ...prev, [m.id]: { ok: false, error: "Network error" } }));
    } finally { setSendingId(null); }
  }

  if (!bdConfig) return <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  const renderPreview = (m: BirthdayMember) =>
    bdConfig.message.replace(/\{name\}/gi, m.name).replace(/\{package\}/gi, m.packageName || "membership").replace(/\{employee_no\}/gi, m.employeeNo);

  return (
    <div className="space-y-4">
      {/* Upcoming birthdays */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cake className="h-4 w-4 text-pink-400" />
            <span className="font-mono text-xs uppercase tracking-wider">Upcoming Birthdays (next 30 days)</span>
            {birthdays.length > 0 && <Badge className="bg-pink-400/10 text-pink-400 border-pink-400/20 text-[9px]">{birthdays.length}</Badge>}
          </div>
          <button onClick={fetchBirthdays} className="text-muted-foreground hover:text-primary">
            <RefreshCw className={`h-3.5 w-3.5 ${loadingBd ? "animate-spin" : ""}`} />
          </button>
        </div>
        <ScrollArea className="h-56">
          {loadingBd ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : birthdays.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-center">
              <Cake className="h-8 w-8 text-muted-foreground/20" />
              <span className="text-xs font-mono text-muted-foreground">No birthdays in the next 30 days — add Date of Birth to member profiles</span>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {birthdays.map((m) => {
                const result = sendResults[m.id];
                const dob = new Date(m.dateOfBirth);
                return (
                  <div key={m.id} className="px-4 py-2.5 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-sm bg-pink-400/10 border border-pink-400/20 flex items-center justify-center flex-shrink-0">
                      <Cake className="h-3.5 w-3.5 text-pink-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm text-foreground truncate">{m.name}</span>
                        <span className={`font-mono text-[10px] font-bold flex-shrink-0 ${m.daysUntilBirthday === 0 ? "text-pink-400" : "text-muted-foreground"}`}>
                          {m.daysUntilBirthday === 0 ? "🎂 Today!" : `in ${m.daysUntilBirthday}d`}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {dob.toLocaleDateString("en-GH", { month: "long", day: "numeric" })} · {m.packageName || "no package"} · {m.phone || "no phone"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {result?.ok && <CheckCircle className="h-3.5 w-3.5 text-primary" />}
                      {result && !result.ok && <span title={result.error}><XCircle className="h-3.5 w-3.5 text-destructive" /></span>}
                      <button
                        onClick={() => setPreviewMember(previewMember?.id === m.id ? null : m)}
                        className={`font-mono text-[9px] uppercase px-1.5 py-0.5 rounded-sm border transition-all ${previewMember?.id === m.id ? "border-pink-400/40 text-pink-400" : "border-border text-muted-foreground"}`}
                      >Preview</button>
                      <button
                        onClick={() => void sendToMember(m)}
                        disabled={sendingId === m.id}
                        className="flex items-center gap-1 px-2 py-1 bg-pink-400/10 border border-pink-400/20 text-pink-400 font-mono text-[10px] rounded-sm hover:bg-pink-400/20 disabled:opacity-40"
                      >
                        {sendingId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                        Send
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
        {previewMember && (
          <div className="border-t border-border px-4 py-3 bg-pink-400/5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-pink-400 mb-1">Preview for {previewMember.name}</div>
            <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">{renderPreview(previewMember)}</div>
          </div>
        )}
      </div>

      {/* Birthday scheduler + template */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div
          className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-primary/5"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="flex items-center gap-3">
            <CalendarClock className="h-4 w-4 text-pink-400" />
            <span className="font-mono text-xs uppercase tracking-wider">Auto-Schedule & Template</span>
            <div className="flex items-center gap-1.5">
              {bdConfig.enabled
                ? <><span className="w-1.5 h-1.5 rounded-full bg-pink-400 animate-pulse" /><span className="font-mono text-[10px] text-pink-400">Active</span></>
                : <><span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" /><span className="font-mono text-[10px] text-muted-foreground">Off</span></>}
              {saving && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
            </div>
          </div>
          <div className="flex items-center gap-3">
            {nextRun && <span className="font-mono text-[10px] text-muted-foreground hidden sm:block">Next: {new Date(nextRun).toLocaleString("en-GH", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>}
            {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          </div>
        </div>

        {expanded && (
          <div className="border-t border-border px-4 py-4 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono text-xs text-foreground">Daily birthday check</div>
                <div className="font-mono text-[10px] text-muted-foreground mt-0.5">Runs every day — sends greetings to members whose birthday is today</div>
              </div>
              <button
                onClick={() => void save({ enabled: !bdConfig.enabled })}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-mono text-xs transition-all ${bdConfig.enabled ? "bg-pink-400/10 text-pink-400 border-pink-400/30" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {bdConfig.enabled ? <><ToggleRight className="h-4 w-4" /> Enabled</> : <><ToggleLeft className="h-4 w-4" /> Disabled</>}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
                <ChannelPills
                  channels={bdConfig.channels}
                  onChange={(c) => void save({ channels: c })}
                  emailEnabled={sysConfig?.email}
                />
              </div>
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send time (daily)</label>
                <div className="flex gap-2">
                  <select value={bdConfig.hour} onChange={(e) => void save({ hour: Number(e.target.value) })}
                    className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-primary">
                    {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}h</option>)}
                  </select>
                  <select value={bdConfig.minute} onChange={(e) => void save({ minute: Number(e.target.value) })}
                    className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-primary">
                    {[0, 15, 30, 45].map((m) => <option key={m} value={m}>:{String(m).padStart(2, "0")}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
              <Input value={bdConfig.subject} onChange={(e) => setBdConfig({ ...bdConfig, subject: e.target.value })}
                onBlur={() => void save({ subject: bdConfig.subject })}
                className="bg-background border-border font-mono text-sm" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message Template</label>
                <span className="font-mono text-[9px] text-muted-foreground">Variables: {"{name}"} {"{package}"} {"{employee_no}"}</span>
              </div>
              <Textarea value={bdConfig.message} onChange={(e) => setBdConfig({ ...bdConfig, message: e.target.value })}
                onBlur={() => void save({ message: bdConfig.message })}
                className="bg-background border-border font-mono text-sm min-h-28 resize-none" />
              <div className="flex items-center gap-3">
                <button onClick={() => setBdConfig({ ...bdConfig, message: DEFAULT_BIRTHDAY_MSG, subject: DEFAULT_BIRTHDAY_SUBJECT })}
                  className="text-[10px] font-mono text-muted-foreground hover:text-primary">Reset to default</button>
                <button
                  onClick={() => setShowBdPreview((v) => !v)}
                  className="ml-auto flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-pink-400 transition-colors"
                >
                  <MessageSquare className="h-3 w-3" />
                  Preview message
                  {showBdPreview ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              </div>
              {showBdPreview && (
                <div className="rounded-sm border border-pink-400/20 bg-pink-400/5 p-3 space-y-1.5">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-pink-400 flex items-center gap-1.5">
                    <MessageSquare className="h-3 w-3" /> Birthday message preview
                    <span className="text-muted-foreground/60 normal-case tracking-normal ml-1">— sample: {BD_SAMPLE.name} · updates live</span>
                  </div>
                  <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-background/60 rounded-sm px-3 py-2.5 border border-border">
                    {bdConfig.message
                      .replace(/\{name\}/gi, BD_SAMPLE.name)
                      .replace(/\{package\}/gi, BD_SAMPLE.packageName)
                      .replace(/\{employee_no\}/gi, BD_SAMPLE.employeeNo)}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 pt-1 border-t border-border">
              <Button onClick={() => void runNow()} disabled={running} variant="outline"
                className="font-mono text-xs uppercase tracking-wider h-9 px-4 border-pink-400/40 text-pink-400 hover:bg-pink-400/10">
                {running ? <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Running…</> : <><Play className="h-3.5 w-3.5 mr-2" />Run Now</>}
              </Button>
              {runResult && (
                <div className="flex items-center gap-3 font-mono text-xs">
                  <span className="text-primary">✓ {runResult.sent} sent</span>
                  {runResult.failed > 0 && <span className="text-destructive">✗ {runResult.failed} failed</span>}
                  {runResult.skipped > 0 && <span className="text-muted-foreground">{runResult.skipped} skipped</span>}
                </div>
              )}
              <div className="ml-auto text-[10px] font-mono text-muted-foreground">
                Last: {bdConfig.lastRun ? new Date(bdConfig.lastRun).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never"}
                {bdConfig.lastRunCount > 0 && ` · ${bdConfig.lastRunCount} sent`}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   SECTION 2: PAYMENT CONFIRMATIONS
   ══════════════════════════════════════════════════════════════════════════ */

const PAY_SAMPLE = {
  name: "Kofi Mensah", package: "Premium", amount: "200.00",
  method: "Mobile Money", ref: "REF-2024001",
  expiry_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" }),
};

const EXPIRY_SAMPLE = {
  name: "Kofi Mensah", packageName: "Premium", daysLeft: 5, employeeNo: "EMP-001",
  expiry_date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" }),
};

function PaymentSection({ config: sysConfig }: { config: Config | null }) {
  const [payConfig, setPayConfig] = useState<PaymentConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showPayPreview, setShowPayPreview] = useState(false);

  useEffect(() => {
    fetch("/api/notifications/payment/config")
      .then((r) => r.json())
      .then((d: { config: PaymentConfig }) => setPayConfig(d.config))
      .catch(() => {});
  }, []);

  async function save(updates: Partial<PaymentConfig>) {
    if (!payConfig) return;
    const updated = { ...payConfig, ...updates };
    setPayConfig(updated);
    setSaving(true);
    try {
      await fetch("/api/notifications/payment/config", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(updated),
      });
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    } catch { /**/ } finally { setSaving(false); }
  }

  if (!payConfig) return <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="border border-border bg-card rounded-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-primary" />
          <span className="font-mono text-xs uppercase tracking-wider">Instant Payment Confirmation</span>
        </div>
        <div className="flex items-center gap-2">
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          {saved && <span className="font-mono text-[10px] text-primary">Saved</span>}
          <button
            onClick={() => void save({ enabled: !payConfig.enabled })}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-mono text-xs transition-all ${payConfig.enabled ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {payConfig.enabled ? <><ToggleRight className="h-4 w-4" /> Enabled</> : <><ToggleLeft className="h-4 w-4" /> Disabled</>}
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="bg-primary/5 border border-primary/20 rounded-sm px-3 py-2 text-[10px] font-mono text-muted-foreground">
          Sent automatically every time a payment is recorded (new member registration or renewal). Email goes via Brevo; WhatsApp goes via Fonnte (free-form — no Meta template needed).
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
          <ChannelPills channels={payConfig.channels} onChange={(c) => void save({ channels: c })} emailEnabled={sysConfig?.email} />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
          <Input value={payConfig.subject} onChange={(e) => setPayConfig({ ...payConfig, subject: e.target.value })}
            onBlur={() => void save({ subject: payConfig.subject })}
            className="bg-background border-border font-mono text-sm" />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">WhatsApp / Message Template</label>
            <span className="font-mono text-[9px] text-muted-foreground">{"{name}"} {"{package}"} {"{amount}"} {"{method}"} {"{ref}"} {"{expiry_date}"}</span>
          </div>
          <Textarea value={payConfig.message} onChange={(e) => setPayConfig({ ...payConfig, message: e.target.value })}
            onBlur={() => void save({ message: payConfig.message })}
            className="bg-background border-border font-mono text-sm min-h-36 resize-none" />
          <div className="flex items-center gap-3">
            <button onClick={() => { setPayConfig({ ...payConfig, message: DEFAULT_PAYMENT_MSG, subject: DEFAULT_PAYMENT_SUBJECT }); void save({ message: DEFAULT_PAYMENT_MSG, subject: DEFAULT_PAYMENT_SUBJECT }); }}
              className="text-[10px] font-mono text-muted-foreground hover:text-primary">Reset to default</button>
            <button
              onClick={() => setShowPayPreview((v) => !v)}
              className="ml-auto flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-primary transition-colors"
            >
              <MessageSquare className="h-3 w-3" />
              Preview message
              {showPayPreview ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          </div>
          {showPayPreview && (
            <div className="rounded-sm border border-primary/20 bg-primary/5 p-3 space-y-1.5">
              <div className="font-mono text-[9px] uppercase tracking-wider text-primary flex items-center gap-1.5">
                <MessageSquare className="h-3 w-3" /> Payment message preview
                <span className="text-muted-foreground/60 normal-case tracking-normal ml-1">— sample values · updates live</span>
              </div>
              <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-background/60 rounded-sm px-3 py-2.5 border border-border">
                {payConfig.message
                  .replace(/\{name\}/gi, PAY_SAMPLE.name)
                  .replace(/\{package\}/gi, PAY_SAMPLE.package)
                  .replace(/\{amount\}/gi, PAY_SAMPLE.amount)
                  .replace(/\{method\}/gi, PAY_SAMPLE.method)
                  .replace(/\{ref\}/gi, PAY_SAMPLE.ref)
                  .replace(/\{expiry_date\}/gi, PAY_SAMPLE.expiry_date)}
              </div>
              <div className="font-mono text-[9px] text-muted-foreground/60">
                Sample: {PAY_SAMPLE.name} · GHS {PAY_SAMPLE.amount} · {PAY_SAMPLE.method} · expires {PAY_SAMPLE.expiry_date}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   SECTION 3: EXPIRY ALERTS
   ══════════════════════════════════════════════════════════════════════════ */

function ExpirySection({ config: sysConfig }: { config: Config | null }) {
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const [tab, setTab] = useState<"expiring" | "expired">("expiring");
  const [members, setMembers] = useState<ExpiringMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(DEFAULT_EXPIRY_MSG);
  const [subject, setSubject] = useState(DEFAULT_EXPIRY_SUBJECT);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [schedule, setSchedule] = useState<ScheduleConfig | null>(null);
  const [nextRun, setNextRun] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<{ sent: number; failed: number; skipped: number } | null>(null);
  const [schedExpanded, setSchedExpanded] = useState(false);
  const [showSchedPreview, setShowSchedPreview] = useState(false);
  const [preview, setPreview] = useState<ExpiringMember | null>(null);
  const [sendingWaId, setSendingWaId] = useState<string | null>(null);
  const [waResults, setWaResults] = useState<Record<string, { ok: boolean; error?: string }>>({});

  function fetchMembers() {
    setLoading(true);
    const url = tab === "expiring" ? `/api/notifications/expiring?days=${days}` : `/api/notifications/expired`;
    fetch(url)
      .then((r) => r.json())
      .then((d: { expiring?: ExpiringMember[]; expired?: ExpiringMember[] }) => {
        setMembers(d.expiring ?? d.expired ?? []); setSelectedIds(new Set()); setResults(null);
      })
      .catch(() => {}).finally(() => setLoading(false));
  }

  function fetchSchedule() {
    fetch("/api/notifications/schedule")
      .then((r) => r.json())
      .then((d: { config: ScheduleConfig; nextRun: string | null }) => { setSchedule(d.config); setNextRun(d.nextRun); })
      .catch(() => {});
  }

  async function saveSchedule(updates: Partial<ScheduleConfig>) {
    if (!schedule) return;
    const updated = { ...schedule, ...updates }; setSchedule(updated); setSaving(true);
    try {
      const r = await fetch("/api/notifications/schedule", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(updated),
      });
      const d = (await r.json()) as { config: ScheduleConfig; nextRun: string | null };
      setSchedule(d.config); setNextRun(d.nextRun);
    } catch { /**/ } finally { setSaving(false); }
  }

  async function runNow() {
    setRunning(true); setRunResult(null);
    try {
      const r = await fetch("/api/notifications/schedule/run-now", { method: "POST", headers: authHeader() });
      const d = (await r.json()) as { sent: number; failed: number; skipped: number };
      setRunResult(d); fetchSchedule();
    } catch { /**/ } finally { setRunning(false); }
  }

  async function sendEmail() {
    if (!selectedIds.size) return;
    setSending(true); setResults(null);
    try {
      const r = await fetch("/api/notifications/send", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ memberIds: Array.from(selectedIds), channels: ["email"], message, subject }),
      });
      const d = (await r.json()) as { results?: SendResult[] };
      setResults(d.results ?? []);
    } catch { setResults([{ memberId: "", name: "", emailError: "Network error" }]); } finally { setSending(false); }
  }

  async function sendWa(m: ExpiringMember) {
    setSendingWaId(m.id);
    try {
      const r = await fetch("/api/notifications/send", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ memberIds: [m.id], channels: ["whatsapp"], message, subject }),
      });
      const d = (await r.json()) as { results: SendResult[] };
      const res = d.results?.[0];
      setWaResults((p) => ({ ...p, [m.id]: { ok: !!res?.waOk, error: res?.waError } }));
    } catch { setWaResults((p) => ({ ...p, [m.id]: { ok: false, error: "Network error" } })); } finally { setSendingWaId(null); }
  }

  useEffect(() => { fetchSchedule(); }, []);
  useEffect(() => { fetchMembers(); }, [tab, days]); // eslint-disable-line react-hooks/exhaustive-deps

  const allSelected = members.length > 0 && selectedIds.size === members.length;
  const toggleAll = () => setSelectedIds(allSelected ? new Set() : new Set(members.map((m) => m.id)));
  const toggle = (id: string) => setSelectedIds((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const renderMsgPreview = (m: ExpiringMember) => {
    const expDate = new Date(m.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" });
    return message.replace(/\{name\}/gi, m.name).replace(/\{package\}/gi, m.packageName || "membership")
      .replace(/\{days\}/gi, String(m.daysLeft)).replace(/\{expiry_date\}/gi, expDate).replace(/\{employee_no\}/gi, m.employeeNo);
  };

  const criticalCount = members.filter((m) => m.daysLeft <= 3).length;
  const urgentCount = members.filter((m) => m.daysLeft > 3 && m.daysLeft <= 7).length;

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="border border-border bg-card rounded-sm p-3 text-center">
          <div className="text-2xl font-display font-bold text-foreground">{members.filter(m => m.daysLeft > 0).length}</div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1">Expiring (next {days}d)</div>
        </div>
        <div className="border border-destructive/20 bg-card rounded-sm p-3 text-center">
          <div className="text-2xl font-display font-bold text-destructive">{criticalCount}</div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1">Critical (≤ 3d)</div>
        </div>
        <div className="border border-amber-400/20 bg-card rounded-sm p-3 text-center">
          <div className="text-2xl font-display font-bold text-amber-400">{urgentCount}</div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1">Urgent (4–7d)</div>
        </div>
      </div>

      {/* Member list + compose */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center gap-3 flex-wrap">
          <div className="flex gap-1">
            {(["expiring", "expired"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1 text-xs font-mono rounded-sm border transition-all ${tab === t ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {t === "expiring" ? "Expiring Soon" : "Already Expired"}
              </button>
            ))}
          </div>
          {tab === "expiring" && (
            <div className="flex items-center gap-1 ml-auto">
              <span className="font-mono text-[10px] text-muted-foreground">Within</span>
              {([7, 14, 30] as const).map((d) => (
                <button key={d} onClick={() => setDays(d)}
                  className={`px-2 py-0.5 text-xs font-mono rounded-sm border transition-all ${days === d ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground"}`}>{d}d</button>
              ))}
            </div>
          )}
          <button onClick={fetchMembers} className="text-muted-foreground hover:text-primary ml-auto">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border">
          {/* Member list */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={members.length === 0} className="accent-primary" />
                <span className="text-xs font-mono text-muted-foreground">{selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select all"}</span>
              </label>
              {selectedIds.size > 0 && <button onClick={() => setSelectedIds(new Set())} className="text-xs font-mono text-muted-foreground hover:text-destructive">Clear</button>}
            </div>
            <ScrollArea className="h-64 border border-border rounded-sm bg-background">
              {loading ? (
                <div className="flex items-center justify-center h-full"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : members.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
                  <Users className="h-8 w-8 text-muted-foreground/20" />
                  <span className="text-xs font-mono text-muted-foreground">No {tab === "expiring" ? `memberships expiring within ${days} days` : "expired memberships"}</span>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {members.map((m) => {
                    const result = results?.find((r) => r.memberId === m.id);
                    const waResult = waResults[m.id];
                    const isSelected = selectedIds.has(m.id);
                    return (
                      <div key={m.id}
                        className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-primary/5 transition-colors ${isSelected ? "bg-primary/5" : ""}`}
                        onClick={() => toggle(m.id)}>
                        <input type="checkbox" checked={isSelected} onChange={() => toggle(m.id)} onClick={(e) => e.stopPropagation()} className="accent-primary flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm text-foreground truncate">{m.name}</span>
                            <span className={`font-mono text-[10px] font-bold flex-shrink-0 ${daysColor(m.daysLeft)}`}>{daysLabel(m.daysLeft)}</span>
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground mt-0.5">{m.packageName || "—"} · {m.email || "no email"}</div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {result?.emailOk && <CheckCircle className="h-3 w-3 text-primary" />}
                          {result?.emailError && <span title={result.emailError}><XCircle className="h-3 w-3 text-destructive" /></span>}
                          {waResult?.ok && <CheckCircle className="h-3 w-3 text-green-400" />}
                          {waResult && !waResult.ok && <span title={waResult.error}><XCircle className="h-3 w-3 text-destructive" /></span>}
                          <button onClick={(e) => { e.stopPropagation(); void sendWa(m); }} disabled={sendingWaId === m.id || !m.phone}
                            title={!m.phone ? "No phone" : "Send WhatsApp"}
                            className="p-1 hover:text-green-400 text-muted-foreground disabled:opacity-30 transition-colors">
                            {sendingWaId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageSquare className="h-3 w-3" />}
                          </button>
                          <button onClick={(e) => { e.stopPropagation(); setPreview(preview?.id === m.id ? null : m); }}
                            className={`font-mono text-[9px] uppercase px-1.5 py-0.5 rounded-sm border transition-all ${preview?.id === m.id ? "border-primary/50 text-primary" : "border-border text-muted-foreground"}`}>
                            Prev
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </div>

          {/* Compose */}
          <div className="p-4 space-y-4">
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)}
                className="bg-background border-border font-mono text-sm" />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message</label>
                <div className="flex gap-1 flex-wrap">
                  {EXPIRY_VARS.map((v) => (
                    <button key={v} onClick={() => setMessage((m) => m + v)}
                      className="font-mono text-[9px] bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 rounded-sm hover:bg-primary/20">{v}</button>
                  ))}
                </div>
              </div>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)}
                className="bg-background border-border font-mono text-sm min-h-36 resize-none" />
            </div>
            {preview && (
              <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 space-y-1">
                <div className="font-mono text-[10px] uppercase tracking-wider text-primary">Preview — {preview.name}</div>
                <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">{renderMsgPreview(preview)}</div>
              </div>
            )}
            <Button onClick={() => void sendEmail()} disabled={!selectedIds.size || sending || !sysConfig?.email}
              className="w-full bg-primary text-black hover:bg-primary/90 font-mono text-xs uppercase tracking-wider rounded-none h-10">
              {sending
                ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Sending to {selectedIds.size}…</>
                : <><Send className="h-4 w-4 mr-2" />Send Email to {selectedIds.size || "—"}</>}
            </Button>
          </div>
        </div>
      </div>

      {/* Auto-schedule */}
      {schedule && (
        <div className="border border-border bg-card rounded-sm overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-primary/5" onClick={() => setSchedExpanded((v) => !v)}>
            <div className="flex items-center gap-3">
              <CalendarClock className="h-4 w-4 text-primary" />
              <span className="font-mono text-xs uppercase tracking-wider">Auto-Schedule</span>
              <div className="flex items-center gap-1.5">
                {schedule.enabled
                  ? <><span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" /><span className="font-mono text-[10px] text-primary">Active</span></>
                  : <><span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" /><span className="font-mono text-[10px] text-muted-foreground">Off</span></>}
                {saving && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
              </div>
            </div>
            <div className="flex items-center gap-3">
              {nextRun && <span className="font-mono text-[10px] text-muted-foreground hidden sm:block">Next: {new Date(nextRun).toLocaleString("en-GH", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>}
              {schedExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            </div>
          </div>
          {schedExpanded && (
            <div className="border-t border-border px-4 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs text-foreground">Daily auto-send</div>
                  <div className="font-mono text-[10px] text-muted-foreground mt-0.5">Sends renewal reminders every day at the configured time</div>
                </div>
                <button onClick={() => void saveSchedule({ enabled: !schedule.enabled })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-mono text-xs transition-all ${schedule.enabled ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground"}`}>
                  {schedule.enabled ? <><ToggleRight className="h-4 w-4" /> Enabled</> : <><ToggleLeft className="h-4 w-4" /> Disabled</>}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
                  <ChannelPills channels={schedule.channels} onChange={(c) => void saveSchedule({ channels: c })} emailEnabled={sysConfig?.email} whatsappEnabled={sysConfig?.whatsappReady} />
                </div>
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send time</label>
                  <div className="flex gap-2">
                    <select value={schedule.hour} onChange={(e) => void saveSchedule({ hour: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm">
                      {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}h</option>)}
                    </select>
                    <select value={schedule.minute} onChange={(e) => void saveSchedule({ minute: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm">
                      {[0, 15, 30, 45].map((m) => <option key={m} value={m}>:{String(m).padStart(2, "0")}</option>)}
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Window</label>
                  <div className="flex gap-1">
                    {([7, 14, 30] as const).map((d) => (
                      <button key={d} onClick={() => void saveSchedule({ days: d })}
                        className={`flex-1 py-1.5 text-xs font-mono rounded-sm border transition-all ${schedule.days === d ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground"}`}>{d}d</button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message Template</label>
                  <span className="font-mono text-[9px] text-muted-foreground">Variables: {"{name}"} {"{package}"} {"{days}"} {"{expiry_date}"} {"{employee_no}"}</span>
                </div>
                <Textarea
                  value={schedule.message}
                  onChange={(e) => setSchedule({ ...schedule, message: e.target.value })}
                  onBlur={() => void saveSchedule({ message: schedule.message })}
                  className="bg-background border-border font-mono text-sm min-h-28 resize-none"
                />
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => void saveSchedule({ message: DEFAULT_EXPIRY_MSG })}
                    className="text-[10px] font-mono text-muted-foreground hover:text-primary"
                  >
                    Reset to default
                  </button>
                  <button
                    onClick={() => setShowSchedPreview((v) => !v)}
                    className="ml-auto flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-primary transition-colors"
                  >
                    <MessageSquare className="h-3 w-3" />
                    Preview message
                    {showSchedPreview ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                </div>
                {showSchedPreview && (
                  <div className="rounded-sm border border-primary/20 bg-primary/5 p-3 space-y-1.5">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <MessageSquare className="h-3 w-3" /> Expiry reminder preview
                      <span className="text-muted-foreground/60 normal-case tracking-normal ml-1">— sample: {EXPIRY_SAMPLE.name} · {EXPIRY_SAMPLE.daysLeft} days left · updates live</span>
                    </div>
                    <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-background/60 rounded-sm px-3 py-2.5 border border-border">
                      {schedule.message
                        .replace(/\{name\}/gi, EXPIRY_SAMPLE.name)
                        .replace(/\{package\}/gi, EXPIRY_SAMPLE.packageName)
                        .replace(/\{days\}/gi, String(EXPIRY_SAMPLE.daysLeft))
                        .replace(/\{expiry_date\}/gi, EXPIRY_SAMPLE.expiry_date)
                        .replace(/\{employee_no\}/gi, EXPIRY_SAMPLE.employeeNo)}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1 border-t border-border">
                <Button onClick={() => void runNow()} disabled={running} variant="outline"
                  className="font-mono text-xs h-9 px-4 border-primary/40 text-primary hover:bg-primary/10">
                  {running ? <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Running…</> : <><Play className="h-3.5 w-3.5 mr-2" />Run Now</>}
                </Button>
                {runResult && (
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="text-primary">✓ {runResult.sent} sent</span>
                    {runResult.failed > 0 && <span className="text-destructive">✗ {runResult.failed} failed</span>}
                  </div>
                )}
                <div className="ml-auto text-[10px] font-mono text-muted-foreground">
                  Last: {schedule.lastRun ? new Date(schedule.lastRun).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never"}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   SECTION 4: REMINDER BLAST
   ══════════════════════════════════════════════════════════════════════════ */

function ReminderSection({ config: sysConfig }: { config: Config | null }) {
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const [members, setMembers] = useState<ExpiringMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(DEFAULT_EXPIRY_MSG);
  const [subject, setSubject] = useState(DEFAULT_EXPIRY_SUBJECT);
  const [channels, setChannels] = useState<("email" | "whatsapp")[]>(["email"]);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);

  function fetchExpiring() {
    setLoading(true);
    fetch(`/api/notifications/expiring?days=${days}`)
      .then((r) => r.json())
      .then((d: { expiring?: ExpiringMember[] }) => { setMembers(d.expiring ?? []); setSelectedIds(new Set()); setResults(null); })
      .catch(() => {}).finally(() => setLoading(false));
  }

  useEffect(() => { fetchExpiring(); }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  const allSelected = members.length > 0 && selectedIds.size === members.length;
  const toggle = (id: string) => setSelectedIds((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  async function handleSend() {
    if (!selectedIds.size) return;
    setSending(true); setResults(null);
    try {
      // WhatsApp renewal reminders use the dedicated Meta template route;
      // email-only sends fall back to the general notifications endpoint.
      const url = channels.includes("whatsapp")
        ? "/api/marketing/send-renewals"
        : "/api/notifications/send";
      const r = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ memberIds: Array.from(selectedIds), channels, message, subject }),
      });
      const d = (await r.json()) as { results?: SendResult[] };
      setResults(d.results ?? []);
    } catch { setResults([{ memberId: "", name: "", emailError: "Network error" }]); } finally { setSending(false); }
  }

  const renderPreview = (m: ExpiringMember) => {
    const expDate = new Date(m.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" });
    return message.replace(/\{name\}/gi, m.name).replace(/\{package\}/gi, m.packageName || "membership")
      .replace(/\{days\}/gi, String(m.daysLeft)).replace(/\{expiry_date\}/gi, expDate).replace(/\{employee_no\}/gi, m.employeeNo);
  };

  return (
    <div className="border border-border bg-card rounded-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-amber-400" />
          <span className="font-mono text-xs uppercase tracking-wider">Manual Reminder Blast</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-muted-foreground">Within</span>
          {([7, 14, 30] as const).map((d) => (
            <button key={d} onClick={() => setDays(d)}
              className={`px-2 py-0.5 text-xs font-mono rounded-sm border transition-all ${days === d ? "bg-amber-400/10 text-amber-400 border-amber-400/30" : "border-border text-muted-foreground"}`}>{d}d</button>
          ))}
          <button onClick={fetchExpiring} className="text-muted-foreground hover:text-primary ml-1">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-border">
        {/* Left: member list */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={allSelected} onChange={() => setSelectedIds(allSelected ? new Set() : new Set(members.map((m) => m.id)))}
                disabled={members.length === 0} className="accent-primary" />
              <span className="text-xs font-mono text-muted-foreground">{selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select all"}</span>
            </label>
            {selectedIds.size > 0 && <button onClick={() => setSelectedIds(new Set())} className="text-xs font-mono text-muted-foreground hover:text-destructive">Clear</button>}
          </div>
          <ScrollArea className="h-64 border border-border rounded-sm bg-background">
            {loading ? (
              <div className="flex items-center justify-center h-full"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : members.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
                <Users className="h-8 w-8 text-muted-foreground/20" />
                <span className="text-xs font-mono text-muted-foreground">No memberships expiring within {days} days</span>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {members.map((m) => {
                  const result = results?.find((r) => r.memberId === m.id);
                  return (
                    <div key={m.id}
                      className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-amber-400/5 ${selectedIds.has(m.id) ? "bg-amber-400/5" : ""}`}
                      onClick={() => toggle(m.id)}>
                      <input type="checkbox" checked={selectedIds.has(m.id)} onChange={() => toggle(m.id)}
                        onClick={(e) => e.stopPropagation()} className="accent-primary flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm text-foreground truncate">{m.name}</span>
                          <span className={`font-mono text-[10px] font-bold flex-shrink-0 ${daysColor(m.daysLeft)}`}>{daysLabel(m.daysLeft)}</span>
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground">{m.packageName || "—"} · {m.phone || "no phone"}</div>
                      </div>
                      {result && (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {result.emailOk && <CheckCircle className="h-3 w-3 text-primary" />}
                          {result.emailError && <span title={result.emailError}><XCircle className="h-3 w-3 text-destructive" /></span>}
                          {result.waOk && <CheckCircle className="h-3 w-3 text-green-400" />}
                          {result.waError && <span title={result.waError}><XCircle className="h-3 w-3 text-destructive" /></span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Right: compose */}
        <div className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
            <ChannelPills channels={channels} onChange={setChannels} emailEnabled={sysConfig?.email} />
          </div>
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Subject (email only)</label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="bg-background border-border font-mono text-sm" />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message</label>
              <div className="flex gap-1 flex-wrap">
                {EXPIRY_VARS.map((v) => (
                  <button key={v} onClick={() => setMessage((m) => m + v)}
                    className="font-mono text-[9px] bg-amber-400/10 text-amber-400 border border-amber-400/20 px-1.5 py-0.5 rounded-sm hover:bg-amber-400/20">{v}</button>
                ))}
              </div>
            </div>
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)}
              className="bg-background border-border font-mono text-sm min-h-36 resize-none" />
          </div>
          {members.find((m) => selectedIds.has(m.id)) && (
            <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">Preview</div>
              <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                {renderPreview(members.find((m) => selectedIds.has(m.id))!)}
              </div>
            </div>
          )}
          <Button onClick={() => void handleSend()} disabled={!selectedIds.size || sending}
            className="w-full bg-amber-400 text-black hover:bg-amber-400/90 font-mono text-xs uppercase tracking-wider rounded-none h-10">
            {sending
              ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Sending…</>
              : <><Send className="h-4 w-4 mr-2" />Send to {selectedIds.size || "—"} member{selectedIds.size !== 1 ? "s" : ""}</>}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   MAIN TAB
   ══════════════════════════════════════════════════════════════════════════ */

type Section = "birthday" | "payment" | "expiry" | "reminder";

const SECTIONS: { id: Section; label: string; iconName: string; color: string }[] = [
  { id: "birthday",  label: "Birthday Alerts",        iconName: "cake",       color: "text-pink-400 border-pink-400/40 bg-pink-400/10" },
  { id: "payment",   label: "Payment Confirmations",  iconName: "credit-card",color: "text-primary border-primary/40 bg-primary/10" },
  { id: "expiry",    label: "Expiry Alerts",           iconName: "clock",      color: "text-destructive border-destructive/40 bg-destructive/10" },
  { id: "reminder",  label: "Reminder Blast",         iconName: "bell",       color: "text-amber-400 border-amber-400/40 bg-amber-400/10" },
];

function SectionIcon({ name, className }: { name: string; className?: string }) {
  if (name === "cake")        return <Cake className={className} />;
  if (name === "credit-card") return <CreditCard className={className} />;
  if (name === "clock")       return <Clock className={className} />;
  if (name === "bell")        return <Bell className={className} />;
  return null;
}

export default function MarketingTab() {
  const [section, setSection] = useState<Section>("expiry");
  const [config, setConfig] = useState<Config | null>(null);
  const [log, setLog] = useState<NotifLog[]>([]);
  const [showLog, setShowLog] = useState(false);

  function fetchConfig() {
    fetch("/api/notifications/config")
      .then((r) => r.json()).then((d: Config) => setConfig(d)).catch(() => {});
  }

  function fetchLog() {
    fetch("/api/notifications/log")
      .then((r) => r.json()).then((d: { log?: NotifLog[] }) => setLog(d.log ?? [])).catch(() => {});
  }

  useEffect(() => { fetchConfig(); fetchLog(); }, []);

  const activeSection = SECTIONS.find((s) => s.id === section)!;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Marketing & Alerts</h2>
          <p className="text-muted-foreground font-mono text-sm">Birthday greetings, payment receipts, expiry alerts & reminders</p>
        </div>
        <button
          onClick={() => { setShowLog((v) => !v); if (!showLog) fetchLog(); }}
          className="flex items-center gap-2 font-mono text-xs text-muted-foreground hover:text-primary border border-border hover:border-primary/40 px-3 py-1.5 rounded-sm transition-all"
        >
          <History className="h-3.5 w-3.5" /> Send Log {log.length > 0 && `(${log.length})`}
        </button>
      </div>

      {/* Channel status */}
      <ConfigBar config={config} onRefresh={fetchConfig} />

      {/* Section nav */}
      <div className="flex gap-2 flex-wrap">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => setSection(s.id)}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-mono rounded-sm border transition-all ${
              section === s.id ? s.color : "border-border text-muted-foreground hover:text-foreground hover:border-border/80"
            }`}
          >
            <SectionIcon name={s.iconName} className="h-4 w-4" />{s.label}
          </button>
        ))}
      </div>

      {/* Active section header */}
      <div className={`flex items-center gap-2 pb-1 border-b border-border`}>
        <span className={activeSection.color.split(" ")[0]}><SectionIcon name={activeSection.iconName} className="h-4 w-4" /></span>
        <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">{activeSection.label}</span>
      </div>

      {/* Section content */}
      {section === "birthday"  && <BirthdaySection config={config} />}
      {section === "payment"   && <PaymentSection  config={config} />}
      {section === "expiry"    && <ExpirySection   config={config} />}
      {section === "reminder"  && <ReminderSection config={config} />}

      {/* Send log */}
      {showLog && (
        <div className="border border-border rounded-sm bg-card">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <History className="h-3 w-3" /> Notification Log
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">{log.length} entries</span>
          </div>
          <ScrollArea className="h-52">
            {log.length === 0 ? (
              <div className="p-6 text-center text-xs font-mono text-muted-foreground">No notifications sent yet</div>
            ) : (
              <div className="divide-y divide-border">
                {log.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-3 px-4 py-2.5">
                    <div className={`w-2 h-2 rounded-full flex-shrink-0 mt-1.5 ${entry.status === "ok" ? "bg-primary" : entry.status === "partial" ? "bg-amber-400" : "bg-destructive"}`} />
                    <div className="flex-1 min-w-0">
                      <span className="font-mono text-xs text-foreground">{entry.memberName}</span>
                      <span className="font-mono text-[10px] text-muted-foreground ml-2">via {entry.channels.join(" + ")}</span>
                      {entry.notificationType && <span className="font-mono text-[9px] text-muted-foreground/60 ml-2">[{entry.notificationType}]</span>}
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground flex-shrink-0">
                      {new Date(entry.sentAt).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <span className={`font-mono text-[9px] uppercase flex-shrink-0 ${entry.status === "ok" ? "text-primary" : entry.status === "partial" ? "text-amber-400" : "text-destructive"}`}>
                      {entry.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      )}
    </div>
  );
}
