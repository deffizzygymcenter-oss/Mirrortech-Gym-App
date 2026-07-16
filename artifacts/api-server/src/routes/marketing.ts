/**
 * POST /api/marketing/send-renewals
 *
 * Sends WhatsApp renewal reminders using the Meta Cloud API approved template
 * and/or email reminders for the supplied member IDs.
 *
 * WhatsApp template params: {{1}} name  {{2}} expiry date  {{3}} gym name
 * Fonnte / free-form WhatsApp is NOT used here — this route is exclusively for
 * the official renewal-reminder template flow.
 */

import { Router, type Request, type Response } from "express";
import { db, membersTable } from "@workspace/db";
import { sendRenewalReminder, type RenewalMember, getGymName } from "../lib/notifications.js";
import { isWhatsAppCloudConfigured, getRenewalTemplateName } from "../lib/whatsapp.js";
import { isEmailConfigured } from "../lib/email.js";
import { appendLog } from "../scheduler.js";

const router = Router();

/* ── POST /api/marketing/send-renewals ────────────────────────────────────── */
router.post("/marketing/send-renewals", async (req: Request, res: Response) => {
  const {
    memberIds,
    channels = ["whatsapp"],
    subject = "Membership Renewal Reminder — {name}",
    message = "",
  } = req.body as {
    memberIds: string[];
    channels: ("email" | "whatsapp")[];
    subject?: string;
    message?: string;
  };

  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return void res.status(400).json({ error: "memberIds must be a non-empty array" });
  }

  const gymName = await getGymName();

  // Surface config state so the caller can show meaningful errors
  const configStatus = {
    whatsapp: isWhatsAppCloudConfigured(),
    whatsappTemplate: !!getRenewalTemplateName(),
    email: isEmailConfigured(),
    gymName,
  };

  const allRows = await db.select().from(membersTable);

  const results: {
    memberId: string;
    name: string;
    emailOk?: boolean;
    emailError?: string;
    waOk?: boolean;
    waError?: string;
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

    // Render email subject / body with simple template variables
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

    // Determine overall status for the log
    const oks = [
      channels.includes("email") ? result.emailOk : undefined,
      channels.includes("whatsapp") ? result.waOk : undefined,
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
      error: result.emailError,
      waOk: result.waOk,
      waError: result.waError,
      waMessageId: result.waMessageId,
    });

    results.push({
      memberId: result.memberId,
      name: result.name,
      emailOk: result.emailOk,
      emailError: result.emailError,
      waOk: result.waOk,
      waError: result.waError,
    });

    // Small delay to stay within Meta rate limits
    await new Promise((r) => setTimeout(r, 200));
  }

  res.json({ results, configStatus });
});

export default router;
