/**
 * Notification helpers — renewal reminders via email and Arkesel SMS.
 *
 * WhatsApp (Meta Cloud API / Fonnte / Twilio) has been removed.
 * SMS is now the only non-email channel, delivered via Arkesel.
 */

import { sendEmail, isEmailConfigured } from "./email.js";
import { sendSms, isSmsConfigured } from "./sms.js";
import { db, appSettingsTable, eq } from "@workspace/db";

/* ── DB-backed notification settings ─────────────────────────────────────── */

const SETTINGS_ID = "global";

async function loadNotificationSettings(): Promise<{ gymName: string; smsSenderId: string }> {
  try {
    const rows = await db.select().from(appSettingsTable).where(eq(appSettingsTable.id, SETTINGS_ID)).limit(1);
    if (rows.length) {
      const row = rows[0] as { gymName?: string; whatsappTemplateName?: string };
      return {
        gymName: row.gymName?.trim() || "",
        // whatsappTemplateName column is now repurposed as the Arkesel sender ID
        smsSenderId: row.whatsappTemplateName?.trim() || "",
      };
    }
  } catch {
    // DB unavailable — fall through to env vars
  }
  return { gymName: "", smsSenderId: "" };
}

/** Returns the gym name: DB setting takes priority, falls back to env var, then hardcoded default. */
export async function getGymName(): Promise<string> {
  const { gymName } = await loadNotificationSettings();
  return gymName || process.env.GYM_NAME || "Deffizzy Gym & Fitness Center";
}

/** Returns the Arkesel sender ID: DB setting takes priority, falls back to "Arkesel". */
export async function getSmsSenderId(): Promise<string> {
  const { smsSenderId } = await loadNotificationSettings();
  return smsSenderId || process.env.ARKESEL_SENDER_ID || "Deffizzy";
}

/* ── Types ────────────────────────────────────────────────────────────────── */

export interface RenewalMember {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  packageName: string;
  startDate?: string;
  endDate: string;
}

export interface RenewalResult {
  memberId: string;
  name: string;
  emailOk?: boolean;
  emailError?: string;
  smsOk?: boolean;
  smsError?: string;
}

export interface NotificationIdempotencyKeys {
  email?: string;
  sms?: string;
}

/* ── Core helper ──────────────────────────────────────────────────────────── */

function formatExpiryDate(endDate: string): string {
  if (!endDate) return "—";
  return new Date(endDate).toLocaleDateString("en-GH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function daysUntil(dateStr: string): number {
  const exp = new Date(dateStr);
  exp.setHours(23, 59, 59, 999);
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

/**
 * Send a renewal reminder to a single member via the requested channels.
 *
 * Supported channels: "email" | "sms"
 *
 * Email uses the supplied `emailSubject` / `emailBody`.
 * SMS is sent via Arkesel with a concise plain-text message.
 */
export async function sendRenewalReminder(
  member: RenewalMember,
  channels: ("email" | "sms")[],
  emailSubject: string,
  emailBody: string,
  options: { idempotencyKeys?: NotificationIdempotencyKeys } = {},
): Promise<RenewalResult> {
  let emailOk: boolean | undefined;
  let emailError: string | undefined;
  let smsOk: boolean | undefined;
  let smsError: string | undefined;

  // ── Email ──────────────────────────────────────────────────────────────────
  if (channels.includes("email")) {
    if (!member.email) {
      emailError = "No email on file";
    } else if (!isEmailConfigured()) {
      emailError = "Email not configured";
    } else {
      try {
        await sendEmail(
          member.email,
          emailSubject,
          emailBody,
          options.idempotencyKeys?.email,
        );
        emailOk = true;
      } catch (e) {
        emailError = (e as Error).message;
      }
    }
  }

  // ── SMS via Arkesel ────────────────────────────────────────────────────────
  if (channels.includes("sms")) {
    if (!member.phone) {
      smsError = "No phone number on file";
    } else if (!isSmsConfigured()) {
      smsError = "SMS not configured (missing ARKESEL_API_KEY)";
    } else {
      const senderId = await getSmsSenderId();
      const expDate = formatExpiryDate(member.endDate);
      const days = daysUntil(member.endDate);
      const gymName = await getGymName();

      // Use the provided body for SMS when one is supplied; fall back to the
      // auto-generated renewal text only when no body was given (e.g. internal
      // scheduler calls that pre-date the custom-body parameter).
      const smsBody =
        emailBody?.trim()
          ? emailBody.trim()
          : `Hi ${member.name || "Member"}, your ${member.packageName || "membership"} at ${gymName} expires on ${expDate} (${Math.max(days, 0)} day(s) left). Please renew to keep your access.`;

      const result = await sendSms(
        member.phone,
        smsBody,
        senderId,
        options.idempotencyKeys?.sms,
      );
      smsOk = result.ok;
      smsError = result.error;
    }
  }

  return {
    memberId: member.id,
    name: member.name,
    emailOk,
    emailError,
    smsOk,
    smsError,
  };
}

export { daysUntil, formatExpiryDate };
