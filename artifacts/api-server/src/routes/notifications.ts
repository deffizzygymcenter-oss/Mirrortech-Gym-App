import { Router, type Request, type Response } from "express";
import {
  db, membersTable, notificationLogsTable, desc, and, or, gte, lte, lt, sql, inArray,
} from "@workspace/db";
import { isEmailConfigured } from "../lib/email.js";
import { isSmsConfigured } from "../lib/sms.js";
import { sendRenewalReminder, type RenewalMember } from "../lib/notifications.js";
import {
  readScheduleConfig, writeScheduleConfig, computeNextRun,
  runNotificationJob, restartScheduler, renderTemplate, appendLog,
  readBirthdayConfig, writeBirthdayConfig, computeBirthdayNextRun,
  runBirthdayJob, restartBirthdayScheduler,
  readPaymentConfig, writePaymentConfig,
  type ScheduleConfig, type BirthdayConfig, type PaymentConfig, type Member,
} from "../scheduler.js";
import { requireStaff } from "../lib/security.js";
import { isInRouteNamespace } from "../lib/route-namespace.js";

const router = Router();
router.use((req, res, next) => {
  if (!isInRouteNamespace(req.path, "/notifications")) {
    next();
    return;
  }
  requireStaff(req, res, next);
});

/* ── Types ─────────────────────────────────────────────────────────────── */

