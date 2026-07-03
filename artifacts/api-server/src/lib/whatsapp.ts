/* Shared WhatsApp sender — used by notifications.ts and applications.ts */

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
