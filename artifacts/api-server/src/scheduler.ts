/**
 * Daily notification scheduler.
 * Reads config from data/schedule-config.json, runs at the configured
 * time each day using node-cron, and sends renewal reminders to all
 * members expiring within the configured window.
 * Email is sent via Brevo Transactional API (HTTP). Logs are stored in Neon DB.
 */
import cron from "node-cron";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { logger } from "./lib/logger.js";
import {
  db, membersTable, notificationLogsTable, appSettingsTable,
  eq, and, gte, lte,
} from "@workspace/db";
import { sendRenewalReminder, type RenewalMember } from "./lib/notifications.js";
import { sendSms, isSmsConfigured } from "./lib/sms.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../data");
const SCHEDULE_FILE = path.join(DATA_DIR, "schedule-config.json");

/* ── Types ─────────────────────────────────────────────────────────────── */

export interface ScheduleConfig {
  enabled: boolean;
  hour: number;
  minute: number;
  days: number;
  /** Days of week to fire (0=Sun … 6=Sat). Empty array = every day. */
  daysOfWeek?: number[];
  channels: ("email" | "sms")[];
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
  notificationType?: string;
}

const DEFAULT_CONFIG: ScheduleConfig = {
  enabled: false,
  hour: 8,
  minute: 0,
  days: 7,
  daysOfWeek: [],
  channels: ["email", "sms"],
  message:
    "Hi {name}! 👋\n\nThis is a friendly reminder from Deffizzy Gym & Fitness Center.\n\nYour *{package}* membership expires on *{expiry_date}* — only *{days} day(s)* left!\n\nPlease visit us or contact our staff to renew and avoid losing access.\n\nThank you for being part of the Deffizzy family! 💪",
  subject: "Membership Renewal Reminder — {name}",
  lastRun: null,
  lastRunCount: 0,
  lastRunStatus: null,
};

/* ── Config helpers ─────────────────────────────────────────────────────── */

/** Replace stale "whatsapp" entries with "sms" and ensure at least one channel is set. */
function healChannels(channels: string[] | undefined): ("email" | "sms")[] {
  const healed = (channels ?? [])
    .map((c) => (c === "whatsapp" ? "sms" : c))
    .filter((c): c is "email" | "sms" => c === "email" || c === "sms");
  // Always have at least sms if nothing valid remains
  return healed.length ? healed : ["email", "sms"];
}

