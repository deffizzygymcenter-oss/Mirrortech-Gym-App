/**
 * Daily notification scheduler.
 * Reads config from data/schedule-config.json, runs at the configured
 * time each day using node-cron, and sends renewal reminders to all
 * members expiring within the configured window.
 * Email is sent via Brevo SMTP (nodemailer). Logs are stored in Neon DB.
 */
import cron from "node-cron";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { logger } from "./lib/logger.js";
import { db, membersTable, notificationLogsTable } from "@workspace/db";
import { sendEmail, isEmailConfigured } from "./lib/email.js";
import { sendWhatsAppTemplate, isWhatsAppCloudConfigured, getRenewalTemplateName } from "./lib/whatsapp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../data");
const SCHEDULE_FILE = path.join(DATA_DIR, "schedule-config.json");

/* ── Types ─────────────────────────────────────────────────────────────── */

export interface ScheduleConfig {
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

export interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  packageName: string;
  startDate: string;
  endDate: string;
}

export interface NotifLog {
  id: string;
  memberId: string;
  memberName: string;
  channels: string[];
  sentAt: string;
  status: "ok" | "partial" | "failed";
  emailOk?: boolean;
  waOk?: boolean;
  error?: string;
  waError?: string;
  waMessageId?: string;
}

const DEFAULT_CONFIG: ScheduleConfig = {
  enabled: false,
  hour: 8,
  minute: 0,
  days: 7,
  channels: ["email"],
  message:
    "Hi {name}! 👋\n\nThis is a friendly reminder from iSHIELD Gym & Fitness Center.\n\nYour *{package}* membership expires on *{expiry_date}* — only *{days} day(s)* left!\n\nPlease visit us or contact our staff to renew and avoid losing access.\n\nThank you for being part of the iSHIELD family! 💪",
  subject: "Membership Renewal Reminder — {name}",
  lastRun: null,
  lastRunCount: 0,
  lastRunStatus: null,
};

/* ── Config helpers ─────────────────────────────────────────────────────── */

export function readScheduleConfig(): ScheduleConfig {
  try {
    if (!fs.existsSync(SCHEDULE_FILE)) return { ...DEFAULT_CONFIG };
    const raw = JSON.parse(fs.readFileSync(SCHEDULE_FILE, "utf8")) as Partial<ScheduleConfig>;
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function writeScheduleConfig(config: ScheduleConfig): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(config, null, 2));
}

