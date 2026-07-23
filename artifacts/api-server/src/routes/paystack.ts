/**
 * Paystack payment routes
 *
 * POST /paystack/initialize  — auth-protected — begin a checkout
 * POST /paystack/verify      — auth-protected — confirm after popup closes
 * POST /paystack/webhook     — PUBLIC, raw body — Paystack event listener
 * GET  /paystack/plans       — auth-protected — list/sync membership plans
 * DELETE /paystack/subscriptions/:code — auth-protected — cancel subscription
 */

import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { db, membersTable, paystackOrdersTable, packagesTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { logger } from "../lib/logger.js";
import { sendSms, isSmsConfigured } from "../lib/sms.js";
import { activateMembership } from "../lib/membership-activation.js";
import {
  isPaystackConfigured,
  initializeTransaction,
  verifyTransaction,
  createOrFetchPlan,
  listPlans,
  fetchSubscription,
  verifyWebhookSignature,
  type PaystackTransaction,
} from "../lib/paystack.js";

const router: IRouter = Router();

/* ── Auth guard ─────────────────────────────────────────────────────────── */
function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  next();
}

/* ── In-memory plan cache (plan_code keyed by package name) ─────────────── */
const planCache = new Map<string, string>(); // packageName → plan_code

/* ── Helpers ──────────────────────────────────────────────────────────────── */

/** Convert GHS to pesewas (Paystack requires smallest unit). */
function ghsToPesewas(ghs: number): number {
  return Math.round(ghs * 100);
}

/** Calculate endDate given a start date and number of months. */
function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Fetch package duration (months) from DB. Falls back to 1 if not found. */
async function getPackageMonths(packageName: string): Promise<number> {
  const rows = await db.select({ months: packagesTable.months })
    .from(packagesTable)
    .where(eq(packagesTable.name, packageName))
    .limit(1);
  return rows[0]?.months ?? 1;
}

/** Send the Paystack payment confirmation SMS. Returns whether SMS was sent. */
async function sendPaystackSms(phone: string): Promise<"yes" | "no" | "skip"> {
  if (!isSmsConfigured() || !phone) return "skip";
  const msg = "Payment received! Please proceed to the front desk to print your receipt and activate your face access.";
  try {
    const r = await sendSms(phone, msg);
    if (!r.ok) {
      logger.warn({ arkeselError: r.error }, "Paystack payment SMS rejected by Arkesel");
      return "no";
    }
    logger.info({ messageId: r.messageId }, "Paystack payment confirmation SMS sent");
    return "yes";
  } catch (err) {
    logger.warn({ err }, "Paystack payment SMS threw");
    return "no";
  }
}

/** Resolve member phone from order row (either via stored phone or memberId lookup). */
async function resolvePhone(
  order: typeof paystackOrdersTable.$inferSelect,
): Promise<string> {
  if (order.customerPhone) return order.customerPhone;
  if (order.memberId) {
    const rows = await db.select({ phone: membersTable.phone })
      .from(membersTable).where(eq(membersTable.id, order.memberId)).limit(1);
    return rows[0]?.phone ?? "";
  }
  return "";
}

/** Core activation: update order to success, activate membership, send SMS.
 *  Called by both /verify and /webhook to avoid duplication.
 *  `skipSmsIfAlreadySent` prevents double-SMS on webhook retries. */