/** Read schedule config from DB (primary) with JSON file as fallback for local dev / first boot. */
export async function readScheduleConfig(): Promise<ScheduleConfig> {
  try {
    const rows = await db.select({ scheduleConfig: appSettingsTable.scheduleConfig })
      .from(appSettingsTable).where(eq(appSettingsTable.id, "global")).limit(1);
    if (rows.length && rows[0].scheduleConfig) {
      const raw = rows[0].scheduleConfig as Partial<ScheduleConfig>;
      return { ...DEFAULT_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* fall through to file */ }
  // Fallback: JSON file (local dev / migration path)
  try {
    if (fs.existsSync(SCHEDULE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SCHEDULE_FILE, "utf8")) as Partial<ScheduleConfig>;
      return { ...DEFAULT_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_CONFIG };
}

/** Persist schedule config to DB so it survives Render redeploys. */
export async function writeScheduleConfig(config: ScheduleConfig): Promise<void> {
  await db.insert(appSettingsTable)
    .values({ id: "global", scheduleConfig: config as unknown as Record<string, unknown> })
    .onConflictDoUpdate({
      target: appSettingsTable.id,
      set: { scheduleConfig: config as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

export function computeNextRun(config: ScheduleConfig): string | null {
  if (!config.enabled) return null;
  const now = new Date();
  const dows = config.daysOfWeek ?? [];
  for (let d = 0; d <= 7; d++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + d);
    candidate.setHours(config.hour, config.minute, 0, 0);
    if (candidate <= now) continue;
    if (dows.length === 0 || dows.includes(candidate.getDay())) return candidate.toISOString();
  }
  return null;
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
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      notificationType: (entry.notificationType ?? "reminder") as any,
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
  const config = { ...(await readScheduleConfig()), ...overrideConfig };
  const now = new Date();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + config.days);
  cutoff.setHours(23, 59, 59, 999);

  const startDate = now.toISOString().slice(0, 10);
  const endDate = cutoff.toISOString().slice(0, 10);
  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    phone: membersTable.phone,
    email: membersTable.email,
    packageName: membersTable.packageName,
    startDate: membersTable.startDate,
    endDate: membersTable.endDate,
  }).from(membersTable).where(and(
    gte(membersTable.endDate, startDate),
    lte(membersTable.endDate, endDate),
  ));
  const members: Member[] = rows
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

  for (const member of members) {
    const renderedMsg = renderTemplate(config.message, member);
    const renderedSubject = renderTemplate(config.subject, member);

    // sendRenewalReminder handles email + sms natively
    const result = await sendRenewalReminder(
      member as RenewalMember,
      config.channels,
      renderedSubject,
      renderedMsg
    );

    const emailOk = result.emailOk;
    const emailError = result.emailError;
    const smsOk = result.smsOk;
    const smsError = result.smsError;

    const activeChannels = config.channels;
    const oks = [
      activeChannels.includes("email") ? emailOk : undefined,
      activeChannels.includes("sms") ? smsOk : undefined,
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
      error: emailError ?? smsError,
      waOk: smsOk,
      waError: smsError,
    });

    await new Promise((r) => setTimeout(r, 150));
  }

  const updated = await readScheduleConfig();
  updated.lastRun = new Date().toISOString();
  updated.lastRunCount = sent;
  updated.lastRunStatus = sent > 0 ? "ok" : failed > 0 ? "failed" : "ok";
  await writeScheduleConfig(updated);

  logger.info({ sent, failed, skipped }, "Scheduler: job complete");
  return { sent, failed, skipped };
}

/* ══════════════════════════════════════════════════════════════════════════
   BIRTHDAY SCHEDULER
   ══════════════════════════════════════════════════════════════════════════ */

const BIRTHDAY_FILE = path.join(DATA_DIR, "birthday-config.json");
const PAYMENT_FILE  = path.join(DATA_DIR, "payment-config.json");

export interface BirthdayConfig {
  enabled: boolean;
  hour: number;
  minute: number;
  /** Days of week to fire (0=Sun … 6=Sat). Empty array = every day. */
  daysOfWeek?: number[];
  channels: ("email" | "sms")[];
  message: string;
  subject: string;
  lastRun: string | null;
  lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

export interface PaymentConfig {
  enabled: boolean;
  channels: ("email" | "sms")[];
  message: string;
  subject: string;
}

const DEFAULT_BIRTHDAY_CONFIG: BirthdayConfig = {
  enabled: false,
  hour: 8,
  minute: 0,
  daysOfWeek: [],
  channels: ["email", "sms"],
  message: "🎂 Happy Birthday {name}!\n\nWishing you a wonderful birthday from all of us at Deffizzy Gym & Fitness Center! 🎉\n\nAs a birthday gift, show this message at the front desk for a free guest pass today.\n\nKeep crushing those fitness goals! 💪\n\n— The Deffizzy Gym Team",
  subject: "Happy Birthday {name}! 🎂 From Deffizzy Gym",
  lastRun: null,
  lastRunCount: 0,
  lastRunStatus: null,
};

const DEFAULT_PAYMENT_CONFIG: PaymentConfig = {
  enabled: true,
  channels: ["email", "sms"],
  message: "Hi {name}! 🏋️\n\nThank you for your payment at Deffizzy Gym & Fitness Center.\n\n💳 Receipt:\n• Package: {package}\n• Amount: GHS {amount}\n• Method: {method}\n• Ref: {ref}\n• Valid Until: {expiry_date}\n\nThank you for choosing Deffizzy Gym! 💪",
  subject: "Payment Receipt — Deffizzy Gym",
};

export async function readBirthdayConfig(): Promise<BirthdayConfig> {
  try {
    const rows = await db.select({ birthdayConfig: appSettingsTable.birthdayConfig })
      .from(appSettingsTable).where(eq(appSettingsTable.id, "global")).limit(1);
    if (rows.length && rows[0].birthdayConfig) {
      const raw = rows[0].birthdayConfig as Partial<BirthdayConfig>;
      return { ...DEFAULT_BIRTHDAY_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* fall through */ }
  try {
    if (fs.existsSync(BIRTHDAY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(BIRTHDAY_FILE, "utf8")) as Partial<BirthdayConfig>;
      return { ...DEFAULT_BIRTHDAY_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_BIRTHDAY_CONFIG };
}

export async function writeBirthdayConfig(c: BirthdayConfig): Promise<void> {
  await db.insert(appSettingsTable)
    .values({ id: "global", birthdayConfig: c as unknown as Record<string, unknown> })
    .onConflictDoUpdate({
      target: appSettingsTable.id,
      set: { birthdayConfig: c as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

export async function readPaymentConfig(): Promise<PaymentConfig> {
  try {
    const rows = await db.select({ paymentConfig: appSettingsTable.paymentConfig })
      .from(appSettingsTable).where(eq(appSettingsTable.id, "global")).limit(1);
    if (rows.length && rows[0].paymentConfig) {
      const raw = rows[0].paymentConfig as Partial<PaymentConfig>;
      return { ...DEFAULT_PAYMENT_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* fall through */ }
  try {
    if (fs.existsSync(PAYMENT_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PAYMENT_FILE, "utf8")) as Partial<PaymentConfig>;
      return { ...DEFAULT_PAYMENT_CONFIG, ...raw, channels: healChannels(raw.channels) };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_PAYMENT_CONFIG };
}

export async function writePaymentConfig(c: PaymentConfig): Promise<void> {
  await db.insert(appSettingsTable)
    .values({ id: "global", paymentConfig: c as unknown as Record<string, unknown> })
    .onConflictDoUpdate({
      target: appSettingsTable.id,
      set: { paymentConfig: c as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

function renderBirthdayTemplate(tpl: string, member: Member): string {
  return tpl
    .replace(/\{name\}/gi, member.name || "Member")
    .replace(/\{package\}/gi, member.packageName || "membership")
    .replace(/\{employee_no\}/gi, member.employeeNo || "")
    .replace(/\{phone\}/gi, member.phone || "");
}

function isBirthdayToday(dateOfBirth: string): boolean {
  if (!dateOfBirth) return false;
  const today = new Date();
  const dob = new Date(dateOfBirth);
  return dob.getMonth() === today.getMonth() && dob.getDate() === today.getDate();
}

export async function runBirthdayJob(overrideConfig?: Partial<BirthdayConfig>): Promise<{
  sent: number; failed: number; skipped: number;
}> {
  const config = { ...(await readBirthdayConfig()), ...overrideConfig };
  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    phone: membersTable.phone,
    email: membersTable.email,
    packageName: membersTable.packageName,
    startDate: membersTable.startDate,
    endDate: membersTable.endDate,
    dateOfBirth: membersTable.dateOfBirth,
  }).from(membersTable);

  // Members whose birthday is today
  const members = rows.filter((m) => isBirthdayToday((m as unknown as Record<string, string>).dateOfBirth ?? ""));

  logger.info({ count: members.length }, "Birthday job: sending greetings");

  let sent = 0, failed = 0, skipped = 0;

  for (const row of members) {
    const member: Member = {
      id: row.id, employeeNo: row.employeeNo, name: row.name,
      phone: row.phone, email: row.email,
      packageName: row.packageName, startDate: row.startDate, endDate: row.endDate,
    };
    const renderedMsg = renderBirthdayTemplate(config.message, member);
    const renderedSubject = renderBirthdayTemplate(config.subject, member);

    let emailOk: boolean | undefined, emailError: string | undefined;
    let waOk: boolean | undefined, waError: string | undefined;

    if (config.channels.includes("email")) {
      if (!member.email) { emailError = "No email on file"; }
      else {
        try {
          const { sendEmail, isEmailConfigured } = await import("./lib/email.js");
          if (!isEmailConfigured()) { emailError = "BREVO_API_KEY not configured"; }
          else { await sendEmail(member.email, renderedSubject, renderedMsg); emailOk = true; }
        } catch (e) { emailError = (e as Error).message; }
      }
    }

    if (config.channels.includes("sms")) {
      if (!member.phone) { waError = "No phone on file"; }
      else {
        try {
          const { sendSms } = await import("./lib/sms.js");
          const result = await sendSms(member.phone, renderedMsg);
          waOk = result.ok;
          waError = result.error;
        } catch (e) { waError = (e as Error).message; }
      }
    }

    const oks = [
      config.channels.includes("email") ? emailOk : undefined,
      config.channels.includes("sms") ? waOk : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const allOk = oks.length > 0 && oks.every(Boolean);
    const allFailed = oks.length > 0 && oks.every((ok) => !ok);
    const status: "ok" | "partial" | "failed" = allOk ? "ok" : allFailed ? "failed" : "partial";
    if (oks.some(Boolean)) sent++; else if (allFailed) failed++; else skipped++;

    await appendLog({
      id: `bday-${Date.now()}-${member.id}`,
      memberId: member.id, memberName: member.name,
      channels: config.channels, sentAt: new Date().toISOString(),
      status, emailOk, error: emailError, waOk, waError,
    });
    await new Promise((r) => setTimeout(r, 150));
  }

  const updated = await readBirthdayConfig();
  updated.lastRun = new Date().toISOString();
  updated.lastRunCount = sent;
  updated.lastRunStatus = sent > 0 ? "ok" : failed > 0 ? "failed" : "ok";
  await writeBirthdayConfig(updated);

  logger.info({ sent, failed, skipped }, "Birthday job: complete");
  return { sent, failed, skipped };
}

/* ── Cron singleton ────────────────────────────────────────────────────── */

let currentTask: ReturnType<typeof cron.schedule> | null = null;

export async function initScheduler(): Promise<void> {
  const config = await readScheduleConfig();
  if (!config.enabled) {
    logger.info("Scheduler: disabled, not starting");
    return;
  }
  startCronJob(config);
}

export async function restartScheduler(): Promise<void> {
  if (currentTask) { currentTask.stop(); currentTask = null; }
  await initScheduler();
}

/* ── Birthday cron singleton ────────────────────────────────────────────── */

let birthdayTask: ReturnType<typeof cron.schedule> | null = null;

export async function initBirthdayScheduler(): Promise<void> {
  const config = await readBirthdayConfig();
  if (!config.enabled) { logger.info("Birthday scheduler: disabled"); return; }
  if (birthdayTask) { birthdayTask.stop(); birthdayTask = null; }
  const bdDow = (config.daysOfWeek ?? []).length > 0 ? config.daysOfWeek!.join(",") : "*";
  const expr = `${config.minute} ${config.hour} * * ${bdDow}`;
  if (!cron.validate(expr)) { logger.error({ expr }, "Birthday scheduler: invalid cron"); return; }
  birthdayTask = cron.schedule(expr, async () => {
    logger.info("Birthday scheduler: job triggered");
    try { await runBirthdayJob(); } catch (err) { logger.error({ err }, "Birthday scheduler: error"); }
  });
  logger.info({ hour: config.hour, minute: config.minute }, "Birthday scheduler: started");
}

export async function restartBirthdayScheduler(): Promise<void> {
  if (birthdayTask) { birthdayTask.stop(); birthdayTask = null; }
  await initBirthdayScheduler();
}

export function computeBirthdayNextRun(config: BirthdayConfig): string | null {
  if (!config.enabled) return null;
  const now = new Date();
  const dows = config.daysOfWeek ?? [];
  for (let d = 0; d <= 7; d++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + d);
    candidate.setHours(config.hour, config.minute, 0, 0);
    if (candidate <= now) continue;
    if (dows.length === 0 || dows.includes(candidate.getDay())) return candidate.toISOString();
  }
  return null;
}

function startCronJob(config: ScheduleConfig): void {
  const dowPart = (config.daysOfWeek ?? []).length > 0 ? config.daysOfWeek!.join(",") : "*";
  const expr = `${config.minute} ${config.hour} * * ${dowPart}`;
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

/* ══════════════════════════════════════════════════════════════════════════
   PROMO / EVENT BROADCAST SCHEDULER
   ══════════════════════════════════════════════════════════════════════════ */

export interface PromoScheduleConfig {
  enabled: boolean;
  hour: number;
  minute: number;
  /** Days of week to fire (0=Sun … 6=Sat). Must select at least one. */
  daysOfWeek: number[];
  channels: ("email" | "sms")[];
  audience: "all" | "active" | "expired";
  subject: string;
  message: string;
  lastRun: string | null;
  lastRunCount: number;
  lastRunStatus: "ok" | "partial" | "failed" | null;
}

const DEFAULT_PROMO_CONFIG: PromoScheduleConfig = {
  enabled: false,
  hour: 9,
  minute: 0,
  daysOfWeek: [1], // Monday
  channels: ["sms"],
  audience: "active",
  subject: "A Message from {gym_name}",
  message: "Dear {name},\n\nWe hope you are enjoying your fitness journey at {gym_name}.\n\nPlease stay tuned for exciting promotions and events coming your way.\n\nWarm regards,\nThe {gym_name} Team",
  lastRun: null,
  lastRunCount: 0,
  lastRunStatus: null,
};

export async function readPromoScheduleConfig(): Promise<PromoScheduleConfig> {
  try {
    const rows = await db.select({ promoScheduleConfig: appSettingsTable.promoScheduleConfig })
      .from(appSettingsTable).where(eq(appSettingsTable.id, "global")).limit(1);
    if (rows.length && rows[0].promoScheduleConfig) {
      const raw = rows[0].promoScheduleConfig as Partial<PromoScheduleConfig>;
      return { ...DEFAULT_PROMO_CONFIG, ...raw, channels: healChannels(raw.channels), daysOfWeek: (raw.daysOfWeek ?? DEFAULT_PROMO_CONFIG.daysOfWeek) };
    }
  } catch { /* fall through */ }
  return { ...DEFAULT_PROMO_CONFIG };
}

export async function writePromoScheduleConfig(c: PromoScheduleConfig): Promise<void> {
  await db.insert(appSettingsTable)
    .values({ id: "global", promoScheduleConfig: c as unknown as Record<string, unknown> })
    .onConflictDoUpdate({
      target: appSettingsTable.id,
      set: { promoScheduleConfig: c as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

export function computePromoNextRun(config: PromoScheduleConfig): string | null {
  if (!config.enabled || config.daysOfWeek.length === 0) return null;
  const now = new Date();
  for (let d = 0; d <= 7; d++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + d);
    candidate.setHours(config.hour, config.minute, 0, 0);
    if (candidate <= now) continue;
    if (config.daysOfWeek.includes(candidate.getDay())) return candidate.toISOString();
  }
  return null;
}

export async function runPromoJob(overrideConfig?: Partial<PromoScheduleConfig>): Promise<{
  sent: number; failed: number; skipped: number;
}> {
  const config = { ...(await readPromoScheduleConfig()), ...overrideConfig };
  const gymName = await import("./lib/notifications.js").then((m) => m.getGymName());
  const today = new Date().toISOString().slice(0, 10);

  const allRows = await db.select().from(membersTable);
  const rows = allRows.filter((m) => {
    if (config.audience === "active")  return m.endDate ? m.endDate >= today : true;
    if (config.audience === "expired") return m.endDate ? m.endDate < today : false;
    return true;
  });

  logger.info({ count: rows.length, audience: config.audience }, "Promo job: sending bulk broadcast");

  let sent = 0, failed = 0, skipped = 0;

  for (const row of rows) {
    const member: RenewalMember = {
      id: row.id, employeeNo: row.employeeNo, name: row.name,
      phone: row.phone, email: row.email,
      packageName: row.packageName, startDate: row.startDate, endDate: row.endDate,
    };
    const rendered = (tpl: string) =>
      tpl
        .replace(/\{name\}/gi,        member.name || "Member")
        .replace(/\{package\}/gi,     member.packageName || "membership")
        .replace(/\{employee_no\}/gi, member.employeeNo || "")
        .replace(/\{gym_name\}/gi,    gymName);

    const result = await sendRenewalReminder(member, config.channels, rendered(config.subject), rendered(config.message));

    const oks = [
      config.channels.includes("email") ? result.emailOk : undefined,
      config.channels.includes("sms")   ? result.smsOk   : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const anyOk   = oks.some(Boolean);
    const allFail = oks.length > 0 && oks.every((ok) => !ok);
    const allOk   = oks.length > 0 && oks.every(Boolean);
    const status: "ok" | "partial" | "failed" = allOk ? "ok" : allFail ? "failed" : "partial";

    if (anyOk) sent++; else if (allFail) failed++; else skipped++;

    await appendLog({
      id: `promo-${Date.now()}-${member.id}`,
      memberId: member.id, memberName: member.name,
      channels: config.channels, sentAt: new Date().toISOString(),
      status, emailOk: result.emailOk,
      error: result.emailError ?? result.smsError,
      waOk: result.smsOk, waError: result.smsError,
      notificationType: "promo_schedule",
    });

    await new Promise((r) => setTimeout(r, 200));
  }

  const updated = await readPromoScheduleConfig();
  updated.lastRun = new Date().toISOString();
  updated.lastRunCount = sent;
  updated.lastRunStatus = sent > 0 ? "ok" : failed > 0 ? "failed" : "ok";
  await writePromoScheduleConfig(updated);

  logger.info({ sent, failed, skipped }, "Promo job: complete");
  return { sent, failed, skipped };
}

/* ── Promo cron singleton ─────────────────────────────────────────────────── */

let promoTask: ReturnType<typeof cron.schedule> | null = null;

export async function initPromoScheduler(): Promise<void> {
  const config = await readPromoScheduleConfig();
  if (!config.enabled || config.daysOfWeek.length === 0) {
    logger.info("Promo scheduler: disabled or no days configured");
    return;
  }
  if (promoTask) { promoTask.stop(); promoTask = null; }
  const expr = `${config.minute} ${config.hour} * * ${config.daysOfWeek.join(",")}`;
  if (!cron.validate(expr)) { logger.error({ expr }, "Promo scheduler: invalid cron"); return; }
  promoTask = cron.schedule(expr, async () => {
    logger.info("Promo scheduler: job triggered");
    try { await runPromoJob(); } catch (err) { logger.error({ err }, "Promo scheduler: error"); }
  });
  logger.info({ hour: config.hour, minute: config.minute, daysOfWeek: config.daysOfWeek }, "Promo scheduler: started");
}

export async function restartPromoScheduler(): Promise<void> {
  if (promoTask) { promoTask.stop(); promoTask = null; }
  await initPromoScheduler();
}
