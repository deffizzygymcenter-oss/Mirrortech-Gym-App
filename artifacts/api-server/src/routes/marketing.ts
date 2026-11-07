/**
 * POST /api/marketing/send-renewals
 *
 * Sends SMS renewal reminders via Arkesel and/or email reminders for the
 * supplied member IDs.
 *
 * WhatsApp (Meta Cloud API / Fonnte) has been removed.
 */

import { Router, type Request, type Response } from "express";
import {
  ARKESEL_UNICODE_SMS_MAX_CHARACTERS,
  isArkeselUnicodeSms,
} from "@workspace/api-zod";
import { db, membersTable, eq, or, inArray } from "@workspace/db";
import { sendRenewalReminder, type RenewalMember, getGymName } from "../lib/notifications.js";
import { isSmsConfigured } from "../lib/sms.js";
import { isEmailConfigured } from "../lib/email.js";
import {
  appendLog,
  loadPromoAudience,
  readPromoScheduleConfig,
  writePromoScheduleConfig,
  computePromoNextRun,
  runPromoJob,
  restartPromoScheduler,
  type PromoScheduleConfig,
} from "../scheduler.js";
import { requireStaff } from "../lib/security.js";
import { isInRouteNamespace } from "../lib/route-namespace.js";

const router = Router();
router.use((req, res, next) => {
  if (!isInRouteNamespace(req.path, "/marketing")) {
    next();
    return;
  }
  requireStaff(req, res, next);
});

