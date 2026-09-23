/**
 * Daily notification scheduler.
 * Reads config from data/schedule-config.json, runs at the configured
 * time each day using node-cron, and sends renewal reminders to all
 * members expiring within the configured window.
 * Email is sent via Brevo Transactional API (HTTP). Logs are stored in Neon DB.
 */
import cron from "node-cron";
import crypto from "node:crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { logger } from "./lib/logger.js";
import {
  db, membersTable, notificationLogsTable, appSettingsTable,
  promoRunsTable, promoDeliveriesTable,
  eq, and, or, gte, lte, lt, inArray, isNull, sql,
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

export type PromoAudience = PromoScheduleConfig["audience"];

const promoMemberSelection = {
  id: membersTable.id,
  employeeNo: membersTable.employeeNo,
  name: membersTable.name,
  phone: membersTable.phone,
  email: membersTable.email,
  packageName: membersTable.packageName,
  endDate: membersTable.endDate,
} as const;

export const PROMO_MEMBER_FIELDS = [
  "id",
  "employeeNo",
  "name",
  "phone",
  "email",
  "packageName",
  "endDate",
] as const;

export interface PromoAudienceMeasurement {
  audience: PromoAudience;
  rowCount: number;
  payloadBytes: number;
  fields: readonly string[];
}

function promoAudienceFilter(audience: PromoAudience, today: string) {
  if (audience === "active") {
    return or(eq(membersTable.endDate, ""), gte(membersTable.endDate, today));
  }
  if (audience === "expired") {
    return and(lt(membersTable.endDate, today), sql`${membersTable.endDate} <> ''`);
  }
  return undefined;
}

export async function loadPromoAudience(audience: PromoAudience): Promise<RenewalMember[]> {
  const today = new Date().toISOString().slice(0, 10);
  const baseQuery = db.select(promoMemberSelection).from(membersTable);
  const filter = promoAudienceFilter(audience, today);
  const rows = filter ? await baseQuery.where(filter) : await baseQuery;
  return rows.map((row) => ({
    id: row.id,
    employeeNo: row.employeeNo,
    name: row.name,
    phone: row.phone,
    email: row.email,
    packageName: row.packageName,
    endDate: row.endDate,
  }));
}

export async function measurePromoAudience(audience: PromoAudience): Promise<PromoAudienceMeasurement> {
  const rows = await loadPromoAudience(audience);
  const payloadBytes = Buffer.byteLength(JSON.stringify(rows), "utf8");
  return {
    audience,
    rowCount: rows.length,
    payloadBytes,
    fields: PROMO_MEMBER_FIELDS,
  };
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

export type PromoJobResult = {
  sent: number; failed: number; skipped: number;
};

/**
 * Completed promo history is retained for 90 days for operational review.
 * Only fully completed runs are eligible; failed, partial, running, leased,
 * and otherwise retryable delivery state is retained indefinitely.
 */
export const PROMO_HISTORY_RETENTION_DAYS = 90;

export interface PromoHistoryCleanupResult {
  cutoff: Date;
  runsDeleted: number;
  deliveriesDeleted: number;
}

type PromoCleanupDatabase = Pick<typeof db, "transaction">;

/**
 * Remove old, terminal promo history without touching notification logs or
 * schedule configuration. The parent rows are locked while their deliveries
 * and run rows are deleted so concurrent workers cannot observe a partial
 * cleanup.
 */
export async function cleanupPromoHistory(
  now: Date = new Date(),
  database: PromoCleanupDatabase = db,
): Promise<PromoHistoryCleanupResult> {
  const cutoff = new Date(
    now.getTime() - PROMO_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );

  const result = await database.transaction(async (tx) => {
    const eligibleRuns = await tx.execute<{ id: string }>(sql`
      SELECT r.id
      FROM promo_runs AS r
      WHERE r.status = 'completed'
        AND r.completed_at IS NOT NULL
        AND r.completed_at < ${cutoff}
        AND NOT EXISTS (
          SELECT 1
          FROM promo_deliveries AS d
          WHERE d.run_id = r.id
            AND (
              d.status NOT IN ('sent', 'skipped')
              OR d.lease_until IS NOT NULL
            )
        )
      FOR UPDATE
    `);
    const runIds = eligibleRuns.rows.map((row) => row.id);
    if (runIds.length === 0) {
      return { runsDeleted: 0, deliveriesDeleted: 0 };
    }

    const deletedDeliveries = await tx.delete(promoDeliveriesTable)
      .where(inArray(promoDeliveriesTable.runId, runIds))
      .returning({ id: promoDeliveriesTable.id });
    const deletedRuns = await tx.delete(promoRunsTable)
      .where(inArray(promoRunsTable.id, runIds))
      .returning({ id: promoRunsTable.id });

    return {
      runsDeleted: deletedRuns.length,
      deliveriesDeleted: deletedDeliveries.length,
    };
  });

  const cleanupResult = { cutoff, ...result };
  logger.info(cleanupResult, "Promo history cleanup complete");
  return cleanupResult;
}

export interface PromoJobOptions {
  /** Stable key for a cron slot. Manual runs should omit this to create a new run. */
  runKey?: string;
  scheduledAt?: Date;
}

const PROMO_DELIVERY_LEASE_MS = 10 * 60 * 1000;

/**
 * Providers use this key to recognize a retry of the same promo channel.
 * Hashing keeps the key stable across workers while producing the UUID format
 * required by Brevo's idempotency header.
 */
export function promoChannelIdempotencyKey(
  runId: string,
  memberId: string,
  channel: "email" | "sms",
): string {
  const bytes = crypto.createHash("sha256")
    .update(`promo:${runId}:${memberId}:${channel}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The same scheduled slot must resolve to the same run on every API instance. */
export function promoRunKeyForSchedule(scheduledAt: Date = new Date()): string {
  return `scheduled:${scheduledAt.toISOString().slice(0, 16)}`;
}

let activePromoRun: Promise<PromoJobResult> | null = null;

export async function runPromoJob(
  overrideConfig?: Partial<PromoScheduleConfig>,
  options: PromoJobOptions = {},
): Promise<PromoJobResult> {
  if (activePromoRun) return activePromoRun;

  const run = runPromoJobInternal(overrideConfig, options);
  activePromoRun = run;
  try {
    return await run;
  } finally {
    if (activePromoRun === run) activePromoRun = null;
  }
}

async function getOrCreatePromoRun(
  config: PromoScheduleConfig,
  options: PromoJobOptions,
): Promise<typeof promoRunsTable.$inferSelect> {
  const scheduledAt = options.scheduledAt ?? new Date();
  const runKey = options.runKey ?? `manual:${crypto.randomUUID()}`;
  await db.insert(promoRunsTable).values({
    id: crypto.randomUUID(),
    runKey,
    scheduledAt,
    audience: config.audience,
    channels: config.channels,
    subject: config.subject,
    message: config.message,
  }).onConflictDoNothing({ target: promoRunsTable.runKey });

  const rows = await db.select().from(promoRunsTable)
    .where(eq(promoRunsTable.runKey, runKey))
    .limit(1);
  if (!rows[0]) throw new Error(`Unable to create promo run ${runKey}`);
  return rows[0];
}

async function getOrCreatePromoDelivery(runId: string, memberId: string) {
  await db.insert(promoDeliveriesTable).values({
    id: crypto.randomUUID(),
    runId,
    memberId,
  }).onConflictDoNothing({
    target: [promoDeliveriesTable.runId, promoDeliveriesTable.memberId],
  });

  const rows = await db.select().from(promoDeliveriesTable).where(and(
    eq(promoDeliveriesTable.runId, runId),
    eq(promoDeliveriesTable.memberId, memberId),
  )).limit(1);
  if (!rows[0]) throw new Error(`Unable to create promo delivery for ${memberId}`);
  return rows[0];
}

/**
 * Claim a member for delivery with a short lease. The conditional update is
 * the cross-process single-flight guard; an expired lease makes a crashed
 * attempt retryable.
 */
async function claimPromoDelivery(deliveryId: string) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + PROMO_DELIVERY_LEASE_MS);
  const rows = await db.update(promoDeliveriesTable).set({
    status: "sending",
    attempts: sql`${promoDeliveriesTable.attempts} + 1`,
    leaseUntil,
    updatedAt: now,
  }).where(and(
    eq(promoDeliveriesTable.id, deliveryId),
    sql`${promoDeliveriesTable.status} NOT IN ('sent', 'skipped')`,
    or(isNull(promoDeliveriesTable.leaseUntil), lt(promoDeliveriesTable.leaseUntil, now)),
  )).returning();
  return rows[0] ?? null;
}

async function finalizePromoRun(runId: string, expectedDeliveries: number): Promise<PromoJobResult | null> {
  const deliveries = await db.select({
    status: promoDeliveriesTable.status,
  }).from(promoDeliveriesTable).where(eq(promoDeliveriesTable.runId, runId));

  // A competing worker may still own a leased member. Let that worker (or a
  // later retry after its lease expires) publish the durable run summary.
  if (deliveries.length < expectedDeliveries || deliveries.some((delivery) =>
    delivery.status === "pending" || delivery.status === "sending"
  )) {
    return null;
  }

  const summary: PromoJobResult = {
    sent: deliveries.filter((delivery) =>
      delivery.status === "sent" || delivery.status === "partial"
    ).length,
    failed: deliveries.filter((delivery) => delivery.status === "failed").length,
    skipped: deliveries.filter((delivery) => delivery.status === "skipped").length,
  };
  const status = summary.failed > 0 && summary.sent === 0
    ? "failed"
    : summary.failed > 0 ? "partial" : "completed";
  await db.update(promoRunsTable).set({
    status,
    sent: summary.sent,
    failed: summary.failed,
    skipped: summary.skipped,
    completedAt: new Date(),
  }).where(eq(promoRunsTable.id, runId));
  return summary;
}

async function runPromoJobInternal(
  overrideConfig?: Partial<PromoScheduleConfig>,
  options: PromoJobOptions = {},
): Promise<PromoJobResult> {
  const requestedConfig = { ...(await readPromoScheduleConfig()), ...overrideConfig };
  const run = await getOrCreatePromoRun(requestedConfig, options);
  // A retry uses the original snapshot, even if the schedule was edited after
  // the process that started this run went down.
  const config: PromoScheduleConfig = {
    ...requestedConfig,
    audience: run.audience as PromoAudience,
    channels: (run.channels ?? []) as ("email" | "sms")[],
    subject: run.subject,
    message: run.message,
  };
  const gymName = await import("./lib/notifications.js").then((m) => m.getGymName());
  const rows = await loadPromoAudience(config.audience);
  const payloadBytes = Buffer.byteLength(JSON.stringify(rows), "utf8");

  logger.info({
    count: rows.length,
    audience: config.audience,
    payloadBytes,
    selectedFields: PROMO_MEMBER_FIELDS,
  }, "Promo job: sending bulk broadcast");

  let sent = 0, failed = 0, skipped = 0;

  for (const row of rows) {
    const member = row;
    const delivery = await getOrCreatePromoDelivery(run.id, member.id);
    const pendingChannels = config.channels.filter((channel) =>
      channel === "email" ? !delivery.emailSent : !delivery.smsSent
    );

    // An empty channel override is still reported through the old skipped path,
    // but it is recorded so a restart does not turn it into a send attempt.
    if (config.channels.length === 0) {
      skipped++;
      await db.update(promoDeliveriesTable).set({
        status: "skipped",
        leaseUntil: null,
        updatedAt: new Date(),
      }).where(eq(promoDeliveriesTable.id, delivery.id));
      await appendLog({
        id: `promo-${run.id}-${member.id}-${delivery.attempts}`,
        memberId: member.id, memberName: member.name,
        channels: config.channels, sentAt: new Date().toISOString(),
        status: "partial",
        notificationType: "promo_schedule",
      });
      continue;
    }

    if (pendingChannels.length === 0) {
      skipped++;
      if (delivery.status !== "sent") {
        await db.update(promoDeliveriesTable).set({
          status: "sent",
          leaseUntil: null,
          sentAt: delivery.sentAt ?? new Date(),
          updatedAt: new Date(),
        }).where(eq(promoDeliveriesTable.id, delivery.id));
      }
      continue;
    }

    const claimed = await claimPromoDelivery(delivery.id);
    if (!claimed) {
      skipped++;
      continue;
    }

    const rendered = (tpl: string) =>
      tpl
        .replace(/\{name\}/gi,        member.name || "Member")
        .replace(/\{package\}/gi,     member.packageName || "membership")
        .replace(/\{employee_no\}/gi, member.employeeNo || "")
        .replace(/\{gym_name\}/gi,    gymName);

    let result: Awaited<ReturnType<typeof sendRenewalReminder>>;
    try {
      const idempotencyKeys = Object.fromEntries(
        pendingChannels.map((channel) => [
          channel,
          promoChannelIdempotencyKey(run.id, member.id, channel),
        ]),
      ) as Partial<Record<"email" | "sms", string>>;
      result = await sendRenewalReminder(
        member,
        pendingChannels,
        rendered(config.subject),
        rendered(config.message),
        { idempotencyKeys },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result = {
        memberId: member.id,
        name: member.name,
        emailOk: pendingChannels.includes("email") ? false : undefined,
        emailError: pendingChannels.includes("email") ? message : undefined,
        smsOk: pendingChannels.includes("sms") ? false : undefined,
        smsError: pendingChannels.includes("sms") ? message : undefined,
      };
    }

    const emailSent = delivery.emailSent || (
      pendingChannels.includes("email") && result.emailOk === true
    );
    const smsSent = delivery.smsSent || (
      pendingChannels.includes("sms") && result.smsOk === true
    );
    const anyOk = pendingChannels.some((channel) =>
      channel === "email" ? result.emailOk === true : result.smsOk === true
    );
    const allFail = pendingChannels.every((channel) =>
      channel === "email" ? result.emailOk !== true : result.smsOk !== true
    );
    const deliveryStatus: "sent" | "partial" | "failed" =
      config.channels.every((channel) => channel === "email" ? emailSent : smsSent)
        ? "sent"
        : anyOk ? "partial" : "failed";
    const status: "ok" | "partial" | "failed" =
      deliveryStatus === "sent" ? "ok" : deliveryStatus;

    if (anyOk) sent++; else if (allFail) failed++; else skipped++;

    await db.update(promoDeliveriesTable).set({
      status: deliveryStatus,
      emailSent,
      smsSent,
      lastError: deliveryStatus === "sent"
        ? null
        : [result.emailError, result.smsError].filter(Boolean).join("; ") || null,
      leaseUntil: null,
      sentAt: deliveryStatus === "sent" ? new Date() : delivery.sentAt,
      updatedAt: new Date(),
    }).where(eq(promoDeliveriesTable.id, delivery.id));

    await appendLog({
      id: `promo-${run.id}-${member.id}-${claimed.attempts}`,
      memberId: member.id, memberName: member.name,
      channels: config.channels, sentAt: new Date().toISOString(),
      status, emailOk: result.emailOk,
      error: result.emailError ?? result.smsError,
      waOk: result.smsOk, waError: result.smsError,
      notificationType: "promo_schedule",
    });

    await new Promise((r) => setTimeout(r, 200));
  }

  const durableSummary = await finalizePromoRun(run.id, rows.length);
  if (durableSummary) {
    const updated = await readPromoScheduleConfig();
    updated.lastRun = new Date().toISOString();
    updated.lastRunCount = durableSummary.sent;
    updated.lastRunStatus = durableSummary.sent > 0
      ? "ok"
      : durableSummary.failed > 0 ? "failed" : "ok";
    await writePromoScheduleConfig(updated);
  }

  logger.info({ sent, failed, skipped }, "Promo job: complete");
  return { sent, failed, skipped };
}

/* ── Promo cron singleton ─────────────────────────────────────────────────── */

let promoTask: ReturnType<typeof cron.schedule> | null = null;
let promoCleanupTask: ReturnType<typeof cron.schedule> | null = null;

export async function initPromoScheduler(): Promise<void> {
  if (promoCleanupTask) { promoCleanupTask.stop(); promoCleanupTask = null; }
  try {
    await cleanupPromoHistory();
  } catch (err) {
    logger.error({ err }, "Promo history cleanup failed");
  }
  promoCleanupTask = cron.schedule("17 3 * * *", async () => {
    try {
      await cleanupPromoHistory();
    } catch (err) {
      logger.error({ err }, "Promo history cleanup failed");
    }
  });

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
    const scheduledAt = new Date();
    try {
      await runPromoJob(undefined, {
        runKey: promoRunKeyForSchedule(scheduledAt),
        scheduledAt,
      });
    } catch (err) {
      logger.error({ err }, "Promo scheduler: error");
    }
  });
  logger.info({ hour: config.hour, minute: config.minute, daysOfWeek: config.daysOfWeek }, "Promo scheduler: started");
}

export async function restartPromoScheduler(): Promise<void> {
  if (promoTask) { promoTask.stop(); promoTask = null; }
  if (promoCleanupTask) { promoCleanupTask.stop(); promoCleanupTask = null; }
  await initPromoScheduler();
}
