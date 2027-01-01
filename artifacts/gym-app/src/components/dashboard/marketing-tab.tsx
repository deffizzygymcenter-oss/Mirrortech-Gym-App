import React, { useState, useEffect, useRef } from "react";
import {
  ARKESEL_UNICODE_SMS_MAX_CHARACTERS,
  isArkeselUnicodeSms,
} from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Mail, MessageSquare, Send, CheckCircle, XCircle, RefreshCw, Users, Clock,
  Settings, ChevronDown, ChevronUp, Loader2, History, CalendarClock, Play,
  ToggleLeft, ToggleRight, AlertTriangle, Cake, CreditCard, Bell, Megaphone,
  Sparkles, PartyPopper, Tag, FileText, ChevronRight,
} from "lucide-react";
import AdminDailySummaryPreview from "./admin-daily-summary-preview";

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
  sms: boolean;            /* Arkesel API configured */
  gymName: string;
}

interface SmsTestResponse {
  smsConfigured: boolean;
  smsOk?: boolean;
  smsError?: string;
  smsMessageId?: string;
  phoneRaw?: string;
  phoneE164?: string;
}

interface SendResult {
  memberId: string; name: string;
  emailOk?: boolean; emailError?: string;
  smsOk?: boolean; smsError?: string;
}

interface NotifLog {
  id: string; memberName: string; channels: string[];
  sentAt: string; status: "ok" | "partial" | "failed";
  notificationType?: string; waError?: string; error?: string;
}

