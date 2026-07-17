/**
 * POST /api/marketing/send-renewals
 *
 * Sends SMS renewal reminders via Arkesel and/or email reminders for the
 * supplied member IDs.
 *
 * WhatsApp (Meta Cloud API / Fonnte) has been removed.
 */

import { Router, type Request, type Response } from "express";
import { db, membersTable } from "@workspace/db";
import { sendRenewalReminder, type RenewalMember, getGymName } from "../lib/notifications.js";
import { isSmsConfigured } from "../lib/sms.js";
import { isEmailConfigured } from "../lib/email.js";
import { appendLog } from "../scheduler.js";

const router = Router();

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

  const allRows = await db.select().from(membersTable);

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

export default router;
