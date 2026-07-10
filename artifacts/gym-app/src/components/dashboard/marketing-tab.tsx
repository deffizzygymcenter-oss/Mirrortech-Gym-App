import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Mail,
  MessageSquare,
  Send,
  CheckCircle,
  XCircle,
  RefreshCw,
  Users,
  Clock,
  Settings,
  ChevronDown,
  ChevronUp,
  Loader2,
  History,
  CalendarClock,
  Play,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
} from "lucide-react";

/* ── Types ─────────────────────────────────────────────────────────────── */

interface ExpiringMember {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  packageName: string;
  endDate: string;
  daysLeft: number;
}

interface Config {
  email: boolean;
  whatsapp: boolean;
  whatsappTemplateConfigured: boolean;
}

interface SendResult {
  memberId: string;
  name: string;
  emailOk?: boolean;
  emailError?: string;
  waOk?: boolean;
  waError?: string;
}

interface NotifLog {
  id: string;
  memberName: string;
  channels: string[];
  sentAt: string;
  status: "ok" | "partial" | "failed";
  waError?: string;
  error?: string;
}

interface ScheduleConfig {
  enabled: boolean;
  hour: number;
  minute: number;
  days: number;
  channels: ("email" | "whatsapp")[];
  message: string;
  subject: string;
  lastRun: string | null;
  lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

const DEFAULT_MESSAGE =
  "Hi {name}! 👋\n\nThis is a friendly reminder from Deffizzy Gym & Fitness Center.\n\nYour *{package}* membership expires on *{expiry_date}* — only *{days} day(s)* left!\n\nPlease visit us or contact our staff to renew and avoid losing access.\n\nThank you for being part of the Deffizzy family! 💪";

const DEFAULT_SUBJECT = "Membership Renewal Reminder — {name}";

const VARIABLE_CHIPS = ["{name}", "{package}", "{days}", "{expiry_date}", "{employee_no}"];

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

/* ── Config Status Bar ────────────────────────────────────────────────── */

function ConfigBar({ config, onRefresh }: { config: Config | null; onRefresh: () => void }) {
  const [showSetup, setShowSetup] = useState(false);
  if (!config) return null;

  return (
    <div className="border border-border bg-card rounded-sm p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Settings className="h-3 w-3" /> Channel Status
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${config.email ? "bg-primary" : "bg-destructive"}`} />
              <span className={`font-mono text-xs ${config.email ? "text-primary" : "text-muted-foreground"}`}>
                Email {config.email ? "Ready (Brevo)" : "Not configured"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${config.whatsapp ? "bg-primary" : "bg-destructive"}`} />
              <span className={`font-mono text-xs ${config.whatsapp ? "text-primary" : "text-muted-foreground"}`}>
                WhatsApp {config.whatsapp ? (config.whatsappTemplateConfigured ? "Ready (Cloud API)" : "Missing template name") : "Not configured"}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSetup((v) => !v)}
            className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-primary flex items-center gap-1"
          >
            Setup {showSetup ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          <button onClick={onRefresh} className="text-muted-foreground hover:text-primary">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showSetup && (
        <div className="mt-4 pt-4 border-t border-border space-y-3">
          <p className="text-xs font-mono text-muted-foreground">
            Add these environment variables to enable automated email sending via Brevo SMTP:
          </p>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              SMTP_HOST
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              smtp-relay.brevo.com
            </span>
          </div>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              SMTP_PORT
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              587
            </span>
          </div>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              SMTP_USER
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              Your Brevo account email address
            </span>
          </div>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              SMTP_PASS
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              Your Brevo SMTP key (from brevo.com → SMTP &amp; API)
            </span>
          </div>
          <p className="text-xs font-mono text-muted-foreground pt-2">
            Add these environment variables to enable WhatsApp sending via the official Meta Cloud API:
          </p>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              WHATSAPP_PHONE_NUMBER_ID
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              From your Meta App's WhatsApp &gt; API Setup page
            </span>
          </div>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              WHATSAPP_ACCESS_TOKEN
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              Permanent System User token (not the 24h temporary one)
            </span>
          </div>
          <div className="flex items-start gap-2">
            <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">
              WHATSAPP_TEMPLATE_NAME_RENEWAL
            </code>
            <span className="text-[10px] font-mono text-muted-foreground pt-1">
              Name of your Meta-approved renewal template (body params sent as name, package, expiry date, days left — must match your template's order)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── WhatsApp Link Panel ─────────────────────────────────────────────── */

function WhatsAppPanel({ config }: { config: Config | null }) {
  const [tab, setTab] = useState<"expiring" | "expired">("expiring");
  const [days, setDays] = useState<7 | 14 | 30>(7);
  const [members, setMembers] = useState<ExpiringMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendResults, setSendResults] = useState<Record<string, { ok: boolean; error?: string }>>({});

  function fetch_() {
    setLoading(true);
    const url =
      tab === "expiring"
        ? `/api/notifications/expiring?days=${days}`
        : `/api/notifications/expired`;
    fetch(url)
      .then((r) => r.json())
      .then((d: { expiring?: ExpiringMember[]; expired?: ExpiringMember[] }) => {
        setMembers(d.expiring ?? d.expired ?? []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => { fetch_(); }, [tab, days]); // eslint-disable-line react-hooks/exhaustive-deps

  const whatsappReady = !!config?.whatsapp && !!config?.whatsappTemplateConfigured;

  async function sendToMember(m: ExpiringMember) {
    setSendingId(m.id);
    setSendResults((prev) => ({ ...prev, [m.id]: undefined as unknown as { ok: boolean; error?: string } }));
    try {
      const res = await fetch("/api/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberIds: [m.id],
          channels: ["whatsapp"],
          message: DEFAULT_MESSAGE,
          subject: DEFAULT_SUBJECT,
        }),
      });
      const data = (await res.json()) as { results: SendResult[] };
      const r = data.results?.[0];
      setSendResults((prev) => ({ ...prev, [m.id]: { ok: !!r?.waOk, error: r?.waError } }));
    } catch {
      setSendResults((prev) => ({ ...prev, [m.id]: { ok: false, error: "Network error" } }));
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="border border-border bg-card rounded-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-green-400" />
          <span className="font-mono text-xs uppercase tracking-wider text-foreground">WhatsApp Quick Links</span>
          <span className="font-mono text-[10px] text-muted-foreground">(via Meta WhatsApp Cloud API)</span>
        </div>
        <button onClick={fetch_} className="text-muted-foreground hover:text-primary">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {!whatsappReady && (
        <div className="mx-4 mt-3 flex items-start gap-2 border border-amber-400/30 bg-amber-400/5 rounded-sm px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
          <span className="text-[10px] font-mono text-amber-400">
            WhatsApp Cloud API isn't fully configured yet — set WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN and WHATSAPP_TEMPLATE_NAME_RENEWAL (see Setup above) before sending.
          </span>
        </div>
      )}

      <div className="px-4 py-3 space-y-3">
        {/* Tab + filter */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex gap-1">
            {(["expiring", "expired"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-1 text-xs font-mono rounded-sm border transition-all ${tab === t ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {t === "expiring" ? "Expiring Soon" : "Already Expired"}
              </button>
            ))}
          </div>
          {tab === "expiring" && (
            <div className="flex items-center gap-1 ml-auto">
              <span className="font-mono text-[10px] text-muted-foreground">Within</span>
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  className={`px-2 py-0.5 text-xs font-mono rounded-sm border transition-all ${days === d ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {d}d
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Member list */}
        <ScrollArea className="h-72">
          {loading ? (
            <div className="flex items-center justify-center h-full py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : members.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-center">
              <Users className="h-8 w-8 text-muted-foreground/20" />
              <span className="text-xs font-mono text-muted-foreground">
                {tab === "expiring" ? `No memberships expiring within ${days} days` : "No expired memberships"}
              </span>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {members.map((m) => {
                const hasPhone = !!m.phone;
                const result = sendResults[m.id];
                const isSending = sendingId === m.id;
                return (
                  <div key={m.id} className="px-3 py-3 space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm text-foreground truncate">{m.name}</span>
                          <span className={`font-mono text-[10px] font-bold flex-shrink-0 ${daysColor(m.daysLeft)}`}>
                            {daysLabel(m.daysLeft)}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {m.packageName || "—"} · {m.phone || <span className="text-destructive">no phone</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {result?.ok && <CheckCircle className="h-3.5 w-3.5 text-primary" />}
                        {result && !result.ok && (
                          <span title={result.error}>
                            <XCircle className="h-3.5 w-3.5 text-destructive" />
                          </span>
                        )}
                        {hasPhone ? (
                          <button
                            onClick={() => void sendToMember(m)}
                            disabled={isSending || !whatsappReady}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-green-500/10 border border-green-500/30 text-green-400 font-mono text-xs rounded-sm hover:bg-green-500/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {isSending ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Send className="h-3 w-3" />
                            )}
                            {isSending ? "Sending…" : "Send WhatsApp"}
                          </button>
                        ) : (
                          <span className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground px-2">
                            <AlertTriangle className="h-3 w-3 text-amber-400" /> No phone
                          </span>
                        )}
                      </div>
                    </div>
                    {result && !result.ok && result.error && (
                      <div className="text-[10px] font-mono text-destructive pl-1">{result.error}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>

        <p className="text-[10px] font-mono text-muted-foreground">
          Sends your Meta-approved renewal template message directly through the WhatsApp Business Platform — no manual clicking or phone app needed. The preset text below is used only for the Email Blast; the actual WhatsApp wording comes from your approved template.
        </p>
      </div>
    </div>
  );
}

/* ── Main Tab ───────────────────────────────────────────────────────────── */

export default function MarketingTab() {
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const [expiring, setExpiring] = useState<ExpiringMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState<Config | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [log, setLog] = useState<NotifLog[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [preview, setPreview] = useState<ExpiringMember | null>(null);
  const [schedule, setSchedule] = useState<ScheduleConfig | null>(null);
  const [scheduleNextRun, setScheduleNextRun] = useState<string | null>(null);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [runNowResult, setRunNowResult] = useState<{ sent: number; failed: number; skipped: number } | null>(null);

  function fetchConfig() {
    fetch("/api/notifications/config")
      .then((r) => r.json())
      .then((d: Config) => setConfig(d))
      .catch(() => {});
  }

  function fetchExpiring() {
    setLoading(true);
    fetch(`/api/notifications/expiring?days=${days}`)
      .then((r) => r.json())
      .then((d: { expiring?: ExpiringMember[] }) => {
        setExpiring(d.expiring ?? []);
        setSelectedIds(new Set());
        setResults(null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  function fetchLog() {
    fetch("/api/notifications/log")
      .then((r) => r.json())
      .then((d: { log: NotifLog[] }) => setLog(d.log))
      .catch(() => {});
  }

  function fetchSchedule() {
    fetch("/api/notifications/schedule")
      .then((r) => r.json())
      .then((d: { config: ScheduleConfig; nextRun: string | null }) => {
        setSchedule(d.config);
        setScheduleNextRun(d.nextRun);
      })
      .catch(() => {});
  }

  async function saveSchedule(updates: Partial<ScheduleConfig>) {
    if (!schedule) return;
    const updated = { ...schedule, ...updates };
    setSchedule(updated);
    setScheduleSaving(true);
    try {
      const res = await fetch("/api/notifications/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated),
      });
      const d = (await res.json()) as { config: ScheduleConfig; nextRun: string | null };
      setSchedule(d.config);
      setScheduleNextRun(d.nextRun);
    } catch { /**/ } finally {
      setScheduleSaving(false);
    }
  }

  async function handleRunNow() {
    setRunningNow(true);
    setRunNowResult(null);
    try {
      const res = await fetch("/api/notifications/schedule/run-now", { method: "POST" });
      const d = (await res.json()) as { sent: number; failed: number; skipped: number };
      setRunNowResult(d);
      fetchLog();
      fetchSchedule();
    } catch { /**/ } finally {
      setRunningNow(false);
    }
  }

  useEffect(() => { fetchConfig(); fetchLog(); fetchSchedule(); }, []);
  useEffect(() => { fetchExpiring(); }, [days]);

  function toggleMember(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selectedIds.size === expiring.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(expiring.map((m) => m.id)));
    }
  }

  function insertVariable(v: string) {
    setMessage((m) => m + v);
  }

  function renderPreview(m: ExpiringMember): string {
    const expDate = new Date(m.endDate).toLocaleDateString("en-GH", {
      year: "numeric", month: "long", day: "numeric",
    });
    return message
      .replace(/\{name\}/gi, m.name)
      .replace(/\{package\}/gi, m.packageName || "membership")
      .replace(/\{days\}/gi, String(m.daysLeft))
      .replace(/\{expiry_date\}/gi, expDate)
      .replace(/\{employee_no\}/gi, m.employeeNo)
      .replace(/\{phone\}/gi, m.phone || "");
  }

  async function handleSend() {
    if (!selectedIds.size) return;
    setSending(true);
    setResults(null);
    try {
      const res = await fetch("/api/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberIds: Array.from(selectedIds),
          channels: ["email"],
          message,
          subject,
        }),
      });
      const data = (await res.json()) as { results: SendResult[] };
      setResults(data.results);
      fetchLog();
    } catch {
      setResults([{ memberId: "", name: "", emailError: "Network error" }]);
    } finally {
      setSending(false);
    }
  }

  const allSelected = expiring.length > 0 && selectedIds.size === expiring.length;
  const canSend = selectedIds.size > 0 && !sending;
  const criticalCount = expiring.filter((m) => m.daysLeft <= 3).length;
  const urgentCount = expiring.filter((m) => m.daysLeft > 3 && m.daysLeft <= 7).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Renewal Reminders</h2>
          <p className="text-muted-foreground font-mono text-sm">
            Send email reminders &amp; WhatsApp messages to expiring members
          </p>
        </div>
        <button
          onClick={() => { setShowLog((v) => !v); if (!showLog) fetchLog(); }}
          className="flex items-center gap-2 font-mono text-xs text-muted-foreground hover:text-primary border border-border hover:border-primary/40 px-3 py-1.5 rounded-sm transition-all"
        >
          <History className="h-3.5 w-3.5" /> Send Log
        </button>
      </div>

      {/* Config bar */}
      <ConfigBar config={config} onRefresh={fetchConfig} />

      {/* ── WhatsApp Quick Links ── */}
      <WhatsAppPanel config={config} />

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-3">
        <div className="border border-border bg-card rounded-sm p-3 text-center">
          <div className="text-2xl font-display font-bold text-foreground">{expiring.length}</div>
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

      {/* ── Email Blast ── */}
      <div className="border border-border bg-card rounded-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2">
          <Mail className="h-4 w-4 text-primary" />
          <span className="font-mono text-xs uppercase tracking-wider text-foreground">Email Blast</span>
          <span className="font-mono text-[10px] text-muted-foreground">(via Brevo)</span>
        </div>
        <div className="p-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left: Member List */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3 w-3 inline mr-1" />Expiring within
                </span>
                {([7, 14, 30] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDays(d)}
                    className={`px-3 py-1 text-xs font-mono rounded-sm border transition-all ${days === d ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    {d}d
                  </button>
                ))}
                <button onClick={fetchExpiring} className="ml-auto text-muted-foreground hover:text-primary">
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>

              <div className="flex items-center justify-between px-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    disabled={expiring.length === 0}
                    className="accent-primary"
                  />
                  <span className="text-xs font-mono text-muted-foreground">
                    {selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select all"}
                  </span>
                </label>
                {selectedIds.size > 0 && (
                  <button
                    onClick={() => setSelectedIds(new Set())}
                    className="text-xs font-mono text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </button>
                )}
              </div>

              <ScrollArea className="h-72 border border-border rounded-sm bg-background">
                {loading ? (
                  <div className="flex items-center justify-center h-full">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : expiring.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full gap-3 text-center p-6">
                    <Users className="h-10 w-10 text-muted-foreground/20" />
                    <div>
                      <div className="font-display font-bold text-foreground">No expiring members</div>
                      <div className="text-xs font-mono text-muted-foreground mt-1">No memberships expiring within {days} days</div>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {expiring.map((m) => {
                      const result = results?.find((r) => r.memberId === m.id);
                      const isSelected = selectedIds.has(m.id);
                      return (
                        <div
                          key={m.id}
                          className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-primary/5 transition-colors ${isSelected ? "bg-primary/5" : ""}`}
                          onClick={() => toggleMember(m.id)}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleMember(m.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="accent-primary flex-shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm text-foreground truncate">{m.name}</span>
                              <span className={`font-mono text-[10px] font-bold flex-shrink-0 ${daysColor(m.daysLeft)}`}>
                                {daysLabel(m.daysLeft)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[10px] font-mono text-muted-foreground truncate">
                                {m.packageName || "—"} · {m.email || "no email"}
                              </span>
                            </div>
                          </div>
                          {result && (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {result.emailOk && <CheckCircle className="h-3.5 w-3.5 text-primary" />}
                              {result.emailError && <XCircle className="h-3.5 w-3.5 text-destructive" />}
                            </div>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); setPreview(preview?.id === m.id ? null : m); }}
                            className={`flex-shrink-0 font-mono text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-sm border transition-all ${preview?.id === m.id ? "border-primary/50 text-primary bg-primary/10" : "border-border text-muted-foreground hover:border-primary/30"}`}
                          >
                            Preview
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>

            {/* Right: Compose */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="bg-background border-border font-mono text-sm focus-visible:border-primary"
                  placeholder="Membership Renewal Reminder — {name}"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message Template</label>
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {VARIABLE_CHIPS.map((v) => (
                    <button
                      key={v}
                      onClick={() => insertVariable(v)}
                      className="font-mono text-[9px] bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 rounded-sm hover:bg-primary/20 transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="bg-background border-border font-mono text-sm focus-visible:border-primary min-h-40 resize-none"
                  placeholder="Your message here…"
                />
              </div>

              {preview && (
                <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-primary">Preview for {preview.name}</div>
                  <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                    {renderPreview(preview)}
                  </div>
                </div>
              )}

              <Button
                onClick={handleSend}
                disabled={!canSend}
                className="w-full bg-primary text-black hover:bg-primary/90 font-mono text-xs uppercase tracking-wider rounded-none h-10"
              >
                {sending ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending to {selectedIds.size} member{selectedIds.size !== 1 ? "s" : ""}…
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Send className="h-4 w-4" />
                    Send Email to {selectedIds.size || "—"} member{selectedIds.size !== 1 ? "s" : ""}
                  </span>
                )}
              </Button>

              {results && (
                <div className="border border-border rounded-sm p-3 space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send Results</div>
                  {results.map((r, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs font-mono">
                      <span className="truncate flex-1 text-foreground">{r.name || r.memberId}</span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {r.emailOk && <Badge className="bg-primary/10 text-primary border-primary/30 text-[9px] px-1">✓ Email</Badge>}
                        {r.emailError && <Badge className="bg-destructive/10 text-destructive border-destructive/30 text-[9px] px-1" title={r.emailError}>✗ Email</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Auto-Schedule Panel ── */}
      {schedule && (
        <div className="border border-border bg-card rounded-sm overflow-hidden">
          <div
            className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-primary/5 transition-colors"
            onClick={() => setScheduleExpanded((v) => !v)}
          >
            <div className="flex items-center gap-3">
              <CalendarClock className="h-4 w-4 text-primary" />
              <span className="font-mono text-xs uppercase tracking-wider text-foreground">Auto-Schedule</span>
              <div className="flex items-center gap-1.5">
                {schedule.enabled ? (
                  <><span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                  <span className="font-mono text-[10px] text-primary">Active</span></>
                ) : (
                  <><span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
                  <span className="font-mono text-[10px] text-muted-foreground">Off</span></>
                )}
              </div>
              {scheduleSaving && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
            </div>
            <div className="flex items-center gap-3">
              {scheduleNextRun && (
                <span className="font-mono text-[10px] text-muted-foreground hidden sm:block">
                  Next: {new Date(scheduleNextRun).toLocaleString("en-GH", { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              )}
              {scheduleExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            </div>
          </div>

          {scheduleExpanded && (
            <div className="border-t border-border px-4 py-4 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs text-foreground">Daily auto-send</div>
                  <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                    Automatically send renewal reminders every day at the set time
                  </div>
                </div>
                <button
                  onClick={() => void saveSchedule({ enabled: !schedule.enabled })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-mono text-xs transition-all ${schedule.enabled ? "bg-primary/10 text-primary border-primary/40 hover:bg-primary/20" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {schedule.enabled
                    ? <><ToggleRight className="h-4 w-4" /> Enabled</>
                    : <><ToggleLeft className="h-4 w-4" /> Disabled</>
                  }
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => void saveSchedule({
                      channels: schedule.channels.includes("email")
                        ? schedule.channels.filter((c) => c !== "email")
                        : [...schedule.channels, "email"],
                    })}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-sm border transition-all ${schedule.channels.includes("email") ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    <Mail className="h-3 w-3" /> Email
                  </button>
                  <button
                    onClick={() => void saveSchedule({
                      channels: schedule.channels.includes("whatsapp")
                        ? schedule.channels.filter((c) => c !== "whatsapp")
                        : [...schedule.channels, "whatsapp"],
                    })}
                    disabled={!config?.whatsapp}
                    title={!config?.whatsapp ? "Configure WhatsApp Cloud API in Setup above first" : undefined}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-sm border transition-all disabled:opacity-40 disabled:cursor-not-allowed ${schedule.channels.includes("whatsapp") ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    <MessageSquare className="h-3 w-3" /> WhatsApp
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send time (daily)</label>
                  <div className="flex gap-2">
                    <select
                      value={schedule.hour}
                      onChange={(e) => void saveSchedule({ hour: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-primary"
                    >
                      {Array.from({ length: 24 }, (_, i) => (
                        <option key={i} value={i}>{String(i).padStart(2, "0")}h</option>
                      ))}
                    </select>
                    <select
                      value={schedule.minute}
                      onChange={(e) => void saveSchedule({ minute: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-primary"
                    >
                      {[0, 15, 30, 45].map((m) => (
                        <option key={m} value={m}>:{String(m).padStart(2, "0")}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Notify expiring within</label>
                  <div className="flex gap-1">
                    {([7, 14, 30] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() => void saveSchedule({ days: d })}
                        className={`flex-1 py-1.5 text-xs font-mono rounded-sm border transition-all ${schedule.days === d ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Last run: {schedule.lastRun
                      ? `${new Date(schedule.lastRun).toLocaleString("en-GH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · ${schedule.lastRunCount} sent`
                      : "Never"}
                  </span>
                  {schedule.lastRunStatus && (
                    <span className={`font-mono text-[9px] uppercase ${schedule.lastRunStatus === "ok" ? "text-primary" : schedule.lastRunStatus === "partial" ? "text-amber-400" : "text-destructive"}`}>
                      {schedule.lastRunStatus}
                    </span>
                  )}
                </div>
                {scheduleNextRun && (
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Next: {new Date(scheduleNextRun).toLocaleString("en-GH", { weekday: "long", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1 border-t border-border">
                <Button
                  onClick={() => void handleRunNow()}
                  disabled={runningNow}
                  variant="outline"
                  className="font-mono text-xs uppercase tracking-wider h-9 px-4 border-primary/40 text-primary hover:bg-primary/10"
                >
                  {runningNow
                    ? <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Running…</>
                    : <><Play className="h-3.5 w-3.5 mr-2" />Run Now</>
                  }
                </Button>
                {runNowResult && (
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="text-primary">✓ {runNowResult.sent} sent</span>
                    {runNowResult.failed > 0 && <span className="text-destructive">✗ {runNowResult.failed} failed</span>}
                    {runNowResult.skipped > 0 && <span className="text-muted-foreground">{runNowResult.skipped} skipped</span>}
                  </div>
                )}
                <span className="font-mono text-[10px] text-muted-foreground ml-auto">
                  Uses the current message template from the Email Blast panel
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Send Log ── */}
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
                      <span className="font-mono text-[10px] text-muted-foreground ml-2">
                        via {entry.channels.join(" + ")}
                      </span>
                      {entry.waError && (
                        <div className="font-mono text-[10px] text-destructive mt-0.5 truncate" title={entry.waError}>
                          WA: {entry.waError}
                        </div>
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
