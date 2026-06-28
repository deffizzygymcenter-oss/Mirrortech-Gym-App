/**
 * Daily notification scheduler.
 * Reads config from data/schedule-config.json, runs at the configured
 * time each day using node-cron, and sends renewal reminders to all
 * members expiring within the configured window.
 */
import cron from "node-cron";
import fs from "fs";
import path from "path";
import nodemailer from "nodemailer";
import { fileURLToPath } from "url";
import { logger } from "./lib/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../data");
const MEMBERS_FILE = path.join(DATA_DIR, "members.json");
const LOG_FILE = path.join(DATA_DIR, "notifications-log.json");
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
}

const DEFAULT_CONFIG: ScheduleConfig = {
  enabled: false,
  hour: 8,
  minute: 0,
  days: 7,
  channels: ["email", "whatsapp"],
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

/* ── Data helpers ──────────────────────────────────────────────────────── */

function readMembers(): Member[] {
  try {
    if (!fs.existsSync(MEMBERS_FILE)) return [];
    return JSON.parse(fs.readFileSync(MEMBERS_FILE, "utf8")) as Member[];
  } catch {
    return [];
  }
}

function readLog(): NotifLog[] {
  try {
    if (!fs.existsSync(LOG_FILE)) return [];
    return JSON.parse(fs.readFileSync(LOG_FILE, "utf8")) as NotifLog[];
  } catch {
    return [];
  }
}

function appendLog(entry: NotifLog): void {
  const log = readLog();
  log.unshift(entry);
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOG_FILE, JSON.stringify(log.slice(0, 500), null, 2));
}

function daysUntil(dateStr: string): number {
  const exp = new Date(dateStr);
  exp.setHours(23, 59, 59, 999);
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

function renderTemplate(tpl: string, member: Member): string {
  const days = daysUntil(member.endDate);
  const expDate = member.endDate
    ? new Date(member.endDate).toLocaleDateString("en-PH", {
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

/* ── Senders ───────────────────────────────────────────────────────────── */

async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;
  if (!host || !user || !pass) throw new Error("SMTP not configured");
  if (!to || !to.includes("@")) throw new Error("Invalid email address");
  const transporter = nodemailer.createTransport({
    host, port, secure: port === 465,
    auth: { user, pass },
    tls: { rejectUnauthorized: false },
  });
  await transporter.sendMail({
    from: `"iSHIELD Gym" <${from}>`,
    to,
    subject,
    text,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;background:#0a0a0f;color:#e2e8f0">
      <div style="border-bottom:2px solid #00ffff33;padding-bottom:16px;margin-bottom:20px">
        <h1 style="color:#00ffff;font-size:18px;letter-spacing:.2em;text-transform:uppercase;margin:0">iSHIELD GYM &amp; FITNESS CENTER</h1>
        <p style="color:#64748b;font-size:11px;margin:4px 0 0">Membership Renewal Notice</p>
      </div>
      <div style="white-space:pre-wrap;line-height:1.7;color:#cbd5e1;font-size:14px">${text.replace(/</g, "&lt;")}</div>
      <div style="border-top:1px solid #1e293b;margin-top:24px;padding-top:12px;font-size:10px;color:#475569">
        iSHIELD Gym Management System · This is an automated notification.
      </div>
    </div>`,
  });
}

async function sendWhatsApp(phone: string, message: string): Promise<void> {
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned) throw new Error("No phone number");
  const fonnteToken = process.env.FONNTE_TOKEN;
  if (fonnteToken) {
    const res = await fetch("https://api.fonnte.com/send", {
      method: "POST",
      headers: { Authorization: fonnteToken, "Content-Type": "application/json" },
      body: JSON.stringify({ target: cleaned, message, typing: true, delay: 2 }),
    });
    if (!res.ok) throw new Error(`Fonnte error ${res.status}`);
    const json = (await res.json()) as { status?: boolean; reason?: string };
    if (json.status === false) throw new Error(json.reason || "Fonnte rejected");
    return;
  }
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (sid && token && from) {
    const body = new URLSearchParams({ From: `whatsapp:${from}`, To: `whatsapp:+${cleaned}`, Body: message });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
    if (!res.ok) throw new Error(`Twilio error ${res.status}`);
    return;
  }
  throw new Error("WhatsApp not configured");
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

  const members = readMembers().filter((m) => {
    if (!m.endDate) return false;
    const exp = new Date(m.endDate);
    return exp >= now && exp <= cutoff;
  });

  logger.info({ count: members.length, days: config.days }, "Scheduler: sending renewal reminders");

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const member of members) {
    const renderedMsg = renderTemplate(config.message, member);
    const renderedSubject = renderTemplate(config.subject, member);

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    let waOk: boolean | undefined;
    let waError: string | undefined;

    if (config.channels.includes("email")) {
      if (!member.email) {
        emailError = "No email on file";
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
      if (!member.phone) {
        waError = "No phone on file";
      } else {
        try {
          await sendWhatsApp(member.phone, renderedMsg);
          waOk = true;
        } catch (e) {
          waError = (e as Error).message;
        }
      }
    }

    const anyOk = emailOk || waOk;
    const allFailed =
      (!config.channels.includes("email") || emailError) &&
      (!config.channels.includes("whatsapp") || waError);

    if (anyOk) sent++;
    else if (allFailed) failed++;
    else skipped++;

    appendLog({
      id: `sched-${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels: config.channels,
      sentAt: new Date().toISOString(),
      status: anyOk ? (allFailed ? "partial" : "ok") : "failed",
      emailOk,
      waOk,
      error: emailError || waError,
    });

    await new Promise((r) => setTimeout(r, 150));
  }

  /* update lastRun */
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