interface ScheduleConfig {
  enabled: boolean; hour: number; minute: number; days: number;
  /** 0=Sun…6=Sat. Empty = every day. */
  daysOfWeek?: number[];
  channels: ("email" | "sms")[]; message: string; subject: string;
  lastRun: string | null; lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

interface BirthdayConfig {
  enabled: boolean; hour: number; minute: number;
  /** 0=Sun…6=Sat. Empty = every day. */
  daysOfWeek?: number[];
  channels: ("email" | "sms")[]; message: string; subject: string;
  lastRun: string | null; lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

interface PromoScheduleConfig {
  enabled: boolean; hour: number; minute: number;
  daysOfWeek: number[];
  channels: ("email" | "sms")[];
  audience: "all" | "active" | "expired";
  subject: string; message: string;
  lastRun: string | null; lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

interface PaymentConfig {
  enabled: boolean; channels: ("email" | "sms")[]; message: string; subject: string;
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

/* ── Days-of-week picker ─────────────────────────────────────────────────── */

const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function DaysOfWeekPicker({
  value,
  onChange,
  accentClass = "bg-primary/10 text-primary border-primary/40",
  showEveryDayHint = true,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  accentClass?: string;
  showEveryDayHint?: boolean;
}) {
  const toggle = (d: number) =>
    onChange(value.includes(d) ? value.filter((v) => v !== d) : [...value, d].sort((a, b) => a - b));
  return (
    <div className="flex gap-1 flex-wrap items-center">
      {DOW_LABELS.map((label, i) => (
        <button key={i} type="button" onClick={() => toggle(i)}
          className={`px-2 py-1 rounded-sm border font-mono text-[10px] transition-all ${
            value.includes(i) ? accentClass : "border-border text-muted-foreground hover:border-border/80 hover:text-foreground"
          }`}>
          {label}
        </button>
      ))}
      {showEveryDayHint && value.length === 0 && (
        <span className="font-mono text-[10px] text-muted-foreground/60 ml-1">every day</span>
      )}
    </div>
  );
}

/* ── Bulk Promo Templates ────────────────────────────────────────────────── */

interface BulkTemplate {
  id: string;
  label: string;
  icon: React.ReactNode;
  subject: string;
  message: string;
}

const BULK_TEMPLATES: BulkTemplate[] = [
  {
    id: "promo",
    label: "Promo Offer",
    icon: <Tag className="h-3.5 w-3.5" />,
    subject: "Exclusive Offer for {name} — {gym_name}",
    message:
`Dear {name},

We hope you are enjoying your fitness journey at {gym_name}.

We are pleased to offer you an exclusive limited-time promotion on membership renewals. As a valued member, you qualify for a special discounted rate when you renew your {package} plan before the offer expires.

Visit the front desk or renew online to take advantage of this offer.

We look forward to continuing to support your fitness goals.

Warm regards,
The {gym_name} Team`,
  },
  {
    id: "event",
    label: "Event Announcement",
    icon: <PartyPopper className="h-3.5 w-3.5" />,
    subject: "Upcoming Event at {gym_name} — You're Invited, {name}!",
    message:
`Dear {name},

We are excited to announce an upcoming event at {gym_name} and would love for you to be a part of it.

Details will be shared at the front desk and on our notice board. Spaces are limited, so we encourage you to register your interest early.

Thank you for being a valued member of our community. We look forward to seeing you there.

Warm regards,
The {gym_name} Team`,
  },
  {
    id: "holiday",
    label: "Holiday Greeting",
    icon: <Sparkles className="h-3.5 w-3.5" />,
    subject: "Warm Wishes from {gym_name} — {name}",
    message:
`Dear {name},

On behalf of the entire team at {gym_name}, we wish you and your loved ones a joyful and restful holiday season.

It has been a pleasure supporting your fitness journey this year. We look forward to continuing to help you achieve your goals in the months ahead.

The gym will be open during the holiday period — details are posted at the front desk.

With warm regards,
The {gym_name} Team`,
  },
  {
    id: "update",
    label: "General Update",
    icon: <FileText className="h-3.5 w-3.5" />,
    subject: "Important Update from {gym_name}",
    message:
`Dear {name},

We would like to bring to your attention an important update regarding {gym_name}.

Please visit the front desk or contact our staff for full details. We value your membership and want to ensure you are always informed.

Thank you for your continued support.

Warm regards,
The {gym_name} Team`,
  },
];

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

function staffGet(url: string): Promise<Response> {
  return fetch(url, { headers: authHeader() }).then((response) => {
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response;
  });
}

/* ── Channel toggle pill ─────────────────────────────────────────────────── */

function ChannelPills({
  channels, onChange, emailEnabled, smsEnabled,
}: {
  channels: ("email" | "sms")[];
  onChange: (c: ("email" | "sms")[]) => void;
  emailEnabled?: boolean;
  smsEnabled?: boolean;
}) {
  const toggle = (ch: "email" | "sms") =>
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
        onClick={() => toggle("sms")}
        disabled={smsEnabled === false}
        title={smsEnabled === false ? "Set ARKESEL_API_KEY in environment secrets to enable SMS" : undefined}
        aria-label="SMS channel"
        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-sm border transition-all disabled:opacity-30 ${channels.includes("sms") ? "bg-amber-500/10 text-amber-400 border-amber-500/30" : "border-border text-muted-foreground hover:text-foreground"}`}
      >
        <MessageSquare className="h-3 w-3" /> SMS
      </button>
    </div>
  );
}

/* ── Config Status Bar ───────────────────────────────────────────────────── */

function ConfigBar({ config, onRefresh }: { config: Config | null; onRefresh: () => void }) {
  const [showSetup, setShowSetup] = useState(false);
  const [gymName, setGymName] = useState("");
  const [smsSenderId, setSmsSenderId] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [smsTestPhone, setSmsTestPhone] = useState("");
  const [smsTesting, setSmsTesting] = useState(false);
  const [smsTestResult, setSmsTestResult] = useState<SmsTestResponse | null>(null);
  const [smsTestError, setSmsTestError] = useState<string | null>(null);

  // Seed local state whenever config loads/refreshes
  useEffect(() => {
    if (!config) return;
    setGymName(config.gymName ?? "");
    fetch("/api/settings", { headers: authHeader() })
      .then((r) => r.json())
      .then((d: { smsSenderId?: string }) => setSmsSenderId(d.smsSenderId ?? ""))
      .catch(() => {});
  }, [config]);

  if (!config) return null;

  async function saveNotifSettings() {
    setSaving(true);
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ gymName, smsSenderId }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      onRefresh();
    } catch { /**/ } finally { setSaving(false); }
  }

  async function sendTestSms() {
    const phone = smsTestPhone.trim();
    if (!phone) {
      setSmsTestError("Enter a phone number.");
      setSmsTestResult(null);
      return;
    }

    setSmsTesting(true);
    setSmsTestError(null);
    setSmsTestResult(null);
    try {
      const response = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ phone }),
      });
      const data = await response.json() as SmsTestResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || `SMS test failed (${response.status})`);
      }
      setSmsTestResult(data);
    } catch (error) {
      setSmsTestError(error instanceof Error ? error.message : "SMS test failed.");
    } finally {
      setSmsTesting(false);
    }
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
            <span className={`w-2 h-2 rounded-full ${config.sms ? "bg-amber-400" : "bg-muted-foreground"}`} />
            <span className={`font-mono text-[10px] ${config.sms ? "text-amber-400" : "text-muted-foreground"}`}>
              SMS — {config.sms ? "Arkesel ✓" : "not configured"}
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
                  className="bg-background border-border font-mono text-xs h-8"
                />
                <div className="font-mono text-[9px] text-muted-foreground/60">Shown in SMS messages sent to members</div>
              </div>
              <div className="space-y-1">
                <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Arkesel Sender ID</label>
                <Input
                  value={smsSenderId}
                  onChange={(e) => setSmsSenderId(e.target.value)}
                  placeholder="e.g. Deffizzy (max 11 chars)"
                  className="bg-background border-border font-mono text-xs h-8"
                  maxLength={11}
                />
                <div className="font-mono text-[9px] text-muted-foreground/60">Shown as the sender name on SMS messages — must be registered with Arkesel. Leave blank to use "Arkesel".</div>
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
            </div>
          </div>

          <div className="border border-border rounded-sm p-3 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-foreground font-bold">
              Test SMS delivery
            </div>
            <p className="font-mono text-[9px] text-muted-foreground">
              Sends one real SMS to this number. It does not send to members.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                type="tel"
                value={smsTestPhone}
                onChange={(e) => {
                  setSmsTestPhone(e.target.value);
                  setSmsTestResult(null);
                  setSmsTestError(null);
                }}
                aria-label="Test SMS phone number"
                placeholder="0241234567"
                className="bg-background border-border font-mono text-xs h-8"
              />
              <Button
                onClick={() => void sendTestSms()}
                disabled={smsTesting || !smsTestPhone.trim() || (smsTestResult?.smsOk === true && smsTestResult.phoneRaw === smsTestPhone.trim())}
                variant="outline"
                className="font-mono text-[10px] uppercase tracking-wider h-8 border-amber-400/40 text-amber-400 hover:bg-amber-400/10 whitespace-nowrap"
              >
                {smsTesting
                  ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Sending…</>
                  : <><MessageSquare className="h-3 w-3 mr-1.5" />Send test SMS</>}
              </Button>
            </div>
            {smsTestResult && (
              <div role="status" aria-live="polite" className={`font-mono text-[10px] ${smsTestResult.smsOk ? "text-primary" : "text-destructive"}`}>
                {!smsTestResult.smsConfigured
                  ? "SMS is not configured on the API service. Add ARKESEL_API_KEY in Render."
                  : smsTestResult.smsOk
                    ? `Arkesel accepted the SMS to ${smsTestResult.phoneE164 || smsTestPhone}. Confirm that it arrived.`
                    : `SMS test failed: ${smsTestResult.smsError || "No provider error was returned."}`}
              </div>
            )}
            {smsTestError && (
              <div role="alert" className="font-mono text-[10px] text-destructive">
                SMS test could not run: {smsTestError}
              </div>
            )}
          </div>

          {/* ── Channel setup docs ── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[10px] font-mono text-muted-foreground pt-3 border-t border-border">
            <div className="space-y-1">
              <div className="text-foreground font-bold mb-1">Email (Brevo API)</div>
              {[
                "BREVO_API_KEY → Brevo API key (starts with xkeysib-)",
                "SMTP_FROM → verified sender email (optional)",
                "SMTP_FROM_NAME → sender display name (optional)",
              ].map((s) => <div key={s}>{s}</div>)}
            </div>
            <div className="space-y-1">
              <div className="text-amber-400 font-bold mb-1">SMS — Arkesel</div>
              <div><span className="text-foreground">ARKESEL_API_KEY</span> → Arkesel API key</div>
              <div className="text-muted-foreground/70 mt-1">Get your API key from the Arkesel dashboard at arkesel.com</div>
              <div className="mt-1">Sender ID above must be registered &amp; approved by Arkesel before it appears on messages.</div>
              <div className="text-muted-foreground/60 mt-1">Numbers are auto-formatted: 0241234567 → 233241234567</div>
            </div>
            <div className="sm:col-span-2 border-t border-border pt-2">
              Add these variables to the <span className="text-foreground">Render API service</span> environment, not Vercel or Replit.
              Leave <span className="text-foreground">OUTBOUND_MESSAGES_ENABLED</span> unset or set it to anything except <span className="text-foreground">false</span>.
              Restart the API service after changing its environment.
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
    staffGet("/api/notifications/birthday/schedule")
      .then((r) => r.json())
      .then((d: { config: BirthdayConfig; nextRun: string | null }) => { setBdConfig(d.config); setNextRun(d.nextRun); })
      .catch(() => {});
  }

  function fetchBirthdays() {
    setLoadingBd(true);
    staffGet("/api/notifications/birthdays?days=30")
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
      setSendResults((prev) => ({ ...prev, [m.id]: { ok: !!(res?.emailOk || res?.smsOk), error: res?.emailError || res?.smsError } }));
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
                  smsEnabled={sysConfig?.sms}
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

            {/* Days of week */}
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send on (empty = every day)</label>
              <DaysOfWeekPicker
                value={bdConfig.daysOfWeek ?? []}
                onChange={(v) => void save({ daysOfWeek: v })}
                accentClass="bg-pink-400/10 text-pink-400 border-pink-400/40"
              />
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
    staffGet("/api/notifications/payment/config")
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
          Sent automatically every time a payment is recorded (new member registration or renewal). Email goes via Brevo SMTP; SMS goes via Arkesel (Ghana).
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
          <ChannelPills channels={payConfig.channels} onChange={(c) => void save({ channels: c })} emailEnabled={sysConfig?.email} smsEnabled={sysConfig?.sms} />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
          <Input value={payConfig.subject} onChange={(e) => setPayConfig({ ...payConfig, subject: e.target.value })}
            onBlur={() => void save({ subject: payConfig.subject })}
            className="bg-background border-border font-mono text-sm" />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">SMS / Email Message Template</label>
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
  const [loadError, setLoadError] = useState<string | null>(null);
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
  const [sendingSmsId, setSendingSmsId] = useState<string | null>(null);
  const [smsResults, setSmsResults] = useState<Record<string, { ok: boolean; error?: string }>>({}); 
  const scheduleInitialized = React.useRef(false);

  function fetchMembers() {
    setLoading(true);
    setLoadError(null);
    const url = tab === "expiring" ? `/api/notifications/expiring?days=${days}` : `/api/notifications/expired`;
    staffGet(url)
      .then((r) => r.json())
      .then((d: { expiring?: ExpiringMember[]; expired?: ExpiringMember[] }) => {
        setMembers(d.expiring ?? d.expired ?? []); setSelectedIds(new Set()); setResults(null);
      })
      .catch((error) => {
        setMembers([]);
        setLoadError(error instanceof Error ? error.message : "Unknown request error");
      })
      .finally(() => setLoading(false));
  }

  function fetchSchedule() {
    staffGet("/api/notifications/schedule")
      .then((r) => r.json())
      .then((d: { config: ScheduleConfig; nextRun: string | null }) => {
        setSchedule(d.config);
        setNextRun(d.nextRun);
        // Seed compose panel from saved template (once only)
        if (!scheduleInitialized.current) {
          scheduleInitialized.current = true;
          if (d.config.message) setMessage(d.config.message);
          if (d.config.subject) setSubject(d.config.subject);
        }
      })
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

  async function sendSms(m: ExpiringMember) {
    setSendingSmsId(m.id);
    try {
      const r = await fetch("/api/notifications/send", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ memberIds: [m.id], channels: ["sms"], message, subject }),
      });
      const d = (await r.json()) as { results: SendResult[] };
      const res = d.results?.[0];
      setSmsResults((p) => ({ ...p, [m.id]: { ok: !!res?.smsOk, error: res?.smsError } }));
    } catch { setSmsResults((p) => ({ ...p, [m.id]: { ok: false, error: "Network error" } })); } finally { setSendingSmsId(null); }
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
              ) : loadError ? (
                <div role="alert" className="flex flex-col items-center justify-center h-full gap-2 p-6 text-center">
                  <span className="text-xs font-mono text-destructive">Could not load memberships ({loadError}). Refresh and try again.</span>
                </div>
              ) : members.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
                  <Users className="h-8 w-8 text-muted-foreground/20" />
                  <span className="text-xs font-mono text-muted-foreground">No {tab === "expiring" ? `memberships expiring within ${days} days` : "expired memberships"}</span>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {members.map((m) => {
                    const result = results?.find((r) => r.memberId === m.id);
                    const smsResult = smsResults[m.id];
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
                          {smsResult?.ok && <CheckCircle className="h-3 w-3 text-amber-400" />}
                          {smsResult && !smsResult.ok && <span title={smsResult.error}><XCircle className="h-3 w-3 text-destructive" /></span>}
                          <button onClick={(e) => { e.stopPropagation(); void sendSms(m); }} disabled={sendingSmsId === m.id || !m.phone}
                            title={!m.phone ? "No phone" : "Send SMS"}
                            className="p-1 hover:text-amber-400 text-muted-foreground disabled:opacity-30 transition-colors">
                            {sendingSmsId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageSquare className="h-3 w-3" />}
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
                onBlur={() => { if (schedule) void saveSchedule({ message, subject }); }}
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
                onBlur={() => { if (schedule) void saveSchedule({ message, subject }); }}
                className="bg-background border-border font-mono text-sm min-h-36 resize-none" />
              <div className="flex items-center gap-3">
                <button onClick={() => { setMessage(DEFAULT_EXPIRY_MSG); setSubject(DEFAULT_EXPIRY_SUBJECT); if (schedule) void saveSchedule({ message: DEFAULT_EXPIRY_MSG, subject: DEFAULT_EXPIRY_SUBJECT }); }}
                  className="text-[10px] font-mono text-muted-foreground hover:text-primary">Reset to default</button>
              </div>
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
                  <ChannelPills channels={schedule.channels} onChange={(c) => void saveSchedule({ channels: c })} emailEnabled={sysConfig?.email} smsEnabled={sysConfig?.sms} />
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
              {/* Days of week */}
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send on (empty = every day)</label>
                <DaysOfWeekPicker
                  value={schedule.daysOfWeek ?? []}
                  onChange={(v) => void saveSchedule({ daysOfWeek: v })}
                />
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
  const [channels, setChannels] = useState<("email" | "sms")[]>(["email", "sms"]);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const scheduleInitialized = React.useRef(false);

  // Load saved template from schedule config on mount
  useEffect(() => {
    staffGet("/api/notifications/schedule")
      .then((r) => r.json())
      .then((d: { config: ScheduleConfig }) => {
        if (!scheduleInitialized.current) {
          scheduleInitialized.current = true;
          if (d.config.message) setMessage(d.config.message);
          if (d.config.subject) setSubject(d.config.subject);
          if (d.config.channels?.length) setChannels(d.config.channels);
        }
      })
      .catch(() => {});
  }, []);

  async function saveTemplate(updates: { message?: string; subject?: string; channels?: ("email" | "sms")[] }) {
    setSaving(true);
    try {
      // Fetch current config, merge updates, push back
      const r = await staffGet("/api/notifications/schedule");
      const d = (await r.json()) as { config: ScheduleConfig };
      const merged = { ...d.config, ...updates };
      await fetch("/api/notifications/schedule", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(merged),
      });
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    } catch { /**/ } finally { setSaving(false); }
  }

  function fetchExpiring() {
    setLoading(true);
    staffGet(`/api/notifications/expiring?days=${days}`)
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
      const r = await fetch("/api/notifications/send", {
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

  const firstSelected = members.find((m) => selectedIds.has(m.id));

  return (
    <div className="space-y-4">
      {/* Template editor */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <span className="font-mono text-xs uppercase tracking-wider">Message Template</span>
          </div>
          <div className="flex items-center gap-2">
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            {saved && <span className="font-mono text-[10px] text-primary">Saved ✓</span>}
          </div>
        </div>
        <div className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
            <ChannelPills
              channels={channels}
              onChange={(c) => { setChannels(c); void saveTemplate({ channels: c }); }}
              emailEnabled={sysConfig?.email}
              smsEnabled={sysConfig?.sms}
            />
          </div>
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)}
              onBlur={() => void saveTemplate({ subject, message })}
              className="bg-background border-border font-mono text-sm" />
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
              onBlur={() => void saveTemplate({ subject, message })}
              className="bg-background border-border font-mono text-sm min-h-36 resize-none" />
            <div className="flex items-center gap-3">
              <button
                onClick={() => { setMessage(DEFAULT_EXPIRY_MSG); setSubject(DEFAULT_EXPIRY_SUBJECT); void saveTemplate({ message: DEFAULT_EXPIRY_MSG, subject: DEFAULT_EXPIRY_SUBJECT }); }}
                className="text-[10px] font-mono text-muted-foreground hover:text-primary"
              >Reset to default</button>
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="ml-auto flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-amber-400 transition-colors"
              >
                <MessageSquare className="h-3 w-3" />
                Preview message
                {showPreview ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
            {showPreview && (
              <div className="rounded-sm border border-amber-400/20 bg-amber-400/5 p-3 space-y-1.5">
                <div className="font-mono text-[9px] uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <MessageSquare className="h-3 w-3" /> Reminder preview
                  <span className="text-muted-foreground/60 normal-case tracking-normal ml-1">— sample: {EXPIRY_SAMPLE.name} · {EXPIRY_SAMPLE.daysLeft} days left · updates live</span>
                </div>
                <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-background/60 rounded-sm px-3 py-2.5 border border-border">
                  {message
                    .replace(/\{name\}/gi, EXPIRY_SAMPLE.name)
                    .replace(/\{package\}/gi, EXPIRY_SAMPLE.packageName)
                    .replace(/\{days\}/gi, String(EXPIRY_SAMPLE.daysLeft))
                    .replace(/\{expiry_date\}/gi, EXPIRY_SAMPLE.expiry_date)
                    .replace(/\{employee_no\}/gi, EXPIRY_SAMPLE.employeeNo)}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Blast panel */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-amber-400" />
            <span className="font-mono text-xs uppercase tracking-wider">Send Blast</span>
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

        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={allSelected} onChange={() => setSelectedIds(allSelected ? new Set() : new Set(members.map((m) => m.id)))}
                disabled={members.length === 0} className="accent-primary" />
              <span className="text-xs font-mono text-muted-foreground">{selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select all"}</span>
            </label>
            {selectedIds.size > 0 && <button onClick={() => setSelectedIds(new Set())} className="text-xs font-mono text-muted-foreground hover:text-destructive">Clear</button>}
          </div>
          <ScrollArea className="h-56 border border-border rounded-sm bg-background">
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
                          {result.smsOk && <CheckCircle className="h-3 w-3 text-amber-400" />}
                          {result.smsError && <span title={result.smsError}><XCircle className="h-3 w-3 text-destructive" /></span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
          {firstSelected && (
            <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-3 space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">Preview — {firstSelected.name}</div>
              <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">{renderPreview(firstSelected)}</div>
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
   BULK PROMO SECTION
   ══════════════════════════════════════════════════════════════════════════ */

type BulkAudience = "active" | "all" | "expired";

interface BulkResult {
  memberId: string; name: string;
  emailOk?: boolean; emailError?: string;
  smsOk?: boolean; smsError?: string;
}

function BulkPromoSection({
  config,
  templateId, setTemplateId,
  subject, setSubject,
  message, setMessage,
  channels, setChannels,
  audience, setAudience,
}: {
  config: Config | null;
  templateId: string; setTemplateId: (v: string) => void;
  subject: string; setSubject: (v: string) => void;
  message: string; setMessage: (v: string) => void;
  channels: ("email" | "sms")[]; setChannels: (v: ("email" | "sms")[]) => void;
  audience: BulkAudience; setAudience: (v: BulkAudience) => void;
}) {
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [memberCountError, setMemberCountError] = useState<string | null>(null);
  const [sending, setSending]         = useState(false);
  const [results, setResults]         = useState<BulkResult[] | null>(null);
  const [error, setError]             = useState<string | null>(null);
  const [confirming, setConfirming]   = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Promo schedule state
  const [promoSchedule, setPromoSchedule]   = useState<PromoScheduleConfig | null>(null);
  const [schedExpanded, setSchedExpanded]   = useState(false);
  const [schedSaving, setSchedSaving]       = useState(false);
  const [schedNextRun, setSchedNextRun]     = useState<string | null>(null);
  const [schedRunning, setSchedRunning]     = useState(false);
  const [schedRunResult, setSchedRunResult] = useState<{ sent: number; failed: number } | null>(null);

  function fetchPromoSchedule() {
    staffGet("/api/marketing/promo-schedule")
      .then((r) => r.json())
      .then((d: { config: PromoScheduleConfig; nextRun: string | null }) => {
        setPromoSchedule(d.config);
        setSchedNextRun(d.nextRun);
        // Restore compose panel from last-saved config so edits survive page refreshes
        if (d.config.subject) setSubject(d.config.subject);
        if (d.config.message) setMessage(d.config.message);
      })
      .catch(() => {});
  }

  async function savePromoSchedule(updates: Partial<PromoScheduleConfig>) {
    if (!promoSchedule) return;
    const updated = { ...promoSchedule, ...updates };
    setPromoSchedule(updated);
    setSchedSaving(true);
    try {
      const r = await fetch("/api/marketing/promo-schedule", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(updated),
      });
      const d = (await r.json()) as { config: PromoScheduleConfig; nextRun: string | null };
      setPromoSchedule(d.config); setSchedNextRun(d.nextRun);
    } catch { /**/ } finally { setSchedSaving(false); }
  }

  async function runPromoNow() {
    setSchedRunning(true); setSchedRunResult(null);
    try {
      const r = await fetch("/api/marketing/promo-schedule/run-now", { method: "POST", headers: authHeader() });
      const d = (await r.json()) as { sent: number; failed: number; skipped: number };
      setSchedRunResult({ sent: d.sent, failed: d.failed }); fetchPromoSchedule();
    } catch { /**/ } finally { setSchedRunning(false); }
  }

  useEffect(() => { fetchPromoSchedule(); }, []);

  // Fetch audience count whenever audience filter changes
  useEffect(() => {
    setMemberCount(null);
    setMemberCountError(null);
    staffGet("/api/members/summary")
      .then((r) => r.json())
      .then((data: { members?: { endDate?: string | null }[]; total?: number }) => {
        const list = data.members ?? [];
        const today = new Date().toISOString().slice(0, 10);
        const filtered = list.filter((m) => {
          if (audience === "active")  return m.endDate ? m.endDate >= today : true;
          if (audience === "expired") return m.endDate ? m.endDate < today : false;
          return true;
        });
        setMemberCount(audience === "all" ? data.total ?? list.length : filtered.length);
      })
      .catch((requestError) => {
        setMemberCount(null);
        setMemberCountError(requestError instanceof Error ? requestError.message : "Unknown request error");
      });
  }, [audience]);

  function applyTemplate(id: string) {
    const tpl = BULK_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    // If the same template is already active don't overwrite the user's edits —
    // only reset subject+message when switching to a *different* template.
    if (id !== templateId) {
      setSubject(tpl.subject);
      setMessage(tpl.message);
    }
    setTemplateId(id);
  }

  function insertToken(token: string) {
    const ta = textareaRef.current;
    if (!ta) { setMessage(message + token); return; }
    const start = ta.selectionStart ?? message.length;
    const end   = ta.selectionEnd   ?? message.length;
    const next  = message.slice(0, start) + token + message.slice(end);
    setMessage(next);
    setTimeout(() => {
      ta.focus();
      const pos = start + token.length;
      ta.setSelectionRange(pos, pos);
    }, 0);
  }

  function toggleChannel(ch: "email" | "sms") {
    setChannels(channels.includes(ch) ? channels.filter((c) => c !== ch) : [...channels, ch]);
  }

  // Sample preview — render tokens with placeholder values
  const SAMPLE = {
    "{name}": "Kwame Mensah",
    "{gym_name}": config?.gymName || "Deffizzy Gym",
    "{package}": "Monthly Premium",
    "{employee_no}": "EMP-001",
  };
  const preview = (tpl: string) =>
    Object.entries(SAMPLE).reduce(
      (s, [k, v]) => s.replace(new RegExp(k.replace(/[{}]/g, "\\$&"), "gi"), v),
      tpl,
    );
  const sampleSmsLength = preview(message).trim().length;
  const sampleSmsIsUnicode = isArkeselUnicodeSms(preview(message).trim());
  const sampleSmsTooLong = channels.includes("sms") &&
    sampleSmsIsUnicode &&
    sampleSmsLength > ARKESEL_UNICODE_SMS_MAX_CHARACTERS;

  async function handleSend() {
    if (!channels.length) { setError("Select at least one channel."); return; }
    if (!message.trim())  { setError("Message body is required."); return; }
    if (sampleSmsTooLong) {
      setError(`The sample SMS is ${sampleSmsLength} characters. Shorten it to ${ARKESEL_UNICODE_SMS_MAX_CHARACTERS} or fewer before sending.`);
      return;
    }
    if (memberCount === null || memberCount === 0) {
      setError(memberCountError
        ? `Could not verify the audience size (${memberCountError}). Refresh before sending.`
        : "There are no verified recipients. Refresh the audience count before sending.");
      return;
    }
    setConfirming(false);
    setSending(true);
    setError(null);
    setResults(null);
    try {
      const res = await fetch("/api/marketing/send-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ subject, message, channels, audience }),
      });
      const responseText = await res.text();
      let data: { results?: BulkResult[]; error?: string };
      try {
        data = JSON.parse(responseText) as { results?: BulkResult[]; error?: string };
      } catch {
        const detail = responseText.trim().slice(0, 160);
        throw new Error(
          `Bulk send returned a non-JSON response (${res.status})${detail ? `: ${detail}` : ""}. Check Send Log before retrying.`,
        );
      }
      if (!res.ok) throw new Error(data.error || "Send failed");
      setResults(data.results ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Send failed");
    } finally {
      setSending(false);
    }
  }

  const okCount   = results?.filter((r) =>
    channels.every((ch) => ch === "sms" ? r.smsOk : r.emailOk)).length ?? 0;
  const failCount = results ? results.length - okCount : 0;

  const AUDIENCE_OPTS: { id: BulkAudience; label: string }[] = [
    { id: "active",  label: "Active members" },
    { id: "all",     label: "All members" },
    { id: "expired", label: "Expired only" },
  ];

  return (
    <div className="space-y-6">

      {/* Template picker */}
      <div className="space-y-2">
        <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          Message Template
        </label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {BULK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => applyTemplate(tpl.id)}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-sm border text-left transition-all ${
                templateId === tpl.id
                  ? "bg-primary/10 border-primary/50 text-primary"
                  : "border-border text-muted-foreground hover:border-border/80 hover:text-foreground"
              }`}
            >
              <span className={templateId === tpl.id ? "text-primary" : "text-muted-foreground"}>
                {tpl.icon}
              </span>
              <span className="font-mono text-xs font-bold">{tpl.label}</span>
            </button>
          ))}
        </div>
        <p className="text-[10px] font-mono text-muted-foreground">
          Templates are formal starting points — edit the subject and body freely.
        </p>
      </div>

