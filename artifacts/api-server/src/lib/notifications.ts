/**
 * Notification helpers — renewal reminders via Meta WhatsApp Cloud API.
 *
 * WhatsApp renewal messages use Meta-approved templates (no session expiry,
 * official Business Platform). The template receives three positional params:
 *   {{1}} member name
 *   {{2}} expiry date  (e.g. "16 July 2026")
 *   {{3}} gym name
 *
 * Fonnte / Twilio (sendWhatsApp) remain the delivery path for free-form
 * messages such as birthday greetings and payment receipts.
 */

import { sendEmail, isEmailConfigured } from "./email.js";
import {
  sendWhatsAppTemplate,
  isWhatsAppCloudConfigured,
  getRenewalTemplateName,
} from "./whatsapp.js";
import { db, appSettingsTable, eq } from "@workspace/db";

/* ── DB-backed notification settings ─────────────────────────────────────── */

const SETTINGS_ID = "global";

async function loadNotificationSettings(): Promise<{ gymName: string; whatsappTemplateName: string }> {
  try {
    const rows = await db.select().from(appSettingsTable).where(eq(appSettingsTable.id, SETTINGS_ID)).limit(1);
    if (rows.length) {
      const row = rows[0] as { gymName?: string; whatsappTemplateName?: string };
      return {
        gymName: row.gymName?.trim() || "",
        whatsappTemplateName: row.whatsappTemplateName?.trim() || "",
      };
    }
  } catch {
    // DB unavailable — fall through to env vars
  }
  return { gymName: "", whatsappTemplateName: "" };
}

/** Returns the gym name: DB setting takes priority, falls back to env var, then hardcoded default. */
export async function getGymName(): Promise<string> {
  const { gymName } = await loadNotificationSettings();
  return gymName || process.env.GYM_NAME || "Deffizzy Gym & Fitness Center";
}

/** Returns the WhatsApp renewal template name: DB setting takes priority, falls back to env var. */
export async function getWhatsAppTemplateName(): Promise<string> {
  const { whatsappTemplateName } = await loadNotificationSettings();
  return whatsappTemplateName || getRenewalTemplateName();
}

/* ── Types ────────────────────────────────────────────────────────────────── */

export interface RenewalMember {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  packageName: string;
  startDate: string;
  endDate: string;
}

export interface RenewalResult {
  memberId: string;
  name: string;
  emailOk?: boolean;
  emailError?: string;
  waOk?: boolean;
  waError?: string;
  waMessageId?: string;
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
 * WhatsApp uses the Meta Cloud API template with three body params:
 *   {{1}} member name  {{2}} expiry date  {{3}} gym name
 *
 * Email uses the supplied `emailSubject` / `emailBody` (plain text rendered
 * from the schedule template, passed in by the caller).
 */
export async function sendRenewalReminder(
  member: RenewalMember,
  channels: ("email" | "whatsapp")[],
  emailSubject: string,
  emailBody: string
): Promise<RenewalResult> {
  let emailOk: boolean | undefined;
  let emailError: string | undefined;
  let waOk: boolean | undefined;
  let waError: string | undefined;
  let waMessageId: string | undefined;

  // ── Email ──────────────────────────────────────────────────────────────────
  if (channels.includes("email")) {
    if (!member.email) {
      emailError = "No email on file";
    } else if (!isEmailConfigured()) {
      emailError = "Email not configured";
    } else {
      try {
        await sendEmail(member.email, emailSubject, emailBody);
        emailOk = true;
      } catch (e) {
        emailError = (e as Error).message;
      }
    }
  }

  // ── WhatsApp ────────────────────────────────────────────────────────────────
  // Primary: Meta Cloud API approved template (reliable, no session expiry).
  // Fallback: Fonnte free-form message (works without Meta Business approval).
  if (channels.includes("whatsapp")) {
    const [gymName, templateName] = await Promise.all([getGymName(), getWhatsAppTemplateName()]);

    if (!member.phone) {
      waError = "No phone number on file";
    } else if (isWhatsAppCloudConfigured() && templateName) {
      // Primary: Meta Cloud API template — {{1}} name, {{2}} expiry date, {{3}} gym name
      const result = await sendWhatsAppTemplate(
        member.phone,
        templateName,
        [
          member.name || "Member",          // {{1}} name
          formatExpiryDate(member.endDate), // {{2}} expiry date
          gymName,                          // {{3}} gym name
        ]
      );
      waOk = result.ok;
      waError = result.error;
      waMessageId = result.messageId;
    } else if (process.env.FONNTE_TOKEN) {
      // Fallback: Fonnte free-form message (no Meta Business account needed)
      try {
        const { sendWhatsApp } = await import("./whatsapp.js");
        await sendWhatsApp(member.phone, emailBody || `Hi ${member.name || "Member"}, your membership expires on ${formatExpiryDate(member.endDate)}. Please renew at ${gymName}.`);
        waOk = true;
      } catch (e) {
        waError = (e as Error).message;
      }
    } else {
      waError = "WhatsApp not configured (missing WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN + WHATSAPP_TEMPLATE_NAME_RENEWAL, or FONNTE_TOKEN)";
    }
  }

  return {
    memberId: member.id,
    name: member.name,
    emailOk,
    emailError,
    waOk,
    waError,
    waMessageId,
  };
}

export { daysUntil, formatExpiryDate };
