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
import { db, membersTable, paystackOrdersTable, packagesTable, eq, and } from "@workspace/db";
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

/* ── Renewal intent tokens ───────────────────────────────────────────────── */
/**
 * A renewal intent token is a short-lived, server-signed blob that encodes:
 *   { memberId, packageName, amountPesewas, exp }
 * It is issued by POST /paystack/renewal-intent and consumed by
 * POST /paystack/initialize.  The client NEVER supplies memberId or price
 * directly for renewal flows — only this token.  HMAC-SHA256 signed with
 * SESSION_SECRET prevents forgery; exp (30 min TTL) prevents replay.
 */
interface IntentPayload {
  memberId: string;
  packageName: string;
  amountPesewas: number;
  exp: number;
}

/**
 * Returns SESSION_SECRET or throws immediately — never falls back to a weak default.
 * Any code path that signs or verifies payment intent tokens MUST call this helper.
 * If SESSION_SECRET is absent, the route returns 500 and no token is issued/accepted.
 */
function requireIntentSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) {
    logger.error("SESSION_SECRET is not set — renewal intent token signing unavailable; rejecting request");
    throw new Error(
      "Server misconfiguration: SESSION_SECRET is required for payment flows. " +
      "Contact your system administrator.",
    );
  }
  return s;
}

function createIntentToken(data: Omit<IntentPayload, "exp">): string {
  const secret = requireIntentSecret(); // throws (→ 500) if SESSION_SECRET is absent — fail closed
  const payload: IntentPayload = { ...data, exp: Date.now() + 30 * 60 * 1000 };
  const json = JSON.stringify(payload);
  const sig = crypto.createHmac("sha256", secret).update(json).digest("hex");
  return Buffer.from(JSON.stringify({ p: json, s: sig })).toString("base64url");
}