export function computeNextRun(config: ScheduleConfig): string | null {
  if (!config.enabled) return null;
  const now = new Date();
  const next = new Date();
  next.setHours(config.hour, config.minute, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.toISOString();
}

/* ── DB log helper ─────────────────────────────────────────────────────── */

export async function appendLog(entry: NotifLog): Promise<void> {
  try {
    await db.insert(notificationLogsTable).values({
      id: entry.id,
      memberId: entry.memberId,
      memberName: entry.memberName,
      channels: entry.channels,
      sentAt: new Date(entry.sentAt),
      status: entry.status,
      emailOk: entry.emailOk,
      waOk: entry.waOk,
      error: entry.error,
      waError: entry.waError,
      waMessageId: entry.waMessageId,
    });
  } catch (err) {
    logger.error({ err }, "Failed to write notification log to DB");
  }
}

/* ── Template helpers ──────────────────────────────────────────────────── */

function daysUntil(dateStr: string): number {
  const exp = new Date(dateStr);
  exp.setHours(23, 59, 59, 999);
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export function renderTemplate(tpl: string, member: Member): string {
  const days = daysUntil(member.endDate);
  const expDate = member.endDate
    ? new Date(member.endDate).toLocaleDateString("en-GH", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "—";
  return tpl
    .replace(/\{name\}/gi, member.name || "Member")
    .replace(/\{package\}/gi, member.packageName || "membership")
    .replace(/\{days\}/gi, String(Math.max(days, 0)))
    .replace(/\{expiry_date\}/gi, expDate)
    .replace(/\{employee_no\}/gi, member.employeeNo || "")
    .replace(/\{phone\}/gi, member.phone || "");
}

/* ── Core job ──────────────────────────────────────────────────────────── */

export async function runNotificationJob(overrideConfig?: Partial<ScheduleConfig>): Promise<{
  sent: number;
  failed: number;
  skipped: number;
}> {
  const config = { ...readScheduleConfig(), ...overrideConfig };
  const now = new Date();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + config.days);
  cutoff.setHours(23, 59, 59, 999);

  const rows = await db.select().from(membersTable);
  const members: Member[] = rows
    .filter((m) => {
      if (!m.endDate) return false;
      const exp = new Date(m.endDate);
      return exp >= now && exp <= cutoff;
    })
    .map((m) => ({
      id: m.id,
      employeeNo: m.employeeNo,
      name: m.name,
      phone: m.phone,
      email: m.email,
      packageName: m.packageName,
      startDate: m.startDate,
      endDate: m.endDate,
    }));

  logger.info({ count: members.length, days: config.days }, "Scheduler: sending renewal reminders");

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  const templateName = getRenewalTemplateName();

  for (const member of members) {
    const renderedMsg = renderTemplate(config.message, member);
    const renderedSubject = renderTemplate(config.subject, member);
    const days = Math.max(daysUntil(member.endDate), 0);
    const expDate = member.endDate
      ? new Date(member.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" })
      : "—";

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    let waOk: boolean | undefined;
    let waError: string | undefined;
    let waMessageId: string | undefined;

    if (config.channels.includes("email")) {
      if (!member.email) {
        emailError = "No email on file";
      } else if (!isEmailConfigured()) {
        emailError = "SMTP not configured";
      } else {
        try {
          await sendEmail(member.email, renderedSubject, renderedMsg);
          emailOk = true;
        } catch (e) {
          emailError = (e as Error).message;
        }
      }
    }

    if (config.channels.includes("whatsapp")) {
      if (!isWhatsAppCloudConfigured()) {
        waError = "WhatsApp Cloud API not configured";
      } else {
        const result = await sendWhatsAppTemplate(member.phone, templateName, [
          member.name || "Member",
          member.packageName || "membership",
          expDate,
          String(days),
        ]);
        waOk = result.ok;
        waError = result.error;
        waMessageId = result.messageId;
      }
    }

    const activeChannels = config.channels;
    const oks = [
      activeChannels.includes("email") ? emailOk : undefined,
      activeChannels.includes("whatsapp") ? waOk : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const anyOk = oks.some(Boolean);
    const allOk = oks.length > 0 && oks.every(Boolean);
    const allFailed = oks.length > 0 && oks.every((ok) => !ok);
    const status: "ok" | "partial" | "failed" = allOk ? "ok" : allFailed ? "failed" : "partial";

    if (anyOk) sent++;
    else if (allFailed) failed++;
    else skipped++;

    await appendLog({
      id: `sched-${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels: config.channels,
      sentAt: new Date().toISOString(),
      status,
      emailOk,
      error: emailError,
      waOk,
      waError,
      waMessageId,
    });

    await new Promise((r) => setTimeout(r, 150));
  }

  const updated = readScheduleConfig();
  updated.lastRun = new Date().toISOString();
  updated.lastRunCount = sent;
  updated.lastRunStatus = sent > 0 ? "ok" : failed > 0 ? "failed" : "ok";
  writeScheduleConfig(updated);

  logger.info({ sent, failed, skipped }, "Scheduler: job complete");
  return { sent, failed, skipped };
}

/* ── Cron singleton ────────────────────────────────────────────────────── */

let currentTask: ReturnType<typeof cron.schedule> | null = null;

export function initScheduler(): void {
  const config = readScheduleConfig();
  if (!config.enabled) {
    logger.info("Scheduler: disabled, not starting");
    return;
  }
  startCronJob(config);
}

export function restartScheduler(): void {
  if (currentTask) {
    currentTask.stop();
    currentTask = null;
  }
  initScheduler();
}

function startCronJob(config: ScheduleConfig): void {
  const expr = `${config.minute} ${config.hour} * * *`;
  if (!cron.validate(expr)) {
    logger.error({ expr }, "Scheduler: invalid cron expression");
    return;
  }

  currentTask = cron.schedule(expr, async () => {
    logger.info({ expr }, "Scheduler: job triggered");
    try {
      await runNotificationJob();
    } catch (err) {
      logger.error({ err }, "Scheduler: job error");
    }
  });

  logger.info(
    { hour: config.hour, minute: config.minute, days: config.days },
    "Scheduler: started"
  );
}