      {/* Compose */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Left — editor */}
        <div className="space-y-4">
          {/* Subject */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Mail className="h-3 w-3" /> Email Subject
            </label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              onBlur={() => void savePromoSchedule({ subject })}
              placeholder="Subject line…"
              className="bg-background border-border font-mono text-sm focus-visible:border-primary"
            />
          </div>

          {/* Message body */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="h-3 w-3" /> Message Body
            </label>
            <Textarea
              ref={textareaRef}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onBlur={() => void savePromoSchedule({ message })}
              rows={12}
              placeholder="Write your message here…"
              className="bg-background border-border font-mono text-sm focus-visible:border-primary resize-none"
            />
            {channels.includes("sms") && (
              <p className={`text-[10px] font-mono ${sampleSmsTooLong ? "text-destructive" : "text-muted-foreground"}`}>
                {sampleSmsIsUnicode
                  ? `Unicode sample: ${sampleSmsLength}/${ARKESEL_UNICODE_SMS_MAX_CHARACTERS} characters.`
                  : `GSM sample: ${sampleSmsLength} characters.`}
                {sampleSmsTooLong
                  ? " Shorten it before sending."
                  : " Personalized names and package names may increase the final length."}
              </p>
            )}
            {/* Token pills */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <span className="text-[10px] font-mono text-muted-foreground self-center">Insert:</span>
              {["{name}", "{gym_name}", "{package}", "{employee_no}"].map((tok) => (
                <button
                  key={tok}
                  onClick={() => insertToken(tok)}
                  className="px-2 py-0.5 rounded-sm border border-primary/30 bg-primary/5 text-primary font-mono text-[10px] hover:bg-primary/10 transition-colors"
                >
                  {tok}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right — settings + preview */}
        <div className="space-y-4">
          {/* Channels */}
          <div className="space-y-2">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Send Via
            </label>
            <div className="flex gap-2">
              {(["sms", "email"] as const).map((ch) => {
                const on = channels.includes(ch);
                const disabled = ch === "sms" ? !config?.sms : !config?.email;
                return (
                  <button
                    key={ch}
                    onClick={() => !disabled && toggleChannel(ch)}
                    title={disabled ? `${ch === "sms" ? "SMS" : "Email"} not configured` : undefined}
                    className={`flex items-center gap-2 px-3 py-2 rounded-sm border font-mono text-xs transition-all ${
                      disabled
                        ? "border-border/40 text-muted-foreground/40 cursor-not-allowed"
                        : on
                        ? "bg-primary/10 border-primary/50 text-primary"
                        : "border-border text-muted-foreground hover:border-border/80"
                    }`}
                  >
                    {ch === "sms" ? <MessageSquare className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                    {ch === "sms" ? "SMS" : "Email"}
                    {disabled && <AlertTriangle className="h-3 w-3 text-amber-400 ml-1" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Audience */}
          <div className="space-y-2">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Audience
            </label>
            <div className="flex gap-2 flex-wrap">
              {AUDIENCE_OPTS.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => setAudience(id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-sm border font-mono text-xs transition-all ${
                    audience === id
                      ? "bg-primary/10 border-primary/50 text-primary"
                      : "border-border text-muted-foreground hover:border-border/80"
                  }`}
                >
                  <Users className="h-3.5 w-3.5" /> {label}
                  {audience === id && memberCount !== null && (
                    <span className="ml-1 bg-primary/20 text-primary rounded px-1">{memberCount}</span>
                  )}
                </button>
              ))}
            </div>
            {memberCountError ? (
              <p role="alert" className="text-[10px] font-mono text-destructive">
                Could not load audience count: {memberCountError}. Refresh and try again.
              </p>
            ) : memberCount !== null && (
              <p className="text-[10px] font-mono text-muted-foreground">
                {memberCount} member{memberCount !== 1 ? "s" : ""} will receive this message
              </p>
            )}
          </div>

          {/* Live preview */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Preview (sample member)
            </label>
            <div className="border border-border rounded-sm bg-card/50 p-4 space-y-2">
              <div className="font-mono text-[10px] text-muted-foreground">
                Subject: <span className="text-foreground">{preview(subject) || "—"}</span>
              </div>
              <div className="border-t border-border/50 pt-2">
                <pre className="font-mono text-[11px] text-muted-foreground whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                  {preview(message) || "Start typing your message…"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Auto-Schedule panel */}
      {promoSchedule && (
        <div className="border border-border bg-card rounded-sm overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-violet-400/5" onClick={() => setSchedExpanded((v) => !v)}>
            <div className="flex items-center gap-3">
              <CalendarClock className="h-4 w-4 text-violet-400" />
              <span className="font-mono text-xs uppercase tracking-wider">Auto-Schedule</span>
              <div className="flex items-center gap-1.5">
                {promoSchedule.enabled
                  ? <><span className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" /><span className="font-mono text-[10px] text-violet-400">Active</span></>
                  : <><span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" /><span className="font-mono text-[10px] text-muted-foreground">Off</span></>}
                {schedSaving && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
              </div>
            </div>
            <div className="flex items-center gap-3">
              {schedNextRun && <span className="font-mono text-[10px] text-muted-foreground hidden sm:block">Next: {new Date(schedNextRun).toLocaleString("en-GH", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>}
              {schedExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            </div>
          </div>
          {schedExpanded && (
            <div className="border-t border-border px-4 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs text-foreground">Scheduled broadcast</div>
                  <div className="font-mono text-[10px] text-muted-foreground mt-0.5">Uses the subject &amp; message composed above. Saves automatically as you type.</div>
                </div>
                <button
                  onClick={() => void savePromoSchedule({ enabled: !promoSchedule.enabled })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-mono text-xs transition-all ${promoSchedule.enabled ? "bg-violet-400/10 text-violet-400 border-violet-400/30" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {promoSchedule.enabled ? <><ToggleRight className="h-4 w-4" /> Enabled</> : <><ToggleLeft className="h-4 w-4" /> Disabled</>}
                </button>
              </div>

              {/* Days of week */}
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send on these days</label>
                <DaysOfWeekPicker
                  value={promoSchedule.daysOfWeek}
                  onChange={(v) => void savePromoSchedule({ daysOfWeek: v })}
                  accentClass="bg-violet-400/10 text-violet-400 border-violet-400/40"
                  showEveryDayHint={false}
                />
                {promoSchedule.daysOfWeek.length === 0 && (
                  <p className="font-mono text-[10px] text-amber-400">Select at least one day — scheduled sends won't fire until a day is chosen.</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Channels */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
                  <ChannelPills channels={promoSchedule.channels} onChange={(c) => void savePromoSchedule({ channels: c })} emailEnabled={config?.email} smsEnabled={config?.sms} />
                </div>
                {/* Time */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send time</label>
                  <div className="flex gap-2">
                    <select value={promoSchedule.hour} onChange={(e) => void savePromoSchedule({ hour: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm">
                      {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}h</option>)}
                    </select>
                    <select value={promoSchedule.minute} onChange={(e) => void savePromoSchedule({ minute: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm">
                      {[0, 15, 30, 45].map((m) => <option key={m} value={m}>:{String(m).padStart(2, "0")}</option>)}
                    </select>
                  </div>
                </div>
                {/* Audience */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Audience</label>
                  <div className="flex flex-col gap-1">
                    {(["active", "all", "expired"] as const).map((a) => (
                      <button key={a} onClick={() => void savePromoSchedule({ audience: a })}
                        className={`px-2 py-1 rounded-sm border font-mono text-[10px] text-left transition-all ${promoSchedule.audience === a ? "bg-violet-400/10 text-violet-400 border-violet-400/40" : "border-border text-muted-foreground"}`}>
                        {a === "active" ? "Active members" : a === "all" ? "All members" : "Expired only"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sync compose → schedule */}
              <div className="border border-border/50 rounded-sm px-3 py-2 bg-background/40 flex items-center justify-between gap-3">
                <p className="font-mono text-[10px] text-muted-foreground">
                  Schedule uses the subject &amp; body from the Compose panel above. Edit there and the schedule picks it up automatically when you save.
                </p>
                <Button onClick={() => void savePromoSchedule({ subject, message })} variant="outline"
                  className="font-mono text-[10px] h-7 px-3 border-violet-400/40 text-violet-400 hover:bg-violet-400/10 flex-shrink-0">
                  Sync now
                </Button>
              </div>

              <div className="flex items-center gap-3 pt-1 border-t border-border">
                <Button onClick={() => void runPromoNow()} disabled={schedRunning} variant="outline"
                  className="font-mono text-xs h-9 px-4 border-violet-400/40 text-violet-400 hover:bg-violet-400/10">
                  {schedRunning ? <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Running…</> : <><Play className="h-3.5 w-3.5 mr-2" />Run Now</>}
                </Button>
                {schedRunResult && (
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="text-primary">✓ {schedRunResult.sent} sent</span>
                    {schedRunResult.failed > 0 && <span className="text-destructive">✗ {schedRunResult.failed} failed</span>}
                  </div>
                )}
                <div className="ml-auto text-[10px] font-mono text-muted-foreground">
                  Last: {promoSchedule.lastRun ? new Date(promoSchedule.lastRun).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never"}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 text-xs font-mono text-destructive border border-destructive/20 bg-destructive/5 rounded-sm px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" /> {error}
        </div>
      )}

      {/* Confirm + Send */}
      {!confirming ? (
        <div className="flex justify-end">
          <Button
            onClick={() => { setError(null); setConfirming(true); }}
            disabled={sending || !channels.length || !message.trim() || memberCount === null || memberCount === 0 || sampleSmsTooLong}
            className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40 gap-2"
          >
            <Send className="h-3.5 w-3.5" />
            Send Bulk Message
            {memberCount !== null && ` · ${memberCount} recipient${memberCount !== 1 ? "s" : ""}`}
          </Button>
        </div>
      ) : (
        <div className="border border-amber-400/30 bg-amber-400/5 rounded-sm p-4 space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-mono text-xs text-foreground font-bold">Confirm bulk send</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                This will send a personalised message to{" "}
                <span className="text-foreground font-bold">
                  {memberCount ?? "all"} member{memberCount !== 1 ? "s" : ""}
                </span>{" "}
                via {channels.join(" + ").toUpperCase()}. This cannot be undone.
              </p>
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setConfirming(false)}
              className="rounded-none border-border font-mono text-xs text-muted-foreground">
              Cancel
            </Button>
            <Button onClick={() => void handleSend()} disabled={sending || sampleSmsTooLong}
              className="rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs gap-2 disabled:opacity-40">
              {sending ? <><RefreshCw className="h-3.5 w-3.5 animate-spin" /> Sending…</> : <><Send className="h-3.5 w-3.5" /> Confirm & Send</>}
            </Button>
          </div>
        </div>
      )}

      {/* Results */}
      {results && (
        <div className="border border-border rounded-sm bg-card">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Send className="h-3 w-3" /> Send Results
            </span>
            <div className="flex items-center gap-3 font-mono text-[10px]">
              <span className="text-primary flex items-center gap-1"><CheckCircle className="h-3 w-3" /> {okCount} sent</span>
              {failCount > 0 && <span className="text-destructive flex items-center gap-1"><XCircle className="h-3 w-3" /> {failCount} failed</span>}
            </div>
          </div>
          <ScrollArea className="h-52">
            <div className="divide-y divide-border">
              {results.map((r) => {
                const ok = channels.every((ch) => ch === "sms" ? r.smsOk : r.emailOk);
                return (
                  <div key={r.memberId} className="flex items-center justify-between px-4 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${ok ? "bg-primary" : "bg-destructive"}`} />
                      <span className="font-mono text-xs text-foreground truncate">{r.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground flex-shrink-0">
                      {channels.includes("sms") && (
                        <span className={r.smsOk ? "text-primary" : "text-destructive"}>
                          SMS {r.smsOk ? "✓" : `✗ ${r.smsError ?? ""}`}
                        </span>
                      )}
                      {channels.includes("email") && (
                        <span className={r.emailOk ? "text-primary" : "text-destructive"}>
                          Email {r.emailOk ? "✓" : `✗ ${r.emailError ?? ""}`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   MAIN TAB
   ══════════════════════════════════════════════════════════════════════════ */

type Section = "birthday" | "payment" | "admin-summary" | "expiry" | "reminder" | "bulk";

const SECTIONS: { id: Section; label: string; iconName: string; color: string }[] = [
  { id: "birthday",  label: "Birthday Alerts",        iconName: "cake",       color: "text-pink-400 border-pink-400/40 bg-pink-400/10" },
  { id: "payment",   label: "Payment Confirmations",  iconName: "credit-card",color: "text-primary border-primary/40 bg-primary/10" },
  { id: "admin-summary", label: "Admin Daily Summary", iconName: "message-square", color: "text-sky-400 border-sky-400/40 bg-sky-400/10" },
  { id: "expiry",    label: "Expiry Alerts",           iconName: "clock",      color: "text-destructive border-destructive/40 bg-destructive/10" },
  { id: "reminder",  label: "Reminder Blast",         iconName: "bell",       color: "text-amber-400 border-amber-400/40 bg-amber-400/10" },
  { id: "bulk",      label: "Promos & Events",        iconName: "megaphone",  color: "text-violet-400 border-violet-400/40 bg-violet-400/10" },
];

function SectionIcon({ name, className }: { name: string; className?: string }) {
  if (name === "cake")        return <Cake className={className} />;
  if (name === "credit-card") return <CreditCard className={className} />;
  if (name === "message-square") return <MessageSquare className={className} />;
  if (name === "clock")       return <Clock className={className} />;
  if (name === "bell")        return <Bell className={className} />;
  if (name === "megaphone")   return <Megaphone className={className} />;
  return null;
}

export default function MarketingTab() {
  const [section, setSection] = useState<Section>("expiry");
  const [config, setConfig] = useState<Config | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [log, setLog] = useState<NotifLog[]>([]);
  const [showLog, setShowLog] = useState(false);

  // Bulk promo compose state — persists across section tab switches
  const [bulkTemplateId, setBulkTemplateId] = useState(BULK_TEMPLATES[0].id);
  const [bulkSubject, setBulkSubject]       = useState(BULK_TEMPLATES[0].subject);
  const [bulkMessage, setBulkMessage]       = useState(BULK_TEMPLATES[0].message);
  const [bulkChannels, setBulkChannels]     = useState<("email" | "sms")[]>(["sms"]);
  const [bulkAudience, setBulkAudience]     = useState<BulkAudience>("active");

  function fetchConfig() {
    staffGet("/api/notifications/config")
      .then((r) => r.json())
      .then((d: Config) => {
        setConfig(d);
        setConfigError(null);
      })
      .catch((error) => {
        setConfig(null);
        setConfigError(error instanceof Error ? error.message : "Unknown request error");
      });
  }

  function fetchLog() {
    staffGet("/api/notifications/log")
      .then((r) => r.json())
      .then((d: { log?: NotifLog[] }) => setLog(d.log ?? []))
      .catch(() => setLog([]));
  }

  useEffect(() => { fetchConfig(); fetchLog(); }, []);

  const activeSection = SECTIONS.find((s) => s.id === section)!;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Marketing & Alerts</h2>
          <p className="text-muted-foreground font-mono text-sm">Member messages, daily admin summaries, expiry alerts & reminders</p>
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
      {configError && (
        <div role="alert" className="border border-destructive/40 bg-destructive/5 px-3 py-2 font-mono text-xs text-destructive">
          Could not load messaging configuration: {configError}. Refresh the page and sign in again if this continues.
        </div>
      )}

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
      {section === "birthday"  && <BirthdaySection  config={config} />}
      {section === "payment"   && <PaymentSection   config={config} />}
      {section === "admin-summary" && <AdminDailySummaryPreview />}
      {section === "expiry"    && <ExpirySection    config={config} />}
      {section === "reminder"  && <ReminderSection  config={config} />}
      {section === "bulk"      && (
        <BulkPromoSection
          config={config}
          templateId={bulkTemplateId} setTemplateId={setBulkTemplateId}
          subject={bulkSubject} setSubject={setBulkSubject}
          message={bulkMessage} setMessage={setBulkMessage}
          channels={bulkChannels} setChannels={setBulkChannels}
          audience={bulkAudience} setAudience={setBulkAudience}
        />
      )}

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
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="font-mono text-xs text-foreground">{entry.memberName}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">via {entry.channels.join(" + ")}</span>
                        {entry.notificationType && <span className="font-mono text-[9px] text-muted-foreground/60">[{entry.notificationType}]</span>}
                      </div>
                      {(entry.status === "failed" || entry.status === "partial") && (entry.error || entry.waError) && (
                        <p className="mt-1 font-mono text-[10px] text-destructive break-words" title={entry.error || entry.waError}>
                          {`Reason: ${(entry.error || entry.waError || "").slice(0, 240)}`}
                        </p>
                      )}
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
