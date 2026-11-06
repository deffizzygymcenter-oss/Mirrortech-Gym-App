---
name: Email & notifications
description: Email, Arkesel SMS, and delivery-log behavior in iSHIELD
---

## Email: Resend SDK (not SMTP/nodemailer)
- Helper: `artifacts/api-server/src/lib/email.ts`
- Env var: `RESEND_API_KEY` — if absent, email is silently skipped (fire-and-forget)
- Optional: `RESEND_FROM` — default sender address
- Exports: `sendEmail`, `sendWelcomeEmail`, `sendRenewalEmail`, `sendPaymentReceiptEmail`, `isResendConfigured`
- Welcome + receipt email fired fire-and-forget on POST /api/members (new member only)
- Renewal + receipt email fired fire-and-forget on POST /api/members/:id/renew

**Why:** Resend has a cleaner SDK, better deliverability, and 3,000 free emails/month vs SMTP setup friction.

## SMS: Arkesel
- Sent through Arkesel API v2 using `ARKESEL_API_KEY`.
- Ghana local numbers beginning with `0` are normalized to the `233` country prefix.
- A successful test SMS verifies one request/recipient; it does not guarantee bulk recipients are valid or accepted.
- Arkesel rejects Unicode SMS above 402 characters; validate after per-member token expansion and before starting a bulk campaign.
- Bulk results are recorded per recipient. A `failed` status must be investigated using the provider error, not the channel's configured/connected indicator.

**Why:** Provider configuration and recipient delivery are separate checks; long personalized messages can fail after a bulk run has already started, so validate the full audience before sending.

## Notification logs
- Stored in the provider-neutral `notification_logs` table.
- Marketing sends append a per-recipient entry including status and provider error.
- Read by GET `/api/notifications/log` (newest first, max 500).
- Legacy `waError` is also used to store SMS error text.

## Scheduler
- Birthday and payment notification configurations are file-backed; marketing logs are persisted in the database.
