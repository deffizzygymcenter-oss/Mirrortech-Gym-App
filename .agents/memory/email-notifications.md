---
name: Email & notifications
description: How email sending and WhatsApp notifications work in iSHIELD
---

## Email: Resend SDK (not SMTP/nodemailer)
- Helper: `artifacts/api-server/src/lib/email.ts`
- Env var: `RESEND_API_KEY` — if absent, email is silently skipped (fire-and-forget)
- Optional: `RESEND_FROM` — default sender address
- Exports: `sendEmail`, `sendWelcomeEmail`, `sendRenewalEmail`, `sendPaymentReceiptEmail`, `isResendConfigured`
- Welcome + receipt email fired fire-and-forget on POST /api/members (new member only)
- Renewal + receipt email fired fire-and-forget on POST /api/members/:id/renew

**Why:** Resend has a cleaner SDK, better deliverability, and 3,000 free emails/month vs SMTP setup friction.

## WhatsApp: wa.me links (zero cost, zero API)
- Built into MarketingTab `WhatsAppPanel` component — frontend only, no backend involvement
- Ghana phone normalisation: numbers starting with `0` → prefixed with `233`
- Link format: `https://wa.me/<number>?text=<encoded message>`
- Per-member "Edit Msg" textarea lets staff customise before clicking

**Why:** Free, no API registration, works immediately. Staff clicks "Open WA" and just hits send in WhatsApp Web/App.

## Notification logs
- Table: `notification_logs` in Neon (lib/db/src/schema/notification_logs.ts)
- Written by `appendLog()` in scheduler.ts (async, non-fatal on failure)
- Read by GET /api/notifications/log (desc sentAt, limit 500)

## Scheduler
- Config stored in data/schedule-config.json (intentionally stays as file — singleton)
- Sends email only (WhatsApp removed from scheduler; handled manually via links)
- Channels default changed from ["email","whatsapp"] to ["email"]