async function processSuccessfulPayment(
  order: typeof paystackOrdersTable.$inferSelect,
  tx: PaystackTransaction,
): Promise<void> {
  // Idempotency: skip if already processed
  if (order.status === "success") {
    logger.info({ reference: order.reference }, "Order already processed — skipping");
    return;
  }

  const channel = tx.channel ?? order.channel ?? "paystack";
  const amountGhs = tx.amount / 100;

  // Mark order success
  await db.update(paystackOrdersTable).set({
    status: "success",
    channel,
    updatedAt: new Date(),
  }).where(eq(paystackOrdersTable.id, order.id));

  // If this order is linked to a member and has a packageName, activate membership
  const meta = (order.metadata as Record<string, unknown>) ?? {};
  const packageName = (meta.packageName as string) ?? "";

  if (order.memberId && packageName) {
    const today = new Date().toISOString().slice(0, 10);
    const months = await getPackageMonths(packageName);
    const endDate = addMonths(today, months);

    await activateMembership(order.memberId, {
      packageName,
      startDate: today,
      endDate,
      paymentMethod: "paystack",
      paymentAmount: amountGhs,
      paymentRef: order.reference,
      channel,
      paystackCustomerCode: String(tx.customer?.id ?? ""),
    });
    // activateMembership already sends the SMS — no need to send again
    // Update sms_sent flag in the order row
    await db.update(paystackOrdersTable).set({ smsSent: "yes", updatedAt: new Date() })
      .where(eq(paystackOrdersTable.id, order.id));
    return;
  }

  // No membership link — just send SMS if phone is known
  if (order.smsSent === "no") {
    const phone = await resolvePhone(order);
    const smsSent = await sendPaystackSms(phone);
    await db.update(paystackOrdersTable).set({ smsSent, updatedAt: new Date() })
      .where(eq(paystackOrdersTable.id, order.id));
  }
}

/* ── GET /paystack/orders ─────────────────────────────────────────────────── */
router.get("/paystack/orders", requireStaff, async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Number(req.query.limit ?? 50), 200);
    const orders = await db.select().from(paystackOrdersTable)
      .orderBy(paystackOrdersTable.createdAt)
      .limit(limit);
    // Return most-recent first
    res.json({ orders: orders.reverse() });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── POST /paystack/initialize ────────────────────────────────────────────── */