function verifyIntentToken(token: string): IntentPayload | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    // Fail closed: without the secret we cannot verify — treat all tokens as invalid
    logger.error("SESSION_SECRET is not set — cannot verify renewal intent token; rejecting");
    return null; // caller returns 401
  }
  try {
    const { p, s } = JSON.parse(Buffer.from(token, "base64url").toString("utf-8")) as { p: string; s: string };
    const expected = crypto.createHmac("sha256", secret).update(p).digest("hex");
    if (expected !== s) return null;
    const data = JSON.parse(p) as IntentPayload;
    if (Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

/* ── Helpers ──────────────────────────────────────────────────────────────── */

/** Convert GHS to pesewas (Paystack requires smallest unit). */
function ghsToPesewas(ghs: number): number {
  return Math.round(ghs * 100);
}

/** Soft auth: returns true if the request carries a valid staff JWT. */
function isStaffRequest(req: Request): boolean {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return false;
  return !!decodeToken(auth.slice(7));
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

type ProcessOutcome = "activated" | "skipped" | "failed";

/**
 * State machine: pending → processing → success | failed
 *
 * Step 1 — Atomic claim: UPDATE WHERE status='pending' → 'processing' (RETURNING).
 *   If 0 rows returned, a concurrent call already owns this order → return "skipped".
 *   Caller should re-read the persisted order to determine its actual final state.
 *
 * Step 2 — Amount integrity: if expectedAmountPesewas was stored server-side and
 *   Paystack reports a different amount → processing → failed (permanent, not retried).
 *
 * Step 3 — Activation: call activateMembership(...) to update the member record.
 *   On unexpected error → revert processing → pending so the next verify/webhook
 *   retry can re-claim and re-attempt. The activation helper is safe to retry
 *   because it always sets (not appends) the core membership fields; renewalHistory
 *   entries share the same paymentRef so duplicates can be pruned later.
 *
 * Step 4 — Commit: processing → success only after activation completes.
 */
async function processSuccessfulPayment(
  order: typeof paystackOrdersTable.$inferSelect,
  tx: PaystackTransaction,
): Promise<ProcessOutcome> {
  const channel = tx.channel ?? order.channel ?? "paystack";
  const meta = (order.metadata as Record<string, unknown>) ?? {};

  // ── Step 1: atomic claim ─────────────────────────────────────────────────
  const claimed = await db
    .update(paystackOrdersTable)
    .set({ status: "processing", channel, updatedAt: new Date() })
    .where(and(eq(paystackOrdersTable.id, order.id), eq(paystackOrdersTable.status, "pending")))
    .returning({ id: paystackOrdersTable.id });

  if (claimed.length === 0) {
    // Another process claimed this order — caller should inspect persisted state
    logger.info({ reference: order.reference }, "Order already claimed by concurrent process — skipping");
    return "skipped";
  }

  const amountGhs = tx.amount / 100;
  const packageName = (meta.packageName as string) ?? "";

  if (order.memberId && packageName) {
    // ── Step 2: amount integrity ──────────────────────────────────────────────
    // expectedAmountPesewas was stored server-side at initialize time.
    // Mismatch means the charge is wrong — mark failed (permanent) so staff review.
    const expectedPesewas = meta.expectedAmountPesewas as number | undefined;
    if (expectedPesewas !== undefined && tx.amount !== expectedPesewas) {
      logger.warn(
        { reference: order.reference, txAmount: tx.amount, expected: expectedPesewas },
        "Paystack: tx amount does not match expected package price — activation blocked",
      );
      await db.update(paystackOrdersTable).set({
        status: "failed",
        updatedAt: new Date(),
        metadata: { ...meta, activationSkipped: "amount_mismatch" },
      }).where(eq(paystackOrdersTable.id, order.id));
      return "failed";
    }

    // ── Step 3: activate membership ───────────────────────────────────────────
    try {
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
    } catch (activationErr) {
      // Transient failure — revert to pending so webhook/verify retries can work.
      logger.error({ err: activationErr, reference: order.reference }, "Activation failed — reverting to pending for retry");
      await db.update(paystackOrdersTable)
        .set({ status: "pending", updatedAt: new Date(), metadata: { ...meta, lastActivationError: String(activationErr) } })
        .where(and(eq(paystackOrdersTable.id, order.id), eq(paystackOrdersTable.status, "processing")));
      throw activationErr; // propagate so caller returns error response
    }

    // ── Step 4: commit success ────────────────────────────────────────────────
    await db.update(paystackOrdersTable)
      .set({ status: "success", smsSent: "yes", updatedAt: new Date() })
      .where(eq(paystackOrdersTable.id, order.id));
    // activateMembership already fired the confirmation SMS
    return "activated";
  }

  // No membership link — send SMS then commit
  let smsSent: "yes" | "no" | "skip" = "skip";
  if (order.smsSent === "no") {
    const phone = await resolvePhone(order);
    smsSent = await sendPaystackSms(phone);
  }
  await db.update(paystackOrdersTable)
    .set({ status: "success", smsSent, updatedAt: new Date() })
    .where(eq(paystackOrdersTable.id, order.id));
  return "activated";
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

/* ── POST /paystack/renewal-intent ───────────────────────────────────────── */
/**
 * PUBLIC endpoint — issues a short-lived signed token that binds a member
 * identity and package price, preventing the public initialize flow from
 * trusting client-supplied memberId or amount.
 *
 * The token expires in 30 minutes and is verified in /initialize.
 */
router.post("/paystack/renewal-intent", async (req: Request, res: Response) => {
  const { phone, packageName } = req.body as { phone?: string; packageName?: string };
  if (!phone || !packageName) {
    return void res.status(400).json({ error: "phone and packageName are required" });
  }

  // Look up member by phone (exact match or normalised)
  const rows = await db.select().from(membersTable)
    .where(eq(membersTable.phone, phone))
    .limit(1);
  if (!rows.length) {
    return void res.status(404).json({ error: "No member found with that phone number" });
  }
  const member = rows[0];

  // Look up package and determine the correct renewal price
  const pkgRows = await db.select({ price: packagesTable.price, renewalPrice: packagesTable.renewalPrice })
    .from(packagesTable)
    .where(eq(packagesTable.name, packageName))
    .limit(1);
  if (!pkgRows.length) {
    return void res.status(404).json({ error: "Package not found" });
  }
  const pkg = pkgRows[0];
  const amountGhs = Number(pkg.renewalPrice ?? pkg.price);
  const amountPesewas = ghsToPesewas(amountGhs);

  const intentToken = createIntentToken({ memberId: member.id, packageName, amountPesewas });

  res.json({
    intentToken,
    memberName: member.name,
    amountGhs,
    amountPesewas,
  });
});

/* ── POST /paystack/initialize ────────────────────────────────────────────── */
/**
 * Three distinct authorization paths — only one applies per request:
 *
 *  A) Staff mode  — valid Bearer JWT in Authorization header.
 *     Staff may link any memberId.  If a packageName is supplied, the server
 *     looks up the real price from the DB; the client-supplied `amount` is
 *     ignored for named-package items to prevent under-charging.
 *     Non-package items (merchandise, arbitrary PT fees) trust the client
 *     amount because staff are authenticated and accountable.
 *
 *  B) Public renewal — `renewalIntentToken` present in the request body.
 *     memberId, packageName, and amountPesewas come entirely from the
 *     server-signed token; the client cannot alter them.
 *
 *  C) Anonymous POS sale — no memberId, no packageName, no intent token.
 *     Customer pays an arbitrary amount for walk-in goods/services.
 *     No membership record is touched by the subsequent verify/webhook.
 */
router.post("/paystack/initialize", async (req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return void res.status(503).json({
      error: "Paystack is not configured. Add PAYSTACK_SECRET_KEY and PAYSTACK_PUBLIC_KEY to environment secrets.",
    });
  }

  const body = req.body as {
    itemType?: string;
    itemName?: string;
    amount?: number;
    customerEmail: string;
    customerPhone?: string;
    // Staff path
    memberId?: string;
    packageName?: string;
    // Public renewal path
    renewalIntentToken?: string;
  };

  const { customerEmail, customerPhone = "" } = body;
  if (!customerEmail) {
    return void res.status(400).json({ error: "customerEmail is required" });
  }

  let resolvedMemberId: string | null = null;
  let resolvedPackageName = "";
  let resolvedAmountGhs: number;
  let resolvedAmountPesewas: number;
  let itemType = body.itemType ?? "one_time";
  let itemName = body.itemName ?? "Gym Payment";

  // ── Path B: public renewal via server-signed intent token ─────────────────
  if (body.renewalIntentToken) {
    const intent = verifyIntentToken(body.renewalIntentToken);
    if (!intent) {
      return void res.status(401).json({ error: "Renewal token is invalid or has expired. Please restart the renewal process." });
    }
    resolvedMemberId = intent.memberId;
    resolvedPackageName = intent.packageName;
    resolvedAmountPesewas = intent.amountPesewas;
    resolvedAmountGhs = resolvedAmountPesewas / 100;
    itemType = "membership";
    itemName = intent.packageName;

  // ── Path A: authenticated staff ────────────────────────────────────────────
  } else if (isStaffRequest(req)) {
    resolvedMemberId = body.memberId ?? null;
    resolvedPackageName = body.packageName ?? "";

    if (resolvedPackageName) {
      // Look up DB price — never trust client-supplied amount for named packages
      const pkgRows = await db.select({ price: packagesTable.price, renewalPrice: packagesTable.renewalPrice })
        .from(packagesTable)
        .where(eq(packagesTable.name, resolvedPackageName))
        .limit(1);
      if (!pkgRows.length) {
        return void res.status(404).json({ error: `Package "${resolvedPackageName}" not found` });
      }
      const pkg = pkgRows[0];
      resolvedAmountGhs = Number(pkg.renewalPrice ?? pkg.price);
      resolvedAmountPesewas = ghsToPesewas(resolvedAmountGhs);
    } else {
      // Non-package item — staff is authenticated and sets the price
      if (!body.amount || Number(body.amount) <= 0) {
        return void res.status(400).json({ error: "amount is required for non-package items" });
      }
      resolvedAmountGhs = Number(body.amount);
      resolvedAmountPesewas = ghsToPesewas(resolvedAmountGhs);
    }

  // ── Path C: anonymous POS sale ─────────────────────────────────────────────
  } else {
    // No auth, no intent token → anonymous walk-in sale only (no member binding)
    if (body.memberId || body.packageName) {
      return void res.status(401).json({
        error: "Linking a member record or package requires either a valid staff session or a renewal intent token.",
      });
    }
    if (!body.amount || Number(body.amount) <= 0) {
      return void res.status(400).json({ error: "amount is required" });
    }
    resolvedAmountGhs = Number(body.amount);
    resolvedAmountPesewas = ghsToPesewas(resolvedAmountGhs);
  }

  const orderType: "one_time" | "subscription" =
    itemType === "subscription" ? "subscription" : "one_time";

  const reference = `PSK-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const id = crypto.randomUUID();

  await db.insert(paystackOrdersTable).values({
    id,
    reference,
    type: orderType,
    memberId: resolvedMemberId,
    customerEmail,
    customerPhone,
    amount: String(resolvedAmountGhs),
    currency: "GHS",
    status: "pending",
    metadata: {
      itemType,
      itemName,
      packageName: resolvedPackageName || undefined,
      customerPhone,
      // Store server-computed expected amount for verification in processSuccessfulPayment
      expectedAmountPesewas: resolvedMemberId && resolvedPackageName ? resolvedAmountPesewas : undefined,
    },
  });

  try {
    const tx = await initializeTransaction({
      email: customerEmail,
      amount: resolvedAmountPesewas,
      reference,
      metadata: {
        itemType,
        itemName,
        packageName: resolvedPackageName,
        memberId: resolvedMemberId,
        customerPhone,
      },
    });

    logger.info(
      { reference, amountGhs: resolvedAmountGhs, itemName, memberId: resolvedMemberId },
      "Paystack transaction initialized",
    );

    res.json({
      accessCode: tx.access_code,
      reference: tx.reference,
      publicKey: process.env.PAYSTACK_PUBLIC_KEY ?? "",
    });
  } catch (err) {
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

    let outcome = await processSuccessfulPayment(order, tx);

    // When skipped (concurrent webhook/verify already claimed this order),
    // re-read the persisted order to surface the actual final state.
    if (outcome === "skipped") {
      const persisted = await db.select({ status: paystackOrdersTable.status })
        .from(paystackOrdersTable)
        .where(eq(paystackOrdersTable.reference, reference))
        .limit(1);
      const persistedStatus = persisted[0]?.status ?? "pending";
      if (persistedStatus === "success") {
        outcome = "activated"; // already processed by concurrent call — treat as success
      } else if (persistedStatus === "failed") {
        return void res.status(402).json({
          error: "Payment amount did not match the expected package price. Membership was not activated. Please contact the front desk.",
          outcome: "amount_mismatch",
          reference,
          channel: tx.channel,
          amount: tx.amount / 100,
        });
      } else {
        // still processing or pending — concurrent call in-flight; ask client to retry
        return void res.status(202).json({
          success: false,
          outcome: "processing",
          message: "Payment is being processed. Please wait a moment and try again.",
          reference,
        });
      }
    }

    if (outcome === "failed") {
      return void res.status(402).json({
        error: "Payment amount did not match the expected package price. Membership was not activated. Please contact the front desk.",
        outcome: "amount_mismatch",
        reference,
        channel: tx.channel,
        amount: tx.amount / 100,
      });
    }

    res.json({
      success: true,
      outcome,   // "activated"
      reference,
      channel: tx.channel,
      amount: tx.amount / 100,
    });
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
