import {
  ARKESEL_UNICODE_SMS_MAX_CHARACTERS,
  isArkeselUnicodeSms,
} from "@workspace/api-zod";

/**
 * Arkesel Bulk SMS gateway — Ghana
 * Docs: https://developers.arkesel.com
 * API v2 endpoint: POST https://sms.arkesel.com/api/v2/sms/send
 *
 * Requires env var: ARKESEL_API_KEY
 */

const ARKESEL_API = "https://sms.arkesel.com/api/v2/sms/send";

function outboundMessagesEnabled(): boolean {
  return process.env.OUTBOUND_MESSAGES_ENABLED !== "false";
}

export interface SmsResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sanitise a phone number to the format Arkesel requires (no "+", Ghana prefix).
 *   "0241234567"  → "233241234567"
 *   "233241234567" → "233241234567"   (already correct)
 *   "+233241234567" → "233241234567"  (strip leading +)
 */
export function toGhanaE164(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return "233" + digits.slice(1);
  if (digits.startsWith("233")) return digits;
  // Unknown prefix — return as-is and let Arkesel validate
  return digits;
}

/** True when the Arkesel API key is present in the environment. */
export function isSmsConfigured(): boolean {
  return outboundMessagesEnabled() && !!process.env.ARKESEL_API_KEY;
}

/**
 * Send a plain-text SMS via Arkesel.
 *
 * @param phone   Raw phone number (local "0…" or international format).
 * @param message The text body.
 * @param sender  Sender ID shown to the recipient (max 11 chars for alphanumeric).
 *                Reads ARKESEL_SENDER_ID env var first, then falls back to
 *                "Deffizzy Gym". Override per-call when you need a different ID.
 */
export async function sendSms(
  phone: string,
  message: string,
  sender = process.env.ARKESEL_SENDER_ID || "Deffizzy",
  idempotencyKey?: string,
): Promise<SmsResult> {
  const smsText = message.trim();
  if (!outboundMessagesEnabled()) {
    return { ok: false, error: "Outbound SMS is disabled in this environment" };
  }
  const apiKey = process.env.ARKESEL_API_KEY;
  if (!apiKey) {
    return { ok: false, error: "ARKESEL_API_KEY not configured" };
  }

  const recipient = toGhanaE164(phone);
  if (!recipient) {
    return { ok: false, error: "No phone number provided" };
  }
  if (
    isArkeselUnicodeSms(smsText) &&
    smsText.length > ARKESEL_UNICODE_SMS_MAX_CHARACTERS
  ) {
    return {
      ok: false,
      error: `Unicode message length is ${smsText.length}; Arkesel allows up to ${ARKESEL_UNICODE_SMS_MAX_CHARACTERS} characters.`,
    };
  }

  try {
    const res = await fetch(ARKESEL_API, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        sender,
        message: smsText,
        recipients: [recipient],
      }),
    });

    // Arkesel returns JSON on both success and error
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      data?: { id?: string }[];
      code?: string;
    };

    if (!res.ok || data.status?.toLowerCase() !== "success") {
      const detail = data.message || data.code || `HTTP ${res.status}`;
      return { ok: false, error: detail };
    }

    return { ok: true, messageId: data.data?.[0]?.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
