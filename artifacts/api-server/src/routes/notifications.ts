import { Router, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db, membersTable, notificationLogsTable, desc } from "@workspace/db";
import { sendEmail, isEmailConfigured } from "../lib/email.js";
import { sendWhatsAppTemplate, isWhatsAppCloudConfigured, getRenewalTemplateName } from "../lib/whatsapp.js";
import {
  readScheduleConfig, writeScheduleConfig, computeNextRun,
  runNotificationJob, restartScheduler, renderTemplate, appendLog,
  readBirthdayConfig, writeBirthdayConfig, computeBirthdayNextRun,
  runBirthdayJob, restartBirthdayScheduler,
  readPaymentConfig, writePaymentConfig,
  type ScheduleConfig, type BirthdayConfig, type PaymentConfig, type Member,
} from "../scheduler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const SCHEDULE_FILE = path.join(DATA_DIR, "schedule-config.json");

const router = Router();

/* ── Types ─────────────────────────────────────────────────────────────── */

function daysUntil(dateStr: string): number {
  const exp = new Date(dateStr);
  exp.setHours(23, 59, 59, 999);
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

/* ── GET /api/notifications/config ─────────────────────────────────────── */
router.get("/notifications/config", (_req: Request, res: Response) => {
  const emailOk = isEmailConfigured();
  const whatsappOk = isWhatsAppCloudConfigured();
  const fonnteOk = !!process.env.FONNTE_TOKEN;
  res.json({
    email: emailOk,
    whatsapp: whatsappOk,
    fonnte: fonnteOk,
    whatsappReady: whatsappOk || fonnteOk,   /* true when ANY WhatsApp path is configured */
    whatsappTemplateConfigured: !!getRenewalTemplateName(),
  });
});

/* ── GET /api/notifications/expiring?days=30 ───────────────────────────── */
router.get("/notifications/expiring", async (req: Request, res: Response) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + days);
  cutoff.setHours(23, 59, 59, 999);
  const now = new Date();

  const rows = await db.select().from(membersTable);
  const expiring = rows
    .filter((m) => {
      if (!m.endDate) return false;
      const exp = new Date(m.endDate);
      return exp >= now && exp <= cutoff;
    })
    .map((m) => ({ ...m, daysLeft: daysUntil(m.endDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  res.json({ expiring, total: expiring.length, days });
});

/* ── GET /api/notifications/expired ───────────────────────────────────── */
router.get("/notifications/expired", async (_req: Request, res: Response) => {
  const now = new Date();
  const rows = await db.select().from(membersTable);
  const expired = rows
    .filter((m) => m.endDate && new Date(m.endDate) < now)
    .map((m) => ({ ...m, daysLeft: daysUntil(m.endDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  res.json({ expired, total: expired.length });
});

/* ── GET /api/notifications/log ─────────────────────────────────────────── */
router.get("/notifications/log", async (_req: Request, res: Response) => {
  const rows = await db.select().from(notificationLogsTable)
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
    channels: ("email" | "whatsapp")[];
    message: string;
    subject?: string;
  };

  if (!memberIds?.length) return void res.status(400).json({ error: "No members selected" });
  if (!message?.trim()) return void res.status(400).json({ error: "Message template is required" });

  const allRows = await db.select().from(membersTable);
  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    waOk?: boolean;
    waError?: string;
  }[] = [];

  const templateName = getRenewalTemplateName();

  for (const id of memberIds) {
    const row = allRows.find((m) => m.id === id || m.employeeNo === id);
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
    const days = Math.max(daysUntil(member.endDate), 0);
    const expDate = member.endDate
      ? new Date(member.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" })
      : "—";

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    let waOk: boolean | undefined;
    let waError: string | undefined;
    let waMessageId: string | undefined;

    if (channels.includes("email")) {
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

    if (channels.includes("whatsapp")) {
      if (!member.phone) {
        waError = "No phone on file";
      } else if (isWhatsAppCloudConfigured()) {
        /* ── Primary: Meta Cloud API template message ── */
        const result = await sendWhatsAppTemplate(member.phone, templateName, [
          member.name || "Member",
          member.packageName || "membership",
          expDate,
          String(days),
        ]);
        waOk = result.ok;
        waError = result.error;
        waMessageId = result.messageId;
      } else if (process.env.FONNTE_TOKEN) {
        /* ── Fallback: Fonnte free-form message (works without Meta Business approval) ── */
        try {
          const { sendWhatsApp } = await import("../lib/whatsapp.js");
          await sendWhatsApp(member.phone, renderedMsg);
          waOk = true;
        } catch (e) {
          waError = (e as Error).message;
        }
      } else {
        waError = "WhatsApp not configured (no Meta Cloud API or Fonnte credentials)";
      }
    }

    const oks = [
      channels.includes("email") ? emailOk : undefined,
      channels.includes("whatsapp") ? waOk : undefined,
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
      error: emailError,
      waOk,
      waError,
      waMessageId,
    });

    results.push({ memberId: member.id, name: member.name, emailOk, emailError, waOk, waError });
    await new Promise((r) => setTimeout(r, 150));
  }

  res.json({ results });
});

/* ── GET /api/notifications/schedule ───────────────────────────────────── */
router.get("/notifications/schedule", (_req: Request, res: Response) => {
  const config = readScheduleConfig();
  const nextRun = computeNextRun(config);
  res.json({ config, nextRun });
});

/* ── POST /api/notifications/schedule ──────────────────────────────────── */
router.post("/notifications/schedule", (req: Request, res: Response) => {
  const current = readScheduleConfig();
  const updates = req.body as Partial<ScheduleConfig>;
  const updated: ScheduleConfig = { ...current, ...updates };
  writeScheduleConfig(updated);
  restartScheduler();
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
  const rows = await db.select().from(membersTable);
  const today = new Date();
  const upcoming = rows
    .filter((m) => {
      const dob = (m as unknown as Record<string, string>).dateOfBirth;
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
      const dob = new Date((m as unknown as Record<string, string>).dateOfBirth);
      const today2 = new Date();
      // Days until next birthday
      const next = new Date(today2.getFullYear(), dob.getMonth(), dob.getDate());
      if (next < today2) next.setFullYear(today2.getFullYear() + 1);
      const daysUntil = Math.round((next.getTime() - today2.setHours(0,0,0,0)) / 86400000);
      return { ...m, dateOfBirth: (m as unknown as Record<string, string>).dateOfBirth, daysUntilBirthday: daysUntil };
    })
    .sort((a, b) => a.daysUntilBirthday - b.daysUntilBirthday);
  res.json({ birthdays: upcoming, total: upcoming.length });
});

/* ── GET  /api/notifications/birthday/schedule ─────────────────────────── */
router.get("/notifications/birthday/schedule", (_req: Request, res: Response) => {
  const config = readBirthdayConfig();
  res.json({ config, nextRun: computeBirthdayNextRun(config) });
});

/* ── POST /api/notifications/birthday/schedule ─────────────────────────── */
router.post("/notifications/birthday/schedule", (req: Request, res: Response) => {
  const current = readBirthdayConfig();
  const updated: BirthdayConfig = { ...current, ...req.body as Partial<BirthdayConfig> };
  writeBirthdayConfig(updated);
  restartBirthdayScheduler();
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
router.get("/notifications/payment/config", (_req: Request, res: Response) => {
  res.json({ config: readPaymentConfig() });
});

/* ── POST /api/notifications/payment/config ────────────────────────────── */
router.post("/notifications/payment/config", (req: Request, res: Response) => {
  const current = readPaymentConfig();
  const updated: PaymentConfig = { ...current, ...req.body as Partial<PaymentConfig> };
  writePaymentConfig(updated);
  res.json({ config: updated });
});

export default router;