/* ── POST /api/marketing/send-renewals ────────────────────────────────────── */
router.post("/marketing/send-renewals", async (req: Request, res: Response) => {
  const {
    memberIds,
    channels = ["sms"],
    subject = "Membership Renewal Reminder — {name}",
    message = "",
  } = req.body as {
    memberIds: string[];
    channels: ("email" | "sms")[];
    subject?: string;
    message?: string;
  };

  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return void res.status(400).json({ error: "memberIds must be a non-empty array" });
  }

  const gymName = await getGymName();

  // Surface config state so the caller can show meaningful errors
  const configStatus = {
    sms: isSmsConfigured(),
    email: isEmailConfigured(),
    gymName,
  };

  const requestedMemberIds = [...new Set(memberIds.filter((id) => typeof id === "string" && id.trim()))];
  const allRows = requestedMemberIds.length
    ? await db.select({
      id: membersTable.id,
      employeeNo: membersTable.employeeNo,
      name: membersTable.name,
      phone: membersTable.phone,
      email: membersTable.email,
      packageName: membersTable.packageName,
      startDate: membersTable.startDate,
      endDate: membersTable.endDate,
    }).from(membersTable).where(or(
      inArray(membersTable.id, requestedMemberIds),
      inArray(membersTable.employeeNo, requestedMemberIds),
    ))
    : [];

  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    smsOk?: boolean;
    smsError?: string;
  }[] = [];

  for (const id of memberIds) {
    const row = allRows.find((m) => m.id === id || m.employeeNo === id);
    if (!row) {
      results.push({ memberId: id, name: "Unknown", emailError: "Member not found" });
      continue;
    }

    const member: RenewalMember = {
      id: row.id,
      employeeNo: row.employeeNo,
      name: row.name,
      phone: row.phone,
      email: row.email,
      packageName: row.packageName,
      startDate: row.startDate,
      endDate: row.endDate,
    };

    // Render subject / body with simple template variables
    const expDate = member.endDate
      ? new Date(member.endDate).toLocaleDateString("en-GH", {
          year: "numeric", month: "long", day: "numeric",
        })
      : "—";
    const daysLeft = member.endDate
      ? Math.max(
          Math.ceil(
            (new Date(member.endDate).setHours(23, 59, 59, 999) - Date.now()) /
              (1000 * 60 * 60 * 24)
          ),
          0
        )
      : 0;

    const rendered = (tpl: string) =>
      tpl
        .replace(/\{name\}/gi, member.name || "Member")
        .replace(/\{package\}/gi, member.packageName || "membership")
        .replace(/\{days\}/gi, String(daysLeft))
        .replace(/\{expiry_date\}/gi, expDate)
        .replace(/\{employee_no\}/gi, member.employeeNo || "")
        .replace(/\{gym_name\}/gi, gymName);

    const renderedSubject = rendered(subject);
    const renderedBody = rendered(message);

    const result = await sendRenewalReminder(member, channels, renderedSubject, renderedBody);

    const oks = [
      channels.includes("email") ? result.emailOk : undefined,
      channels.includes("sms") ? result.smsOk : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const allOk = oks.length > 0 && oks.every(Boolean);
    const allFail = oks.length > 0 && oks.every((ok) => !ok);

    await appendLog({
      id: `mkt-${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels,
      sentAt: new Date().toISOString(),
      status: allOk ? "ok" : allFail ? "failed" : "partial",
      emailOk: result.emailOk,
      error: result.emailError ?? result.smsError,
      waOk: result.smsOk,
      waError: result.smsError,
    });

    results.push({
      memberId: result.memberId,
      name: result.name,
      emailOk: result.emailOk,
      emailError: result.emailError,
      smsOk: result.smsOk,
      smsError: result.smsError,
    });

    await new Promise((r) => setTimeout(r, 200));
  }

  res.json({ results, configStatus });
});

/* ── POST /api/marketing/send-bulk ───────────────────────────────────────── */
/**
 * Sends a personalised promotional / event message to a bulk audience.
 *
 * Body fields:
 *   subject   — email subject line (may include {name}, {gym_name}, {package})
 *   message   — body text (same tokens)
 *   channels  — ["sms"] | ["email"] | ["sms","email"]
 *   audience  — "all" | "active" | "expired"  (default "active")
 *
 * Tokens available in subject & message:
 *   {name}        member's full name
 *   {gym_name}    gym display name from settings
 *   {package}     current package name
 *   {employee_no} member ID / badge number
 */
router.post("/marketing/send-bulk", async (req: Request, res: Response) => {
  const {
    subject = "A Message from {gym_name}",
    message = "",
    channels = ["sms"] as ("email" | "sms")[],
    audience = "active",
  } = req.body as {
    subject?: string;
    message?: string;
    channels?: ("email" | "sms")[];
    audience?: "all" | "active" | "expired";
  };

  if (!message.trim()) {
    return void res.status(400).json({ error: "message is required" });
  }

  const gymName = await getGymName();
  const configStatus = {
    sms: isSmsConfigured(),
    email: isEmailConfigured(),
    gymName,
  };

  const rows = await loadPromoAudience(audience);
  const preparedRecipients = rows.map((row) => {
    const member: RenewalMember = {
      id: row.id,
      employeeNo: row.employeeNo,
      name: row.name,
      phone: row.phone,
      email: row.email,
      packageName: row.packageName,
      startDate: row.startDate,
      endDate: row.endDate,
    };

    const rendered = (tpl: string) =>
      tpl
        .replace(/\{name\}/gi,        member.name || "Member")
        .replace(/\{package\}/gi,     member.packageName || "membership")
        .replace(/\{employee_no\}/gi, member.employeeNo || "")
        .replace(/\{gym_name\}/gi,    gymName);

    return {
      member,
      renderedSubject: rendered(subject),
      renderedBody: rendered(message),
    };
  });

  // Preflight the fully personalized messages before sending anything. This
  // prevents a long Unicode SMS from partially delivering to earlier members.
  if (channels.includes("sms")) {
    const oversized = preparedRecipients.find(
      ({ renderedBody }) =>
        isArkeselUnicodeSms(renderedBody.trim()) &&
        renderedBody.trim().length > ARKESEL_UNICODE_SMS_MAX_CHARACTERS,
    );
    if (oversized) {
      const length = oversized.renderedBody.trim().length;
      return void res.status(400).json({
        error: `Unicode SMS for ${oversized.member.name} is ${length} characters; Arkesel's limit is ${ARKESEL_UNICODE_SMS_MAX_CHARACTERS}. Shorten the message. No messages were sent.`,
      });
    }
  }

  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    smsOk?: boolean;
    smsError?: string;
  }[] = [];

  for (const { member, renderedSubject, renderedBody } of preparedRecipients) {
    const result = await sendRenewalReminder(member, channels, renderedSubject, renderedBody);

    const oks = [
      channels.includes("email") ? result.emailOk : undefined,
      channels.includes("sms")   ? result.smsOk   : undefined,
    ].filter((v) => v !== undefined) as boolean[];
    const allOk   = oks.length > 0 && oks.every(Boolean);
    const allFail = oks.length > 0 && oks.every((ok) => !ok);

    await appendLog({
      id: `bulk-${Date.now()}-${member.id}`,
      memberId: member.id,
      memberName: member.name,
      channels,
      sentAt: new Date().toISOString(),
      status: allOk ? "ok" : allFail ? "failed" : "partial",
      emailOk: result.emailOk,
      error: result.emailError ?? result.smsError,
      waOk: result.smsOk,
      waError: result.smsError,
      notificationType: "bulk_promo",
    });

    results.push({
      memberId: result.memberId,
      name: result.name,
      emailOk: result.emailOk,
      emailError: result.emailError,
      smsOk: result.smsOk,
      smsError: result.smsError,
    });

    await new Promise((r) => setTimeout(r, 200));
  }

  res.json({ results, configStatus, total: rows.length });
});

/* ── GET /api/marketing/promo-schedule ────────────────────────────────────── */
router.get("/marketing/promo-schedule", async (_req: Request, res: Response) => {
  const config  = await readPromoScheduleConfig();
  const nextRun = computePromoNextRun(config);
  res.json({ config, nextRun });
});

/* ── POST /api/marketing/promo-schedule ───────────────────────────────────── */
router.post("/marketing/promo-schedule", async (req: Request, res: Response) => {
  const body = req.body as Partial<PromoScheduleConfig>;
  const current = await readPromoScheduleConfig();
  const updated: PromoScheduleConfig = {
    ...current,
    ...body,
    channels: body.channels && body.channels.length ? body.channels : current.channels,
    daysOfWeek: Array.isArray(body.daysOfWeek) ? body.daysOfWeek : current.daysOfWeek,
  };
  await writePromoScheduleConfig(updated);
  await restartPromoScheduler();
  res.json({ config: updated, nextRun: computePromoNextRun(updated) });
});

/* ── POST /api/marketing/promo-schedule/run-now ───────────────────────────── */
router.post("/marketing/promo-schedule/run-now", async (_req: Request, res: Response) => {
  try {
    const result = await runPromoJob();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Run failed" });
  }
});

export default router;
