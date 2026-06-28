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
  AlertTriangle,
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
  whatsapp: "fonnte" | "twilio" | null;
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
  "Hi {name}! 👋\n\nThis is a friendly reminder from iSHIELD Gym & Fitness Center.\n\nYour *{package}* membership expires on *{expiry_date}* — only *{days} day(s)* left!\n\nPlease visit us or contact our staff to renew and avoid losing access.\n\nThank you for being part of the iSHIELD family! 💪";

const DEFAULT_SUBJECT = "Membership Renewal Reminder — {name}";

const VARIABLE_CHIPS = ["{name}", "{package}", "{days}", "{expiry_date}", "{employee_no}"];

/* ── Helpers ────────────────────────────────────────────────────────────── */

function daysColor(d: number) {
  if (d <= 3) return "text-destructive";
  if (d <= 7) return "text-amber-400";
  return "text-primary";
}

function daysLabel(d: number) {
  if (d === 0) return "Today";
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
                Email {config.email ? "Ready" : "Not configured"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${config.whatsapp ? "bg-primary" : "bg-destructive"}`} />
              <span className={`font-mono text-xs ${config.whatsapp ? "text-primary" : "text-muted-foreground"}`}>
                WhatsApp {config.whatsapp ? `(${config.whatsapp})` : "Not configured"}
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
        <div className="mt-4 pt-4 border-t border-border space-y-4">
          <p className="text-xs font-mono text-muted-foreground">
            Add these environment variables in your Replit project secrets:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Mail className="h-3 w-3" /> Email (SMTP)
              </div>
              {[
                ["SMTP_HOST", "e.g. smtp.gmail.com"],
                ["SMTP_PORT", "587 (TLS) or 465 (SSL)"],
                ["SMTP_USER", "your@gmail.com"],
                ["SMTP_PASS", "App password (not login password)"],
                ["SMTP_FROM", "iSHIELD Gym <your@gmail.com>"],
              ].map(([k, hint]) => (
                <div key={k} className="flex items-start gap-2">
                  <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">{k}</code>
                  <span className="text-[10px] font-mono text-muted-foreground pt-1">{hint}</span>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary flex items-center gap-1.5">
                <MessageSquare className="h-3 w-3" /> WhatsApp — Fonnte (recommended)
              </div>
              {[
                ["FONNTE_TOKEN", "API token from fonnte.com (free plan available)"],
              ].map(([k, hint]) => (
                <div key={k} className="flex items-start gap-2">
                  <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">{k}</code>
                  <span className="text-[10px] font-mono text-muted-foreground pt-1">{hint}</span>
                </div>
              ))}
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground mt-3 flex items-center gap-1.5">
                or Twilio WhatsApp
              </div>
              {[
                ["TWILIO_ACCOUNT_SID", "From Twilio console"],
                ["TWILIO_AUTH_TOKEN", "From Twilio console"],
                ["TWILIO_WHATSAPP_FROM", "+14155238886 (sandbox)"],
              ].map(([k, hint]) => (
                <div key={k} className="flex items-start gap-2">
                  <code className="bg-black/40 border border-border text-primary font-mono text-[10px] px-2 py-1 rounded-sm whitespace-nowrap">{k}</code>
                  <span className="text-[10px] font-mono text-muted-foreground pt-1">{hint}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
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
  const [channels, setChannels] = useState<Set<"email" | "whatsapp">>(new Set(["email", "whatsapp"]));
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

  function toggleScheduleChannel(ch: "email" | "whatsapp") {
    if (!schedule) return;
    const chs = schedule.channels.includes(ch)
      ? schedule.channels.filter((c) => c !== ch)
      : [...schedule.channels, ch];
    void saveSchedule({ channels: chs });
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

  function toggleChannel(ch: "email" | "whatsapp") {
    setChannels((prev) => {
      const next = new Set(prev);
      next.has(ch) ? next.delete(ch) : next.add(ch);
      return next;
    });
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
    if (!selectedIds.size || !channels.size) return;
    setSending(true);
    setResults(null);
    try {
      const res = await fetch("/api/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberIds: Array.from(selectedIds),
          channels: Array.from(channels),
          message,
          subject,
        }),
      });
      const data = (await res.json()) as { results: SendResult[] };
      setResults(data.results);
      fetchLog();
    } catch {
      setResults([{ memberId: "", name: "", emailError: "Network error", waError: "Network error" }]);
    } finally {
      setSending(false);
    }
  }

  /* derived */
  const allSelected = expiring.length > 0 && selectedIds.size === expiring.length;
  const canSend = selectedIds.size > 0 && channels.size > 0 && !sending;
  const criticalCount = expiring.filter((m) => m.daysLeft <= 3).length;
  const urgentCount = expiring.filter((m) => m.daysLeft > 3 && m.daysLeft <= 7).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Renewal Reminders</h2>
          <p className="text-muted-foreground font-mono text-sm">
            Auto-send email &amp; WhatsApp renewal notices to expiring members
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ── Left: Member List ── */}
        <div className="space-y-3">
          {/* Filter + refresh */}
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

          {/* Select all */}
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

          {/* Member list */}
          <ScrollArea className="h-80 border border-border rounded-sm bg-card">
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
                            {m.packageName || "—"} · {m.phone || "no phone"} · {m.email || "no email"}
                          </span>
                        </div>
                      </div>
                      {result && (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {result.emailOk && <CheckCircle className="h-3.5 w-3.5 text-primary" aria-label="Email sent" />}
                          {result.emailError && <XCircle className="h-3.5 w-3.5 text-destructive" aria-label={result.emailError} />}
                          {result.waOk && <CheckCircle className="h-3.5 w-3.5 text-green-400" aria-label="WhatsApp sent" />}
                          {result.waError && <XCircle className="h-3.5 w-3.5 text-amber-400" aria-label={result.waError} />}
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

        {/* ── Right: Compose ── */}
        <div className="space-y-4">
          {/* Channels */}
          <div className="space-y-2">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send via</label>
            <div className="flex gap-2">
              {(["email", "whatsapp"] as const).map((ch) => {
                const active = channels.has(ch);
                const configured = ch === "email" ? config?.email : !!config?.whatsapp;
                return (
                  <button
                    key={ch}
                    onClick={() => toggleChannel(ch)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-sm border text-xs font-mono transition-all ${active ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    {ch === "email" ? <Mail className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
                    {ch === "email" ? "Email" : "WhatsApp"}
                    {!configured && <AlertTriangle className="h-3 w-3 text-amber-400" aria-label="Not configured" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subject (email) */}
          {channels.has("email") && (
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Email Subject</label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="bg-background border-border font-mono text-sm focus-visible:border-primary"
                placeholder="Membership Renewal Reminder — {name}"
              />
            </div>
          )}

          {/* Message */}
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Message Template
            </label>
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
            <p className="text-[10px] font-mono text-muted-foreground">
              Click a variable above to insert it. Variables are replaced with each member's data before sending.
            </p>
          </div>

          {/* Preview pane */}
          {preview && (
            <div className="border border-primary/20 bg-primary/5 rounded-sm p-3 space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary">
                Preview for {preview.name}
              </div>
              <div className="font-mono text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                {renderPreview(preview)}
              </div>
            </div>
          )}

          {/* Send button */}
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
                Send to {selectedIds.size || "—"} member{selectedIds.size !== 1 ? "s" : ""}
              </span>
            )}
          </Button>

          {/* Results summary */}
          {results && (
            <div className="border border-border rounded-sm p-3 space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send Results</div>
              {results.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-xs font-mono">
                  <span className="truncate flex-1 text-foreground">{r.name || r.memberId}</span>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {r.emailOk && <Badge className="bg-primary/10 text-primary border-primary/30 text-[9px] px-1">✓ Email</Badge>}
                    {r.emailError && <Badge className="bg-destructive/10 text-destructive border-destructive/30 text-[9px] px-1" title={r.emailError}>✗ Email</Badge>}
                    {r.waOk && <Badge className="bg-green-500/10 text-green-400 border-green-500/30 text-[9px] px-1">✓ WA</Badge>}
                    {r.waError && <Badge className="bg-amber-400/10 text-amber-400 border-amber-400/30 text-[9px] px-1" title={r.waError}>✗ WA</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Auto-Schedule Panel ── */}
      {schedule && (
        <div className="border border-border bg-card rounded-sm overflow-hidden">
          {/* Header */}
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

          {/* Body */}
          {scheduleExpanded && (
            <div className="border-t border-border px-4 py-4 space-y-5">
              {/* Enable toggle */}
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

              {/* Time + Days + Channels */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Time */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Send time (daily)</label>
                  <div className="flex gap-2">
                    <select
                      value={schedule.hour}
                      onChange={(e) => void saveSchedule({ hour: Number(e.target.value) })}
                      className="flex-1 bg-background border border-border text-foreground font-mono text-xs px-2 py-1.5 rounded-sm focus:outline-none focus:border-primary"
                    >
                      {Array.from({ length: 24 }, (_, i) => (
                        <option key={i} value={i}>
                          {String(i).padStart(2, "0")}h
                        </option>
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

                {/* Days window */}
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

                {/* Channels */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Channels</label>
                  <div className="flex gap-2">
                    {(["email", "whatsapp"] as const).map((ch) => {
                      const active = schedule.channels.includes(ch);
                      return (
                        <button
                          key={ch}
                          onClick={() => toggleScheduleChannel(ch)}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-mono rounded-sm border transition-all ${active ? "bg-primary/10 text-primary border-primary/40" : "border-border text-muted-foreground hover:text-foreground"}`}
                        >
                          {ch === "email" ? <Mail className="h-3 w-3" /> : <MessageSquare className="h-3 w-3" />}
                          {ch === "email" ? "Email" : "WA"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Last run + Next run info */}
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

              {/* Run now */}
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
                  Uses the current message template from the Compose panel above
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
                  <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className={`w-2 h-2 rounded-full flex-shrink-0 ${entry.status === "ok" ? "bg-primary" : entry.status === "partial" ? "bg-amber-400" : "bg-destructive"}`} />
                    <div className="flex-1 min-w-0">
                      <span className="font-mono text-xs text-foreground">{entry.memberName}</span>
                      <span className="font-mono text-[10px] text-muted-foreground ml-2">
                        via {entry.channels.join(" + ")}
                      </span>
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
