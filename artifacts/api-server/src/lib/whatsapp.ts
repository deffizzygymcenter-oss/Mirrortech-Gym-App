/* Shared WhatsApp sender — used by notifications.ts and applications.ts */

/* ── Meta WhatsApp Cloud API (official Business Platform) ────────────────
 * Used by the Marketing tab's renewal-reminder feature (manual + scheduled).
 * Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
 * Separate from the Fonnte/Twilio senders below, which remain used by the
 * onboarding/applications flow.
 */

const GRAPH_API_VERSION = "v20.0";

export function isWhatsAppCloudConfigured(): boolean {
  return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

export function getRenewalTemplateName(): string {
  return process.env.WHATSAPP_TEMPLATE_NAME_RENEWAL || "";
}

/**
 * Converts a local phone number to E.164 digits (no leading "+"), assuming
 * Ghana ("0XXXXXXXXX" -> "233XXXXXXXXX") if no country code is present.
 * Mirrors the client-side logic previously used to build wa.me links.
 */
export function toE164(phone: string): string {
  const cleaned = (phone || "").replace(/\D/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("0") ? "233" + cleaned.slice(1) : cleaned;
}

export interface WhatsAppCloudSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sends a WhatsApp template message via the Meta Cloud API.
 *
 * `bodyParams` fills the `{{1}}`, `{{2}}`, ... placeholders of the template's
 * BODY component, in order. The order and count must match exactly what was
 * configured when the template was created/approved in Meta Business Manager —
 * this integration cannot introspect that automatically.
 */
export async function sendWhatsAppTemplate(
  toPhone: string,
  templateName: string,
  bodyParams: string[],
  languageCode = "en_US"
): Promise<WhatsAppCloudSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    return {
      ok: false,
      error: "WhatsApp Cloud API not configured (missing WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  if (!templateName) {
    return { ok: false, error: "No WhatsApp template name configured (WHATSAPP_TEMPLATE_NAME_RENEWAL)" };
  }

  const to = toE164(toPhone);
  if (!to) {
    return { ok: false, error: "No phone number on file" };
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`;

  const body = {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        {
          type: "body",
          parameters: bodyParams.map((text) => ({ type: "text", text })),
        },
      ],
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { message?: string; type?: string; code?: number; error_subcode?: number };
    };

    if (!res.ok || data.error) {
      const err = data.error;
      const detail = err
        ? `[${err.code ?? res.status}${err.error_subcode ? `/${err.error_subcode}` : ""}] ${err.message ?? "Unknown error"}`
        : `HTTP ${res.status}`;
      return { ok: false, error: detail };
    }

    return { ok: true, messageId: data.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/* ── Fonnte / Twilio sender (used by onboarding/applications flow) ──────── */

export async function sendWhatsApp(phone: string, message: string): Promise<void> {
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned) throw new Error("No phone number");

  const fonnteToken = process.env.FONNTE_TOKEN;
  if (fonnteToken) {
    const res = await fetch("https://api.fonnte.com/send", {
      method: "POST",
      headers: { Authorization: fonnteToken, "Content-Type": "application/json" },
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

/** Send a document (e.g. signed Terms & Conditions PDF) via WhatsApp using a public URL. */
export async function sendWhatsAppDocument(phone: string, message: string, documentUrl: string, filename: string): Promise<void> {
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned) throw new Error("No phone number");

  const fonnteToken = process.env.FONNTE_TOKEN;
  if (fonnteToken) {
    const res = await fetch("https://api.fonnte.com/send", {
      method: "POST",
      headers: { Authorization: fonnteToken, "Content-Type": "application/json" },
      body: JSON.stringify({ target: cleaned, message, url: documentUrl, filename, typing: true, delay: 2 }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Fonnte error ${res.status}: ${body}`);
    }
    const json = (await res.json()) as { status?: boolean; reason?: string };
    if (json.status === false) throw new Error(json.reason || "Fonnte rejected message");
    return;
  }

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (sid && token && from) {
    const formData = new URLSearchParams({
      From: `whatsapp:${from}`,
      To: `whatsapp:+${cleaned}`,
      Body: message,
      MediaUrl: documentUrl,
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