function daysUntil(dateStr: string): number {
  const exp = new Date(dateStr);
  exp.setHours(23, 59, 59, 999);
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

/* ── GET /api/notifications/config ─────────────────────────────────────── */
router.get("/notifications/config", async (_req: Request, res: Response) => {
  const emailOk = isEmailConfigured();
  const smsOk = isSmsConfigured();
  const gymName = await import("../lib/notifications.js").then((m) => m.getGymName());
  res.json({
    email: emailOk,
    sms: smsOk,
    gymName,
  });
});

/* ── GET /api/notifications/expiring?days=30 ───────────────────────────── */
router.get("/notifications/expiring", async (req: Request, res: Response) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + days);
  cutoff.setHours(23, 59, 59, 999);
  const now = new Date();

  const startDate = now.toISOString().slice(0, 10);
  const endDate = cutoff.toISOString().slice(0, 10);
  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    packageName: membersTable.packageName,
    endDate: membersTable.endDate,
  }).from(membersTable).where(and(
    gte(membersTable.endDate, startDate),
    lte(membersTable.endDate, endDate),
  ));
  const expiring = rows
    .map((m) => ({ ...m, daysLeft: daysUntil(m.endDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  res.json({ expiring, total: expiring.length, days });
});

/* ── GET /api/notifications/expired ───────────────────────────────────── */
router.get("/notifications/expired", async (_req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    packageName: membersTable.packageName,
    endDate: membersTable.endDate,
  }).from(membersTable).where(and(
    lt(membersTable.endDate, today),
    sql`${membersTable.endDate} <> ''`,
  ));
  const expired = rows
    .map((m) => ({ ...m, daysLeft: daysUntil(m.endDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  res.json({ expired, total: expired.length });
});

/* ── GET /api/notifications/log ─────────────────────────────────────────── */
router.get("/notifications/log", async (_req: Request, res: Response) => {
  const rows = await db.select({
    id: notificationLogsTable.id,
    memberId: notificationLogsTable.memberId,
    memberName: notificationLogsTable.memberName,
    channels: notificationLogsTable.channels,
    sentAt: notificationLogsTable.sentAt,
    status: notificationLogsTable.status,
    notificationType: notificationLogsTable.notificationType,
    emailOk: notificationLogsTable.emailOk,
    waOk: notificationLogsTable.waOk,
    error: notificationLogsTable.error,
    waError: notificationLogsTable.waError,
    waMessageId: notificationLogsTable.waMessageId,
  }).from(notificationLogsTable)
    .orderBy(desc(notificationLogsTable.sentAt))
    .limit(500);
  const log = rows.map((r) => ({
    ...r,
    sentAt: r.sentAt.toISOString(),
    channels: r.channels as string[],
  }));
  res.json({ log });
});

/* ── POST /api/notifications/send ───────────────────────────────────────── */
router.post("/notifications/send", async (req: Request, res: Response) => {
  const {
    memberIds,
    channels = ["email"],
    message,
    subject = "Membership Renewal Reminder — {name}",
  } = req.body as {
    memberIds: string[];
    channels: ("email" | "sms")[];
    message: string;
    subject?: string;
  };

  if (!memberIds?.length) return void res.status(400).json({ error: "No members selected" });
  if (!message?.trim()) return void res.status(400).json({ error: "Message template is required" });

  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    phone: membersTable.phone,
    email: membersTable.email,
    packageName: membersTable.packageName,
    startDate: membersTable.startDate,
    endDate: membersTable.endDate,
  }).from(membersTable).where(or(
    inArray(membersTable.id, memberIds),
    inArray(membersTable.employeeNo, memberIds),
  ));
  const membersById = new Map(rows.flatMap((row) => [
    [row.id, row] as const,
    [row.employeeNo, row] as const,
  ]));
  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    smsOk?: boolean;
    smsError?: string;
  }[] = [];

  for (const id of memberIds) {
    const row = membersById.get(id);
    if (!row) {
      results.push({ memberId: id, name: "Unknown", emailError: "Member not found" });
      continue;
    }

    const member: Member = {
      id: row.id,
      employeeNo: row.employeeNo,
      name: row.name,
      phone: row.phone,
      email: row.email,
      packageName: row.packageName,
      startDate: row.startDate,
      endDate: row.endDate,
    };

    const renderedMsg = renderTemplate(message, member);
    const renderedSubject = renderTemplate(subject, member);

    const renewalResult = await sendRenewalReminder(
      member as RenewalMember,
      channels,
      renderedSubject,
      renderedMsg
    );

    const emailOk = renewalResult.emailOk;
    const emailError = renewalResult.emailError;
    const smsOk = renewalResult.smsOk;
    const smsError = renewalResult.smsError;

    const oks = [
      channels.includes("email") ? emailOk : undefined,
      channels.includes("sms") ? smsOk : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const anyOk = oks.some(Boolean);
    const allOk = oks.length > 0 && oks.every(Boolean);
    const allFail = oks.length > 0 && oks.every((ok) => !ok);

    await appendLog({
      id: `${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels,
      sentAt: new Date().toISOString(),
      status: allOk ? "ok" : allFail ? "failed" : "partial",
      emailOk,
      error: emailError ?? smsError,
      waOk: smsOk,
      waError: smsError,
    });

    results.push({ memberId: member.id, name: member.name, emailOk, emailError, smsOk, smsError });
    await new Promise((r) => setTimeout(r, 150));
  }

  res.json({ results });
});

/* ── POST /api/notifications/test ──────────────────────────────────────── */
// Fires a real test SMS + email and returns the full result synchronously.
// Body: { phone: "0241234567", email: "you@example.com" }
router.post("/notifications/test", async (req: Request, res: Response) => {
  const { phone, email } = req.body as { phone?: string; email?: string };
  const { sendSms, toGhanaE164 } = await import("../lib/sms.js");
  const { sendEmail } = await import("../lib/email.js");

  const result: Record<string, unknown> = {
    smsConfigured: isSmsConfigured(),
    emailConfigured: isEmailConfigured(),
    smsSender: process.env.ARKESEL_SENDER_ID || "Deffizzy",
    brevoApiKeySet: !!process.env.BREVO_API_KEY,
    smtpFrom: process.env.SMTP_FROM || "(not set)",
  };

  // SMS test
  if (phone) {
    result.phoneRaw = phone;
    result.phoneE164 = toGhanaE164(phone);
    if (isSmsConfigured()) {
      try {
        const r = await sendSms(phone, "Test SMS from Deffizzy Gym system. If you received this, SMS is working! 🎉");
        result.smsOk = r.ok;
        result.smsMessageId = r.messageId;
        result.smsError = r.error;
      } catch (e) {
        result.smsOk = false;
        result.smsError = (e as Error).message;
      }
    } else {
      result.smsOk = false;
      result.smsError = "ARKESEL_API_KEY not set";
    }
  } else {
    result.smsSkipped = "No phone provided";
  }

  // Email test
  if (email) {
    if (isEmailConfigured()) {
      try {
        await sendEmail(email, "Test Email from Deffizzy Gym", "Test email from Deffizzy Gym system. If you received this, email is working! 🎉");
        result.emailOk = true;
      } catch (e) {
        result.emailOk = false;
        result.emailError = (e as Error).message;
      }
    } else {
      result.emailOk = false;
      result.emailError = "BREVO_API_KEY not set in environment";
    }
  } else {
    result.emailSkipped = "No email provided";
  }

  res.json(result);
});

/* ── GET /api/notifications/schedule ───────────────────────────────────── */
router.get("/notifications/schedule", async (_req: Request, res: Response) => {
  const config = await readScheduleConfig();
  const nextRun = computeNextRun(config);
  res.json({ config, nextRun });
});

/* ── POST /api/notifications/schedule ──────────────────────────────────── */
router.post("/notifications/schedule", async (req: Request, res: Response) => {
  const current = await readScheduleConfig();
  const updates = req.body as Partial<ScheduleConfig>;
  const updated: ScheduleConfig = { ...current, ...updates };
  await writeScheduleConfig(updated);
  await restartScheduler();
  const nextRun = computeNextRun(updated);
  res.json({ config: updated, nextRun });
});

/* ── POST /api/notifications/schedule/run-now ──────────────────────────── */
router.post("/notifications/schedule/run-now", async (_req: Request, res: Response) => {
  try {
    const result = await runNotificationJob();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

/* ── GET /api/notifications/birthdays?days=7 ───────────────────────────── */
router.get("/notifications/birthdays", async (req: Request, res: Response) => {
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 30);
  const rows = await db.select({
    id: membersTable.id,
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    packageName: membersTable.packageName,
    dateOfBirth: membersTable.dateOfBirth,
  }).from(membersTable);
  const today = new Date();
  const upcoming = rows
    .filter((m) => {
      const dob = m.dateOfBirth;
      if (!dob) return false;
      const d = new Date(dob);
      for (let i = 0; i <= days; i++) {
        const check = new Date(today);
        check.setDate(today.getDate() + i);
        if (d.getMonth() === check.getMonth() && d.getDate() === check.getDate()) return true;
      }
      return false;
    })
    .map((m) => {
      const dob = new Date(m.dateOfBirth);
      const today2 = new Date();
      // Days until next birthday
      const next = new Date(today2.getFullYear(), dob.getMonth(), dob.getDate());
      if (next < today2) next.setFullYear(today2.getFullYear() + 1);
      const daysUntil = Math.round((next.getTime() - today2.setHours(0,0,0,0)) / 86400000);
      return { ...m, daysUntilBirthday: daysUntil };
    })
    .sort((a, b) => a.daysUntilBirthday - b.daysUntilBirthday);
  res.json({ birthdays: upcoming, total: upcoming.length });
});

/* ── GET  /api/notifications/birthday/schedule ─────────────────────────── */
router.get("/notifications/birthday/schedule", async (_req: Request, res: Response) => {
  const config = await readBirthdayConfig();
  res.json({ config, nextRun: computeBirthdayNextRun(config) });
});

/* ── POST /api/notifications/birthday/schedule ─────────────────────────── */
router.post("/notifications/birthday/schedule", async (req: Request, res: Response) => {
  const current = await readBirthdayConfig();
  const updated: BirthdayConfig = { ...current, ...req.body as Partial<BirthdayConfig> };
  await writeBirthdayConfig(updated);
  await restartBirthdayScheduler();
  res.json({ config: updated, nextRun: computeBirthdayNextRun(updated) });
});

/* ── POST /api/notifications/birthday/run-now ──────────────────────────── */
router.post("/notifications/birthday/run-now", async (_req: Request, res: Response) => {
  try {
    const result = await runBirthdayJob();
    res.json({ ok: true, ...result });
  } catch (err) { res.status(500).json({ ok: false, error: (err as Error).message }); }
});

/* ── GET  /api/notifications/payment/config ────────────────────────────── */
router.get("/notifications/payment/config", async (_req: Request, res: Response) => {
  res.json({ config: await readPaymentConfig() });
});

/* ── POST /api/notifications/payment/config ────────────────────────────── */
router.post("/notifications/payment/config", async (req: Request, res: Response) => {
  const current = await readPaymentConfig();
  const updated: PaymentConfig = { ...current, ...req.body as Partial<PaymentConfig> };
  await writePaymentConfig(updated);
  res.json({ config: updated });
});

export default router;
