import { Router, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import nodemailer from "nodemailer";
import { fileURLToPath } from "url";
import {
  readScheduleConfig,
  writeScheduleConfig,
  computeNextRun,
  runNotificationJob,
  restartScheduler,
  type ScheduleConfig,
} from "../scheduler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const MEMBERS_FILE = path.join(DATA_DIR, "members.json");
const LOG_FILE = path.join(DATA_DIR, "notifications-log.json");

const router = Router();

/* ── Types ─────────────────────────────────────────────────────────────── */

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  packageName: string;
  startDate: string;
  endDate: string;
}

interface NotifLog {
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

/* ── Helpers ────────────────────────────────────────────────────────────── */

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

/* ── Email sender (SMTP / nodemailer) ────────────────────────────────────── */

async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;

  if (!host || !user || !pass) throw new Error("SMTP not configured");
  if (!to || !to.includes("@")) throw new Error("Invalid email address");

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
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

/* ── WhatsApp sender ─────────────────────────────────────────────────────── */

async function sendWhatsApp(phone: string, message: string): Promise<void> {
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned) throw new Error("No phone number");

  /* Fonnte */
  const fonnteToken = process.env.FONNTE_TOKEN;
  if (fonnteToken) {
    const res = await fetch("https://api.fonnte.com/send", {
      method: "POST",
      headers: {
        Authorization: fonnteToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ target: cleaned, message, typing: true, delay: 2 }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Fonnte error ${res.status}: ${body}`);
    }
    const json = (await res.json()) as { status?: boolean; reason?: string };
    if (json.status === false) throw new Error(json.reason || "Fonnte rejected message");
    return;
  }

  /* Twilio WhatsApp fallback */
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (sid && token && from) {
    const formData = new URLSearchParams({
      From: `whatsapp:${from}`,
      To: `whatsapp:+${cleaned}`,
      Body: message,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formData.toString(),
      }
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Twilio error ${res.status}: ${body}`);
    }
    return;
  }

  throw new Error("WhatsApp not configured (no FONNTE_TOKEN or Twilio credentials)");
}

/* ── Routes ─────────────────────────────────────────────────────────────── */

/* GET /api/notifications/config */
router.get("/notifications/config", (_req: Request, res: Response) => {
  const emailOk = !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const waProvider = process.env.FONNTE_TOKEN
    ? "fonnte"
    : process.env.TWILIO_ACCOUNT_SID
    ? "twilio"
    : null;

  res.json({ email: emailOk, whatsapp: waProvider });
});

/* GET /api/notifications/expiring?days=30 */
router.get("/notifications/expiring", (req: Request, res: Response) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + days);
  cutoff.setHours(23, 59, 59, 999);

  const members = readMembers();
  const now = new Date();

  const expiring = members
    .filter((m) => {
      if (!m.endDate) return false;
      const exp = new Date(m.endDate);
      return exp >= now && exp <= cutoff;
    })
    .map((m) => ({
      ...m,
      daysLeft: daysUntil(m.endDate),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  res.json({ expiring, total: expiring.length, days });
});

/* GET /api/notifications/log */
router.get("/notifications/log", (_req: Request, res: Response) => {
  res.json({ log: readLog() });
});

/* POST /api/notifications/send */
router.post("/notifications/send", async (req: Request, res: Response) => {
  const {
    memberIds,
    channels = ["email", "whatsapp"],
    message,
    subject = "Membership Renewal Reminder — {name}",
  } = req.body as {
    memberIds: string[];
    channels: ("email" | "whatsapp")[];
    message: string;
    subject?: string;
  };

  if (!memberIds?.length) {
    res.status(400).json({ error: "No members selected" });
    return;
  }
  if (!message?.trim()) {
    res.status(400).json({ error: "Message template is required" });
    return;
  }

  const allMembers = readMembers();
  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    waOk?: boolean;
    waError?: string;
  }[] = [];

  for (const id of memberIds) {
    const member = allMembers.find((m) => m.id === id || m.employeeNo === id);
    if (!member) {
      results.push({ memberId: id, name: "Unknown", emailError: "Member not found", waError: "Member not found" });
      continue;
    }

    const renderedMsg = renderTemplate(message, member);
    const renderedSubject = renderTemplate(subject, member);

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    let waOk: boolean | undefined;
    let waError: string | undefined;

    if (channels.includes("email")) {
      try {
        await sendEmail(member.email, renderedSubject, renderedMsg);
        emailOk = true;
      } catch (e) {
        emailError = (e as Error).message;
      }
    }

    if (channels.includes("whatsapp")) {
      try {
        await sendWhatsApp(member.phone, renderedMsg);
        waOk = true;
      } catch (e) {
        waError = (e as Error).message;
      }
    }

    const allOk =
      (!channels.includes("email") || emailOk) &&
      (!channels.includes("whatsapp") || waOk);
    const allFail =
      (!channels.includes("email") || emailError) &&
      (!channels.includes("whatsapp") || waError);

    appendLog({
      id: `${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels,
      sentAt: new Date().toISOString(),
      status: allOk ? "ok" : allFail ? "failed" : "partial",
      emailOk,
      waOk,
      error: emailError || waError,
    });

    results.push({ memberId: member.id, name: member.name, emailOk, emailError, waOk, waError });

    /* small delay to avoid rate limits */
    await new Promise((r) => setTimeout(r, 150));
  }

  res.json({ results });
});

/* ── Schedule endpoints ─────────────────────────────────────────────────── */

/* GET /api/notifications/schedule */
router.get("/notifications/schedule", (_req: Request, res: Response) => {
  const config = readScheduleConfig();
  const nextRun = computeNextRun(config);
  res.json({ config, nextRun });
});

/* POST /api/notifications/schedule */
router.post("/notifications/schedule", (req: Request, res: Response) => {
  const current = readScheduleConfig();
  const updates = req.body as Partial<ScheduleConfig>;
  const updated: ScheduleConfig = { ...current, ...updates };
  writeScheduleConfig(updated);
  restartScheduler();
  const nextRun = computeNextRun(updated);
  res.json({ config: updated, nextRun });
});

/* POST /api/notifications/schedule/run-now */
router.post("/notifications/schedule/run-now", async (_req: Request, res: Response) => {
  try {
    const result = await runNotificationJob();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

export default router;
