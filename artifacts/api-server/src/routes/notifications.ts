import { Router, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db, membersTable, notificationLogsTable, desc } from "@workspace/db";
import { sendEmail, isResendConfigured } from "../lib/email.js";
import {
  readScheduleConfig,
  writeScheduleConfig,
  computeNextRun,
  runNotificationJob,
  restartScheduler,
  renderTemplate,
  appendLog,
  type ScheduleConfig,
  type Member,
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
  const emailOk = isResendConfigured();
  res.json({ email: emailOk, whatsapp: null, resend: emailOk });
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
  }[] = [];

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

    let emailOk: boolean | undefined;
    let emailError: string | undefined;

    if (channels.includes("email")) {
      if (!member.email) {
        emailError = "No email on file";
      } else if (!isResendConfigured()) {
        emailError = "RESEND_API_KEY not configured";
      } else {
        try {
          await sendEmail(member.email, renderedSubject, renderedMsg);
          emailOk = true;
        } catch (e) {
          emailError = (e as Error).message;
        }
      }
    }

    const allOk = !channels.includes("email") || emailOk;
    const allFail = channels.includes("email") && !emailOk;

    await appendLog({
      id: `${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels,
      sentAt: new Date().toISOString(),
      status: allOk ? "ok" : allFail ? "failed" : "partial",
      emailOk,
      error: emailError,
    });

    results.push({ memberId: member.id, name: member.name, emailOk, emailError });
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

export default router;