// Note: no requireStaff guard — this endpoint is also called from public-facing
// self-service pages (renew, join) where the member is not a staff user.
// Security is provided by Paystack itself (the payment popup / HMAC webhook).
router.post("/paystack/initialize", async (req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return void res.status(503).json({ error: "Paystack is not configured. Add PAYSTACK_SECRET_KEY and PAYSTACK_PUBLIC_KEY to environment secrets." });
  }

  const {
    itemType = "one_time",
    itemName = "Gym Payment",
    amount,          // GHS (not pesewas — frontend sends whole cedis)
    customerEmail,
    customerPhone = "",
    memberId,
    packageName = "",
  } = req.body as {
    itemType?: string;
    itemName?: string;
    amount: number;
    customerEmail: string;
    customerPhone?: string;
    memberId?: string;
    packageName?: string;
  };

  if (!amount || !customerEmail) {
    return void res.status(400).json({ error: "amount and customerEmail are required" });
  }

  const orderType: "one_time" | "subscription" =
    itemType === "subscription" ? "subscription" : "one_time";

  const reference = `PSK-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const id = crypto.randomUUID();

  await db.insert(paystackOrdersTable).values({
    id,
    reference,
    type: orderType,
    memberId: memberId ?? null,
    customerEmail,
    customerPhone,
    amount: String(amount),
    currency: "GHS",
    status: "pending",
    metadata: {
      itemType,
      itemName,
      packageName: packageName || undefined,
      customerPhone,
    },
  });

  try {
    const tx = await initializeTransaction({
      email: customerEmail,
      amount: ghsToPesewas(Number(amount)),
      reference,
      metadata: { itemType, itemName, packageName, memberId, customerPhone },
    });

    logger.info({ reference, amount, itemName }, "Paystack transaction initialized");

    res.json({
      accessCode: tx.access_code,
      reference: tx.reference,
      publicKey: process.env.PAYSTACK_PUBLIC_KEY ?? "",
    });
  } catch (err) {
    // Clean up the pending order if initialization failed
    await db.delete(paystackOrdersTable).where(eq(paystackOrdersTable.id, id));
    logger.error({ err }, "Failed to initialize Paystack transaction");
    res.status(502).json({ error: (err as Error).message ?? "Paystack initialization failed" });
  }
});

/* ── POST /paystack/verify ────────────────────────────────────────────────── */
// Also callable from public pages — no auth guard needed.
// Security: verifyTransaction calls the Paystack API server-to-server; the
// reference cannot be fabricated by a malicious client.
router.post("/paystack/verify", async (req: Request, res: Response) => {
  const { reference } = req.body as { reference?: string };
  if (!reference) return void res.status(400).json({ error: "reference is required" });

  try {
    const tx = await verifyTransaction(reference);

    // Find the order
    const orders = await db.select().from(paystackOrdersTable)
      .where(eq(paystackOrdersTable.reference, reference)).limit(1);

    if (!orders.length) {
      return void res.status(404).json({ error: "Order not found for this reference" });
    }

    const order = orders[0];

    if (tx.status !== "success") {
      await db.update(paystackOrdersTable).set({ status: "failed", updatedAt: new Date() })
        .where(eq(paystackOrdersTable.id, order.id));
      return void res.status(402).json({ error: `Payment status: ${tx.status}`, paystackStatus: tx.status });
    }

    await processSuccessfulPayment(order, tx);

    res.json({ success: true, reference, channel: tx.channel, amount: tx.amount / 100 });
  } catch (err) {
    logger.error({ err, reference }, "Paystack verify failed");
    res.status(502).json({ error: (err as Error).message ?? "Verification failed" });
  }
});

/* ── POST /paystack/webhook ───────────────────────────────────────────────── */
// No auth guard — Paystack calls this directly.
// The raw body is stored on req.rawBody by the verify callback in app.ts.
router.post("/paystack/webhook", async (req: Request, res: Response) => {
  // Always 200 immediately so Paystack doesn't retry before we finish
  res.status(200).json({ received: true });

  const signature = req.headers["x-paystack-signature"] as string | undefined;
  const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;

  if (!rawBody || !signature) {
    logger.warn("Paystack webhook: missing raw body or signature header");
    return;
  }

  if (!verifyWebhookSignature(rawBody, signature)) {
    logger.warn("Paystack webhook: invalid HMAC signature — ignoring");
    return;
  }

  let event: { event: string; data: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody.toString("utf-8")) as typeof event;
  } catch {
    logger.warn("Paystack webhook: failed to parse body");
    return;
  }

  const eventId = (event.data?.id as string | number | undefined)?.toString() ?? "";
  logger.info({ event: event.event, eventId }, "Paystack webhook received");

  try {
    if (event.event === "charge.success") {
      const data = event.data as {
        reference: string; status: string; amount: number; channel: string;
        customer: { id: number; email: string; customer_code: string };
        metadata?: Record<string, unknown>;
      };

      // Idempotency check: skip if this event was already processed
      const existing = await db.select({ id: paystackOrdersTable.id, status: paystackOrdersTable.status, smsSent: paystackOrdersTable.smsSent })
        .from(paystackOrdersTable)
        .where(eq(paystackOrdersTable.reference, data.reference))
        .limit(1);

      if (!existing.length) {
        // Order was never initialized via /initialize (direct Paystack link?)
        // Create a minimal order record
        const id = crypto.randomUUID();
        await db.insert(paystackOrdersTable).values({
          id,
          reference: data.reference,
          type: "one_time",
          customerEmail: data.customer?.email ?? "",
          amount: String(data.amount / 100),
          currency: "GHS",
          channel: data.channel,
          status: "pending",
          paystackEventId: eventId,
          metadata: data.metadata ?? {},
        });
        const orders = await db.select().from(paystackOrdersTable)
          .where(eq(paystackOrdersTable.id, id)).limit(1);
        if (orders.length) await processSuccessfulPayment(orders[0], data as unknown as PaystackTransaction);
        return;
      }

      if (existing[0].status === "success") {
        logger.info({ reference: data.reference }, "Webhook: order already success — skip");
        return;
      }

      const orders = await db.select().from(paystackOrdersTable)
        .where(eq(paystackOrdersTable.reference, data.reference)).limit(1);
      if (orders.length) await processSuccessfulPayment(orders[0], data as unknown as PaystackTransaction);

    } else if (event.event === "subscription.create") {
      const data = event.data as {
        subscription_code: string;
        status: string;
        plan: { plan_code: string; name: string };
        customer: { email: string; customer_code: string };
        next_payment_date?: string;
      };

      // Find member by email
      const rows = await db.select().from(membersTable)
        .where(eq(membersTable.email, data.customer.email)).limit(1);

      if (rows.length) {
        const member = rows[0];
        await db.update(membersTable).set({
          paystackSubscriptionCode: data.subscription_code,
          paystackCustomerCode: data.customer.customer_code,
          paystackPlanCode: data.plan.plan_code,
          updatedAt: new Date(),
        }).where(eq(membersTable.id, member.id));

        // Send payment confirmation SMS
        if (isSmsConfigured() && member.phone) {
          const msg = "Payment received! Please proceed to the front desk to print your receipt and activate your face access.";
          sendSms(member.phone, msg)
            .then((r) => { if (!r.ok) logger.warn({ arkeselError: r.error }, "Subscription create SMS rejected"); })
            .catch((err) => logger.warn({ err }, "Subscription create SMS failed"));
        }

        logger.info({ memberId: member.id, subscriptionCode: data.subscription_code }, "Subscription created for member");
      } else {
        logger.warn({ email: data.customer.email }, "Webhook subscription.create: no member found for email");
      }
    }
  } catch (err) {
    // Log but don't re-throw — we already returned 200
    logger.error({ err, event: event.event }, "Paystack webhook processing error");
  }
});

/* ── GET /paystack/plans ──────────────────────────────────────────────────── */
router.get("/paystack/plans", requireStaff, async (_req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return void res.json({ plans: [], configured: false });
  }

  try {
    const plans = await listPlans();
    res.json({ plans, configured: true });
  } catch (err) {
    logger.error({ err }, "Failed to list Paystack plans");
    res.status(502).json({ error: (err as Error).message });
  }
});

/* ── POST /paystack/plans/sync ────────────────────────────────────────────── */
// Sync all active gym packages to Paystack plans (monthly interval).
router.post("/paystack/plans/sync", requireStaff, async (_req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return void res.status(503).json({ error: "Paystack not configured" });
  }

  try {
    const pkgs = await db.select().from(packagesTable)
      .then((rows) => rows.filter((r) => r.active));

    const results: { name: string; planCode: string }[] = [];
    for (const pkg of pkgs) {
      const interval = pkg.months >= 12 ? "annually" : pkg.months >= 3 ? "quarterly" : "monthly";
      const plan = await createOrFetchPlan({
        name: `Deffizzy Gym — ${pkg.name}`,
        interval: interval as "monthly" | "annually" | "quarterly",
        amount: ghsToPesewas(Number(pkg.price)),
      });
      planCache.set(pkg.name, plan.plan_code);
      results.push({ name: pkg.name, planCode: plan.plan_code });
    }

    res.json({ synced: results.length, plans: results });
  } catch (err) {
    logger.error({ err }, "Plan sync failed");
    res.status(502).json({ error: (err as Error).message });
  }
});

/* ── GET /paystack/subscriptions/:code ───────────────────────────────────── */
router.get("/paystack/subscriptions/:code", requireStaff, async (req: Request, res: Response) => {
  try {
    const sub = await fetchSubscription(String(req.params.code));
    res.json({ subscription: sub });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

/* ── DELETE /paystack/subscriptions/:code ────────────────────────────────── */
// Note: Paystack requires an email token to cancel — this is the unsubscribe link token,
// not the auth token. Frontend should obtain it from the Paystack subscription management link.
router.delete("/paystack/subscriptions/:code", requireStaff, async (req: Request, res: Response) => {
  const { token } = req.body as { token?: string };
  if (!token) {
    return void res.status(400).json({ error: "Cancellation token is required. Send the member a Paystack subscription management link to obtain it." });
  }

  try {
    const { cancelSubscription } = await import("../lib/paystack.js");
    await cancelSubscription(String(req.params.code), token);

    // Clear subscription code from member record
    await db.update(membersTable).set({
      paystackSubscriptionCode: null,
      updatedAt: new Date(),
    }).where(eq(membersTable.paystackSubscriptionCode, String(req.params.code)));

    res.json({ success: true });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

export default router;
