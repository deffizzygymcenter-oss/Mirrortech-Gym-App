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
import { db, membersTable, paystackOrdersTable, packagesTable, applicationsTable, staffAlertsTable, usersTable, eq, and, desc } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { logger } from "../lib/logger.js";
import { sendSms, isSmsConfigured } from "../lib/sms.js";
import { sendEmail, isEmailConfigured } from "../lib/email.js";
import { activateMembership } from "../lib/membership-activation.js";
import {
  isPaystackConfigured,
  initializeTransaction,
  verifyTransaction,
  createOrFetchPlan,
  listPlans,
  fetchSubscription,
  cancelSubscription,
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
  const role = payload.role.toLowerCase().replace(/[\s_-]/g, "");
  if (!["admin", "manager", "frontdesk", "cashier"].includes(role)) {
    res.status(403).json({ error: "Staff access required" });
    return;
  }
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
  memberId?: string;       // renewal flow: ID of existing member
  applicationId?: string; // new-registration flow: ID of pending application
  packageName: string;
  amountPesewas: number;
  exp: number;
  planCode?: string;       // recurring billing: Paystack plan_code; when set, initialize includes plan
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

/* ── Subscription cancel OTP store ───────────────────────────────────────── */
/**
 * Server-side store for pending subscription-cancel OTPs.
 *
 * Flow:
 *   POST /paystack/subscription-cancel-intent
 *     → generates a 6-digit OTP, stores it hashed here, sends SMS to member
 *     → returns an opaque otpRequestId (UUID) to the client
 *
 *   POST /paystack/subscription-cancel
 *     → accepts { otpRequestId, otp }
 *     → verifies OTP hash + TTL + not-used
 *     → marks entry used (single-use; replay → 401)
 *     → cancels subscription with conditional DB update
 *
 * This ensures:
 *   1. OTPs are proof-of-phone-possession, not just phone knowledge.
 *   2. Each OTP is usable exactly once (replay-safe).
 *   3. memberId/subscriptionCode are bound server-side; client supplies neither.
 */
interface PendingCancelOtp {
  memberId: string;
  subscriptionCode: string;
  otpHash: string;    // SHA-256 hex of the 6-digit OTP
  expiresAt: number;  // Date.now() + 10 min
  used: boolean;
}
const cancelOtpStore = new Map<string, PendingCancelOtp>();

function pruneOtpStore(): void {
  const now = Date.now();
  for (const [id, entry] of cancelOtpStore) {
    if (now > entry.expiresAt) cancelOtpStore.delete(id);
  }
}

function generateOtp(): string {
  // 6-digit numeric OTP; crypto.randomInt for uniform distribution
  return String(crypto.randomInt(100_000, 1_000_000));
}

function hashOtp(otp: string): string {
  return crypto.createHash("sha256").update(otp).digest("hex");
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

  // ── New-registration auto-approval path ─────────────────────────────────
  // When the order was created from a registration intent token, there is no
  // member yet.  We atomically claim the application by transitioning it from
  // "pending" → "approved" with a guarded UPDATE RETURNING — exactly as
  // activateMembership claims a renewal order.  If another payment beat us to
  // it (concurrent webhook + verify), the UPDATE returns 0 rows and we skip
  // member creation, linking this order to the already-created member instead.
  const applicationId = (meta.applicationId as string) ?? "";
  if (!order.memberId && applicationId && packageName) {
    const expectedPesewas = meta.expectedAmountPesewas as number | undefined;
    if (expectedPesewas !== undefined && tx.amount !== expectedPesewas) {
      logger.warn(
        { reference: order.reference, txAmount: tx.amount, expected: expectedPesewas },
        "Paystack registration: amount mismatch — blocking auto-approval",
      );
      await db.update(paystackOrdersTable).set({
        status: "failed", updatedAt: new Date(),
        metadata: { ...meta, activationSkipped: "amount_mismatch" },
      }).where(eq(paystackOrdersTable.id, order.id));
      return "failed";
    }

    // Fetch application data upfront (name, phone, email, etc.)
    const appRows = await db.select().from(applicationsTable)
      .where(eq(applicationsTable.id, applicationId)).limit(1);
    if (!appRows.length) throw new Error(`Application ${applicationId} not found`);
    const app = appRows[0];

    // ── Atomic claim — only the first successful payment creates a member ──
    // Conditional UPDATE: transitions pending → approved iff status is still
    // "pending".  Returns the row if claimed; empty array if already approved.
    const claimed = await db
      .update(applicationsTable)
      .set({ status: "approved", updatedAt: new Date() })
      .where(and(
        eq(applicationsTable.id, applicationId),
        eq(applicationsTable.status, "pending"),
      ))
      .returning({ id: applicationsTable.id });

    if (!claimed.length) {
      // Another payment already created the member — link this order to it
      // and mark success without creating a duplicate.
      logger.warn(
        { applicationId, reference: order.reference },
        "Registration: application already approved by an earlier payment — skipping duplicate member creation",
      );
      let existingMemberId: string | null = null;
      if (app.employeeNo) {
        const memRows = await db
          .select({ id: membersTable.id })
          .from(membersTable)
          .where(eq(membersTable.employeeNo, app.employeeNo))
          .limit(1);
        existingMemberId = memRows[0]?.id ?? null;
      }
      await db.update(paystackOrdersTable)
        .set({
          memberId: existingMemberId,
          status: "success",
          smsSent: "skip",
          updatedAt: new Date(),
          metadata: { ...meta, duplicateRegistration: true },
        })
        .where(eq(paystackOrdersTable.id, order.id));
      return "activated";
    }

    // ── Exclusive claim held — create the member ───────────────────────────
    try {
      // Generate member number
      const allMembers = await db
        .select({ employeeNo: membersTable.employeeNo })
        .from(membersTable);
      const nums = allMembers
        .map((r) => parseInt(r.employeeNo.replace(/\D/g, ""), 10))
        .filter(Boolean);
      const max = nums.length ? Math.max(...nums) : 0;
      const employeeNo = `MBR${String(max + 1).padStart(4, "0")}`;

      const start = app.preferredStartDate || new Date().toISOString().slice(0, 10);
      const months = await getPackageMonths(packageName);
      const endDate = addMonths(start, months);
      const newMemberId = crypto.randomUUID();

      await db.insert(membersTable).values({
        id: newMemberId,
        employeeNo,
        name: app.name,
        phone: app.phone,
        email: app.email,
        emergencyName: app.emergencyName,
        emergencyPhone: app.emergencyPhone,
        packageName,
        startDate: start,
        endDate,
        credentialType: "qr",
        paymentMethod: "paystack",
        paymentAmount: String(amountGhs),
        paymentRef: order.reference,
        paymentDate: new Date().toISOString().slice(0, 10),
        dateOfBirth: "",
        renewalHistory: [],
        groupId: null,
        primaryPayerId: null,
        ...(app.facePhotoUrl ? { photoUrl: app.facePhotoUrl, hasFaceEnrolled: false } : {}),
      });

      // Stamp the application with the new member details (employeeNo, dates, etc.)
      await db.update(applicationsTable).set({
        employeeNo, credentialType: "qr",
        startDate: start, endDate,
        paymentMethod: "paystack",
        paymentAmount: String(amountGhs),
        paymentRef: order.reference,
      }).where(eq(applicationsTable.id, applicationId));

      // Link order → newly created member for future lookups
      await db.update(paystackOrdersTable)
        .set({ memberId: newMemberId })
        .where(eq(paystackOrdersTable.id, order.id));

      // Send welcome SMS
      if (app.phone && isSmsConfigured()) {
        const expFmt = new Date(endDate).toLocaleDateString("en-GH", {
          year: "numeric", month: "long", day: "numeric",
        });
        const msg =
          `Welcome to Deffizzy Gym, ${app.name}! ` +
          `Member No: ${employeeNo}. ` +
          `${packageName} plan confirmed — valid to ${expFmt}. ` +
          `Payment received via Paystack. ` +
          `Please visit the front desk to activate your face access. Welcome aboard!`;
        sendSms(app.phone, msg).catch((e) =>
          logger.warn({ err: e }, "Registration welcome SMS failed"),
        );
      }
    } catch (approvalErr) {
      // Revert the application claim so a retry can attempt activation again
      logger.error({ err: approvalErr, applicationId }, "Registration auto-approval failed — reverting application to pending");
      await db.update(applicationsTable)
        .set({ status: "pending", updatedAt: new Date() })
        .where(eq(applicationsTable.id, applicationId));
      await db.update(paystackOrdersTable)
        .set({
          status: "pending", updatedAt: new Date(),
          metadata: { ...meta, lastActivationError: String(approvalErr) },
        })
        .where(and(eq(paystackOrdersTable.id, order.id), eq(paystackOrdersTable.status, "processing")));
      throw approvalErr;
    }

    // Commit order success
    await db.update(paystackOrdersTable)
      .set({ status: "success", smsSent: "yes", updatedAt: new Date() })
      .where(eq(paystackOrdersTable.id, order.id));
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
 * Optional `recurring: true` — also looks up (or creates) a Paystack plan for
 * the package and embeds the plan_code in the token.  When /initialize sees a
 * planCode in the token it passes `plan` to Paystack, which automatically
 * creates a subscription after the first successful charge.
 *
 * The token expires in 30 minutes and is verified in /initialize.
 */
router.post("/paystack/renewal-intent", async (req: Request, res: Response) => {
  const { phone, packageName, recurring } =
    req.body as { phone?: string; packageName?: string; recurring?: boolean };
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
  const pkgRows = await db.select({
    price: packagesTable.price,
    renewalPrice: packagesTable.renewalPrice,
    months: packagesTable.months,
    packageType: packagesTable.packageType,
    frozen: packagesTable.frozen,
  })
    .from(packagesTable)
    .where(eq(packagesTable.name, packageName))
    .limit(1);
  if (!pkgRows.length) {
    return void res.status(404).json({ error: "Package not found" });
  }
  const pkg = pkgRows[0];
  if (pkg.frozen) {
    return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
  }
  const amountGhs = Number(pkg.renewalPrice ?? pkg.price);
  const amountPesewas = ghsToPesewas(amountGhs);

  // ── Recurring billing: look up or create a Paystack plan ─────────────────
  let planCode: string | undefined;
  if (recurring) {
    if (!isPaystackConfigured()) {
      return void res.status(503).json({
        error: "Recurring billing is not available — Paystack is not configured.",
      });
    }
    try {
      // Determine billing interval from package duration
      const months = pkg.months ?? 1;
      const interval: "monthly" | "quarterly" | "annually" =
        months >= 12 ? "annually" : months >= 3 ? "quarterly" : "monthly";

      // Use plan cache first to avoid extra API calls
      if (planCache.has(packageName)) {
        planCode = planCache.get(packageName)!;
      } else {
        const plan = await createOrFetchPlan({
          name: `Deffizzy Gym — ${packageName}`,
          interval,
          amount: amountPesewas,
        });
        planCode = plan.plan_code;
        planCache.set(packageName, planCode);
      }
    } catch (err) {
      logger.error({ err, packageName }, "Failed to look up/create Paystack plan for recurring intent");
      return void res.status(502).json({
        error: "Could not set up recurring billing plan. Please try paying once instead.",
      });
    }
  }

  const intentToken = createIntentToken({
    memberId: member.id,
    packageName,
    amountPesewas,
    ...(planCode ? { planCode } : {}),
  });

  res.json({
    intentToken,
    memberName: member.name,
    amountGhs,
    amountPesewas,
    planCode,
  });
});

/* ── POST /paystack/registration-intent ──────────────────────────────────── */
/**
 * PUBLIC endpoint — issues a short-lived signed token for a new-member
 * registration payment.  Looks up the package price from the DB (using the
 * standard first-time `price`, not `renewalPrice`) and binds it together with
 * the pending applicationId so the client cannot supply a different package or
 * under-pay.
 *
 * The token expires in 30 minutes and is consumed by POST /paystack/initialize.
 */
router.post("/paystack/registration-intent", async (req: Request, res: Response) => {
  const { applicationId, packageName } =
    req.body as { applicationId?: string; packageName?: string };
  if (!applicationId || !packageName) {
    return void res
      .status(400)
      .json({ error: "applicationId and packageName are required" });
  }

  // Verify application exists and is still awaiting payment
  const appRows = await db
    .select({ id: applicationsTable.id, status: applicationsTable.status })
    .from(applicationsTable)
    .where(eq(applicationsTable.id, applicationId))
    .limit(1);
  if (!appRows.length) {
    return void res.status(404).json({ error: "Application not found" });
  }
  if (appRows[0].status !== "pending") {
    return void res
      .status(409)
      .json({ error: "This application has already been processed" });
  }

  // Look up package — new registrations use the standard price (not renewalPrice)
  const pkgRows = await db
    .select({ price: packagesTable.price, frozen: packagesTable.frozen })
    .from(packagesTable)
    .where(eq(packagesTable.name, packageName))
    .limit(1);
  if (!pkgRows.length) {
    return void res.status(404).json({ error: "Package not found" });
  }
  if (pkgRows[0].frozen) {
    return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
  }

  const amountGhs = Number(pkgRows[0].price);
  const amountPesewas = ghsToPesewas(amountGhs);

  const intentToken = createIntentToken({ applicationId, packageName, amountPesewas });

  res.json({ intentToken, amountGhs, amountPesewas });
});

/* ── POST /paystack/initialize ────────────────────────────────────────────── */
/**
 * Four distinct authorization paths — only one applies per request:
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
 *
 *  D) New-member registration — `registrationIntentToken` present.
 *     applicationId, packageName, and amountPesewas come from the token.
 *     On success, processSuccessfulPayment auto-creates the member record.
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
    // Public renewal path (existing member)
    renewalIntentToken?: string;
    // New-member registration path
    registrationIntentToken?: string;
  };

  const { customerEmail, customerPhone = "" } = body;
  if (!customerEmail) {
    return void res.status(400).json({ error: "customerEmail is required" });
  }

  let resolvedMemberId: string | null = null;
  let resolvedApplicationId: string | null = null;
  let resolvedPackageName = "";
  let resolvedAmountGhs: number;
  let resolvedAmountPesewas: number;
  let itemType = body.itemType ?? "one_time";
  let itemName = body.itemName ?? "Gym Payment";

  // ── Path D: new-member registration via server-signed intent token ─────────
  if (body.registrationIntentToken) {
    const intent = verifyIntentToken(body.registrationIntentToken);
    if (!intent || !intent.applicationId) {
      return void res.status(401).json({ error: "Registration token is invalid or has expired. Please restart the process." });
    }
    resolvedApplicationId = intent.applicationId;
    resolvedPackageName = intent.packageName;
    resolvedAmountPesewas = intent.amountPesewas;
    resolvedAmountGhs = resolvedAmountPesewas / 100;
    itemType = "membership";
    itemName = intent.packageName;

  // ── Path B: public renewal via server-signed intent token ─────────────────
  } else if (body.renewalIntentToken) {
    const intent = verifyIntentToken(body.renewalIntentToken);
    if (!intent || !intent.memberId) {
      return void res.status(401).json({ error: "Renewal token is invalid or has expired. Please restart the renewal process." });
    }
    resolvedMemberId = intent.memberId;
    resolvedPackageName = intent.packageName;
    resolvedAmountPesewas = intent.amountPesewas;
    resolvedAmountGhs = resolvedAmountPesewas / 100;
    itemType = intent.planCode ? "subscription" : "membership";
    itemName = intent.packageName;
    // Carry the planCode forward so we pass it to Paystack below
    if (intent.planCode) {
      (body as Record<string, unknown>)._resolvedPlanCode = intent.planCode;
    }

  // ── Path A: authenticated staff ────────────────────────────────────────────
  } else if (isStaffRequest(req)) {
    resolvedMemberId = body.memberId ?? null;
    resolvedPackageName = body.packageName ?? "";

    if (resolvedPackageName) {
      // Look up DB price — never trust client-supplied amount for named packages
      const pkgRows = await db.select({ price: packagesTable.price, renewalPrice: packagesTable.renewalPrice, frozen: packagesTable.frozen })
        .from(packagesTable)
        .where(eq(packagesTable.name, resolvedPackageName))
        .limit(1);
      if (!pkgRows.length) {
        return void res.status(404).json({ error: `Package "${resolvedPackageName}" not found` });
      }
      const pkg = pkgRows[0];
      if (pkg.frozen) {
        return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
      }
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
    memberId: resolvedMemberId, // null for new-registration path (member created on payment success)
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
      // applicationId links this order to a pending registration (Path D)
      applicationId: resolvedApplicationId ?? undefined,
      // Server-computed expected amount — verified in processSuccessfulPayment before activation
      expectedAmountPesewas:
        (resolvedMemberId || resolvedApplicationId) && resolvedPackageName
          ? resolvedAmountPesewas
          : undefined,
    },
  });

  // Extract planCode if it was embedded by Path B (recurring renewal)
  const resolvedPlanCode = (body as Record<string, unknown>)._resolvedPlanCode as string | undefined;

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
        applicationId: resolvedApplicationId,
        customerPhone,
      },
      ...(resolvedPlanCode ? { plan: resolvedPlanCode } : {}),
    });

    logger.info(
      {
        reference,
        amountGhs: resolvedAmountGhs,
        itemName,
        memberId: resolvedMemberId,
        applicationId: resolvedApplicationId,
        planCode: resolvedPlanCode,
      },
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
        /** Present on subscription renewal charges — absent on one-time payments */
        subscription?: { subscription_code: string; plan?: { plan_code?: string } };
        plan?: { plan_code?: string; name?: string };
      };

      // ── Subscription auto-renewal path ────────────────────────────────────
      // When Paystack auto-charges a recurring subscription, it fires
      // charge.success with data.subscription.subscription_code set.
      // These charges have brand-new references (never in /initialize) — we
      // must find the member by their stored subscriptionCode and extend their
      // endDate directly, bypassing the order-lookup path below.
      //
      // Uses the same atomic pending → processing claim as processSuccessfulPayment
      // so that duplicate/concurrent webhook deliveries for the same reference
      // can never double-extend the membership.
      if (data.subscription?.subscription_code) {
        const subCode = data.subscription.subscription_code;

        // ── Step 1: ensure exactly one order row exists for this reference ──
        // INSERT ... ON CONFLICT DO NOTHING pattern: try to insert a pending
        // order; if the reference already exists, skip insertion.  Either way,
        // we read back the row so we have its id.
        const existing = await db
          .select({ id: paystackOrdersTable.id, status: paystackOrdersTable.status })
          .from(paystackOrdersTable)
          .where(eq(paystackOrdersTable.reference, data.reference))
          .limit(1);

        let orderId: string;
        if (!existing.length) {
          // Find member first so we can stamp the order with memberId
          const memberRows = await db.select().from(membersTable)
            .where(eq(membersTable.paystackSubscriptionCode, subCode)).limit(1);
          if (!memberRows.length) {
            logger.warn(
              { subCode, email: data.customer.email },
              "Webhook: subscription renewal: no matching active subscription — cannot extend membership",
            );
            return;
          }
          const m = memberRows[0];
          orderId = crypto.randomUUID();
          await db.insert(paystackOrdersTable).values({
            id: orderId,
            reference: data.reference,
            type: "subscription",
            memberId: m.id,
            customerEmail: data.customer.email,
            customerPhone: m.phone,
            amount: String(data.amount / 100),
            currency: "GHS",
            channel: data.channel,
            status: "pending",
            paystackEventId: eventId,
            metadata: {
              itemType: "subscription",
              itemName: m.packageName,
              packageName: m.packageName,
              subscriptionCode: subCode,
            },
          });
        } else {
          orderId = existing[0].id;
          if (existing[0].status === "success") {
            logger.info({ reference: data.reference, subCode }, "Webhook: subscription renewal already processed — skip");
            return;
          }
        }

        // ── Step 2: atomic claim — pending → processing ────────────────────
        // Only the process that wins this UPDATE is allowed to call
        // activateMembership.  Concurrent webhook deliveries lose the race
        // and exit here, so the membership is extended exactly once.
        const claimed = await db
          .update(paystackOrdersTable)
          .set({ status: "processing", channel: data.channel, updatedAt: new Date() })
          .where(and(
            eq(paystackOrdersTable.id, orderId),
            eq(paystackOrdersTable.status, "pending"),
          ))
          .returning({ id: paystackOrdersTable.id });

        if (!claimed.length) {
          logger.info({ reference: data.reference, subCode }, "Webhook: subscription renewal claimed by concurrent process — skip");
          return;
        }

        // ── Step 3: fetch member & activate ───────────────────────────────
        try {
          // Re-read the order to get memberId (needed if we skipped the insert)
          const orderRow = await db.select({ memberId: paystackOrdersTable.memberId })
            .from(paystackOrdersTable).where(eq(paystackOrdersTable.id, orderId)).limit(1);
          const memberId = orderRow[0]?.memberId;
          if (!memberId) throw new Error("Renewal order has no memberId after claim");

          const memberRows = await db.select().from(membersTable)
            .where(eq(membersTable.id, memberId)).limit(1);
          if (!memberRows.length) throw new Error(`Member ${memberId} not found`);
          const member = memberRows[0];

          // The code can be cleared after this reference was first recorded
          // (for example, while staff are switching packages). Re-check it
          // immediately before activation so a queued or replayed old charge
          // can never renew a member on their new package.
          if (member.paystackSubscriptionCode !== subCode) {
            logger.info(
              { memberId, subCode, reference: data.reference },
              "Webhook: subscription is no longer active for member — skipping stale renewal",
            );
            await db.update(paystackOrdersTable)
              .set({
                status: "failed",
                updatedAt: new Date(),
                metadata: { subscriptionCode: subCode, activationSkipped: "subscription_not_active" },
              })
              .where(and(
                eq(paystackOrdersTable.id, orderId),
                eq(paystackOrdersTable.status, "processing"),
              ));
            return;
          }

          const today = new Date().toISOString().slice(0, 10);
          const baseDate =
            member.endDate && new Date(member.endDate) > new Date() ? member.endDate : today;
          const months = await getPackageMonths(member.packageName);
          const newEndDate = addMonths(baseDate, months);
          const amountGhs = data.amount / 100;

          const expFmt = new Date(newEndDate).toLocaleDateString("en-GH", {
            day: "numeric", month: "long", year: "numeric",
          });
          const renewalSms =
            `Hi ${member.name}, your ${member.packageName} membership has been automatically renewed. ` +
            `Your plan is now active until ${expFmt}. Thank you — keep training strong!`;

          await activateMembership(member.id, {
            packageName: member.packageName,
            startDate: baseDate,
            endDate: newEndDate,
            paymentMethod: "paystack",
            paymentAmount: amountGhs,
            paymentRef: data.reference,
            channel: data.channel,
            paystackSubscriptionCode: subCode,
            paystackCustomerCode: data.customer.customer_code,
            smsMessage: renewalSms,
          });

          // ── Step 4: commit ──────────────────────────────────────────────
          await db.update(paystackOrdersTable)
            .set({ status: "success", smsSent: "yes", updatedAt: new Date() })
            .where(eq(paystackOrdersTable.id, orderId));

          logger.info(
            { memberId: member.id, subCode, reference: data.reference, newEndDate },
            "Subscription auto-renewal processed — membership extended",
          );
        } catch (renewalErr) {
          // Revert to pending so the next webhook delivery can retry
          logger.error({ err: renewalErr, reference: data.reference, subCode }, "Subscription renewal activation failed — reverting to pending");
          await db.update(paystackOrdersTable)
            .set({ status: "pending", updatedAt: new Date(),
              metadata: { subscriptionCode: subCode, lastError: String(renewalErr) } })
            .where(and(eq(paystackOrdersTable.id, orderId), eq(paystackOrdersTable.status, "processing")));
        }
        return;
      }

      // ── Regular (non-subscription) charge.success path ────────────────────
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

        // Guard: if the member already has an active subscription code that differs
        // from the one in this event, a duplicate subscription was created.  Log a
        // warning and do NOT overwrite the existing code — staff must cancel the
        // duplicate manually in the Paystack dashboard.
        if (
          member.paystackSubscriptionCode &&
          member.paystackSubscriptionCode !== data.subscription_code
        ) {
          logger.warn(
            {
              memberId: member.id,
              existingCode: member.paystackSubscriptionCode,
              newCode: data.subscription_code,
              email: data.customer.email,
            },
            "Webhook subscription.create: member already has an active subscription — duplicate detected; NOT overwriting existing code. Staff must cancel the duplicate in Paystack.",
          );
          // Write a staff alert so the dashboard can surface this to staff.
          try {
            await db.insert(staffAlertsTable).values({
              id: crypto.randomUUID(),
              type: "duplicate_subscription",
              memberId: member.id,
              memberName: member.name,
              memberEmail: member.email,
              existingCode: member.paystackSubscriptionCode!,
              duplicateCode: data.subscription_code,
              dismissed: false,
            });
          } catch (alertErr) {
            logger.warn({ alertErr }, "Failed to write duplicate-subscription staff alert");
          }

          // Notify all active admin/manager users by SMS and email immediately —
          // the in-app banner is only visible when someone is logged in.
          void (async () => {
            try {
              const staffRecipients = await db
                .select()
                .from(usersTable)
                .where(eq(usersTable.status, "active"));
              const eligible = staffRecipients.filter(
                (u) => u.role === "admin" || u.role === "manager",
              );

              const smsEnabled = isSmsConfigured();
              const emailEnabled = isEmailConfigured();

              const existingCode = member.paystackSubscriptionCode!;
              const dupCode = data.subscription_code;

              const smsBody =
                `[iSHIELD ALERT] Duplicate Paystack subscription detected for ${member.name}. ` +
                `Keep: ${existingCode} | Cancel: ${dupCode}. ` +
                `Cancel the duplicate at: https://dashboard.paystack.com/#/subscriptions`;

              const emailSubject = `⚠️ Duplicate Subscription Alert — ${member.name}`;
              const emailBody =
                `A duplicate Paystack subscription was detected for the following member:\n\n` +
                `  Member:    ${member.name}\n` +
                `  Email:     ${member.email || "N/A"}\n` +
                `  Member ID: ${member.id}\n\n` +
                `  Keep (existing):   ${existingCode}\n` +
                `  Cancel (duplicate): ${dupCode}\n\n` +
                `Action required: cancel the duplicate subscription in the Paystack dashboard.\n` +
                `→ https://dashboard.paystack.com/#/subscriptions\n\n` +
                `The existing subscription has NOT been changed — the member will continue to be billed on the original plan.`;

              await Promise.allSettled(
                eligible.flatMap((u) => {
                  const tasks: Promise<unknown>[] = [];
                  if (smsEnabled && u.phone) {
                    tasks.push(
                      sendSms(u.phone, smsBody).then((r) => {
                        if (!r.ok) logger.warn({ arkeselError: r.error, staffId: u.id }, "Dup-sub alert SMS rejected");
                      }),
                    );
                  }
                  if (emailEnabled && u.email) {
                    tasks.push(
                      sendEmail(u.email, emailSubject, emailBody).catch((err) => {
                        logger.warn({ err, staffId: u.id }, "Dup-sub alert email failed");
                      }),
                    );
                  }
                  return tasks;
                }),
              );

              logger.info(
                { recipientCount: eligible.length, memberName: member.name },
                "Duplicate-subscription staff notifications dispatched",
              );
            } catch (notifyErr) {
              logger.warn({ notifyErr }, "Failed to send duplicate-subscription staff notifications");
            }
          })();

          // Do not update the DB or send SMS — the old subscription remains authoritative.
        } else {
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
        }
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

/* ── POST /paystack/subscription-cancel-intent ───────────────────────────── */
/**
 * PUBLIC — no staff auth.  Looks up the member by phone, verifies an active
 * subscription exists, then:
 *   1. Generates a single-use 6-digit OTP.
 *   2. Stores a hashed copy server-side (cancelOtpStore) with a 10-minute TTL.
 *   3. Sends the OTP to the member's registered phone via SMS.
 *   4. Returns an opaque otpRequestId (UUID) — the client supplies this back
 *      alongside the OTP to complete cancellation.
 *
 * The memberId and subscriptionCode are never sent to the client — they live
 * only in the server-side store, keyed by otpRequestId.
 */
router.post("/paystack/subscription-cancel-intent", async (req: Request, res: Response) => {
  const { phone } = req.body as { phone?: string };
  if (!phone) return void res.status(400).json({ error: "phone is required" });

  pruneOtpStore();

  const rows = await db
    .select({
      id: membersTable.id,
      name: membersTable.name,
      phone: membersTable.phone,
      packageName: membersTable.packageName,
      paystackSubscriptionCode: membersTable.paystackSubscriptionCode,
    })
    .from(membersTable)
    .where(eq(membersTable.phone, phone))
    .limit(1);

  if (!rows.length) return void res.status(404).json({ error: "Member not found" });
  const member = rows[0];

  if (!member.paystackSubscriptionCode) {
    return void res.status(404).json({ error: "No active subscription found for this account" });
  }

  if (!isSmsConfigured()) {
    return void res.status(503).json({
      error: "SMS is not configured — please visit the front desk to cancel your subscription.",
    });
  }

  const otp = generateOtp();
  const otpRequestId = crypto.randomUUID();
  cancelOtpStore.set(otpRequestId, {
    memberId: member.id,
    subscriptionCode: member.paystackSubscriptionCode,
    otpHash: hashOtp(otp),
    expiresAt: Date.now() + 10 * 60 * 1000,
    used: false,
  });

  // Send OTP SMS (best-effort — if SMS fails, we still return the requestId so
  // the UI can retry; the OTP store entry will be cleaned up after TTL)
  sendSms(
    member.phone,
    `Your Deffizzy Gym auto-renew cancellation code is: ${otp}. Valid for 10 minutes. Do not share this code.`,
  )
    .then((r) => {
      if (!r.ok) logger.warn({ arkeselError: r.error }, "Cancel OTP SMS rejected by Arkesel");
      else logger.info("Cancel OTP SMS sent");
    })
    .catch((err) => logger.warn({ err }, "Cancel OTP SMS failed"));

  logger.info({ memberId: member.id, otpRequestId }, "Subscription cancel OTP issued");
  res.json({ otpRequestId, memberName: member.name, packageName: member.packageName });
});

/* ── POST /paystack/subscription-cancel ──────────────────────────────────── */
/**
 * PUBLIC — verifies the OTP issued by the endpoint above, then:
 * 1. Marks the OTP entry used (single-use; any replay → 401).
 * 2. Re-checks that the member's DB subscription code still matches the stored
 *    code (stale-token safety: conditional UPDATE).
 * 3. Fetches the live Paystack subscription to get its email_token, cancels it.
 * 4. Clears paystackSubscriptionCode from the member row (conditional WHERE).
 * 5. Sends the member a confirmation SMS.
 */
router.post("/paystack/subscription-cancel", async (req: Request, res: Response) => {
  const { otpRequestId, otp } = req.body as { otpRequestId?: string; otp?: string };
  if (!otpRequestId || !otp) {
    return void res.status(400).json({ error: "otpRequestId and otp are required" });
  }

  pruneOtpStore();

  const entry = cancelOtpStore.get(otpRequestId);
  if (!entry) {
    return void res.status(401).json({ error: "Verification code expired or not found. Please start over." });
  }
  if (entry.used) {
    return void res.status(401).json({ error: "This verification code has already been used. Please start over." });
  }
  if (Date.now() > entry.expiresAt) {
    cancelOtpStore.delete(otpRequestId);
    return void res.status(401).json({ error: "Verification code has expired. Please start over." });
  }
  if (hashOtp(otp.trim()) !== entry.otpHash) {
    return void res.status(401).json({ error: "Incorrect verification code. Please check and try again." });
  }

  // Mark used immediately — any concurrent / replay request gets 401 above
  entry.used = true;

  if (!isPaystackConfigured()) {
    return void res.status(503).json({ error: "Paystack is not configured — please contact the front desk." });
  }

  try {
    const { memberId, subscriptionCode } = entry;

    // Fetch live subscription to get email_token required by Paystack cancel API
    let emailToken: string | undefined;
    try {
      const sub = await fetchSubscription(subscriptionCode);
      emailToken = sub.email_token;
    } catch (fetchErr) {
      // Subscription may already be cancelled on Paystack — proceed to DB cleanup
      logger.warn({ err: fetchErr, subscriptionCode }, "Could not fetch subscription — assuming already cancelled on Paystack");
    }

    if (emailToken) {
      await cancelSubscription(subscriptionCode, emailToken);
    }

    // ── Conditional UPDATE: only clear if subscriptionCode still matches ──
    // If the member was re-subscribed after the OTP was issued, the code in DB
    // will differ and we refuse to null out the new subscription.
    const updated = await db
      .update(membersTable)
      .set({ paystackSubscriptionCode: null, updatedAt: new Date() })
      .where(and(
        eq(membersTable.id, memberId),
        eq(membersTable.paystackSubscriptionCode, subscriptionCode),
      ))
      .returning({ id: membersTable.id });

    if (!updated.length) {
      // DB state changed after OTP was issued (e.g. new subscription set up)
      logger.warn({ memberId, subscriptionCode }, "Subscription cancel: DB state changed after OTP issue — refusing to clear new subscription");
      return void res.status(409).json({
        error: "Your subscription details changed since the code was sent. Please start the cancellation again.",
      });
    }

    // Confirmation SMS (best-effort)
    const memberRows = await db
      .select({ phone: membersTable.phone, name: membersTable.name })
      .from(membersTable)
      .where(eq(membersTable.id, memberId))
      .limit(1);

    if (memberRows.length && memberRows[0].phone && isSmsConfigured()) {
      const { name, phone } = memberRows[0];
      sendSms(
        phone,
        `Hi ${name}, your Deffizzy Gym auto-renew subscription has been cancelled. ` +
        `Your current membership stays active until its expiry date. ` +
        `Visit the front desk or the renewal portal anytime to set up a new subscription.`,
      )
        .then((r) => {
          if (!r.ok) logger.warn({ arkeselError: r.error }, "Subscription cancel confirm SMS rejected");
        })
        .catch((err) => logger.warn({ err }, "Subscription cancel confirm SMS failed"));
    }

    cancelOtpStore.delete(otpRequestId);
    logger.info({ memberId, subscriptionCode }, "Member self-cancelled subscription via OTP");
    res.json({ success: true });
  } catch (err) {
    logger.error({ err, otpRequestId }, "Subscription self-cancel failed");
    res.status(502).json({ error: (err as Error).message ?? "Cancellation failed. Please try again or contact the front desk." });
  }
});

/* ── GET /paystack/subscription-next-billing ─────────────────────────────── */
/**
 * PUBLIC — no staff auth required.
 * The subscriptionCode itself acts as the identity proof: only a member who
 * authenticated via the phone-lookup flow will hold their own subscriptionCode.
 *
 * Returns { nextBillingDate: "YYYY-MM-DD" } or { nextBillingDate: null } when
 * the date is unavailable (e.g. cancelled / paused subscription).
 *
 * On any Paystack error the caller should fall back gracefully.
 */
router.get("/paystack/subscription-next-billing", async (req: Request, res: Response) => {
  const subscriptionCode = String(req.query.subscriptionCode ?? "").trim();
  if (!subscriptionCode) {
    return void res.status(400).json({ error: "subscriptionCode is required" });
  }

  if (!isPaystackConfigured()) {
    return void res.status(503).json({ error: "Paystack is not configured" });
  }

  try {
    const sub = await fetchSubscription(subscriptionCode);
    // next_payment_date is an ISO datetime string like "2024-08-15T00:00:00.000Z"
    const nextBillingDate = sub.next_payment_date
      ? sub.next_payment_date.slice(0, 10)
      : null;
    res.json({ nextBillingDate });
  } catch (err) {
    logger.warn({ err, subscriptionCode }, "Could not fetch next billing date from Paystack");
    res.status(502).json({ error: (err as Error).message ?? "Could not retrieve billing date" });
  }
});

/* ── DELETE /paystack/subscriptions/:code ────────────────────────────────── */
// Cancels a Paystack subscription. Automatically fetches the email_token from
// Paystack's subscription object — no manual token entry needed by staff.
router.delete("/paystack/subscriptions/:code", requireStaff, async (req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return void res.status(503).json({ error: "Paystack not configured" });
  }

  try {
    const subCode = String(req.params.code);

    // Fetch the subscription to obtain its email_token (Paystack embeds this)
    const sub = await fetchSubscription(subCode);
    if (!sub.email_token) {
      return void res.status(502).json({ error: "Paystack did not return an email_token for this subscription. Cannot cancel." });
    }

    await cancelSubscription(subCode, sub.email_token);

    // Clear subscription code from member record
    await db.update(membersTable).set({
      paystackSubscriptionCode: null,
      updatedAt: new Date(),
    }).where(eq(membersTable.paystackSubscriptionCode, subCode));

    res.json({ success: true, message: "Subscription cancelled successfully." });
  } catch (err) {
    logger.error({ err }, "Failed to cancel Paystack subscription");
    res.status(502).json({ error: (err as Error).message });
  }
});

/* ── GET /paystack/members/subscriptions ─────────────────────────────────── */
// Returns all members that have an active Paystack subscription code stored,
// enriched with live Paystack subscription details where available.
router.get("/paystack/members/subscriptions", requireStaff, async (_req: Request, res: Response) => {
  try {
    // Fetch members with a subscription code
    const members = await db
      .select({
        id: membersTable.id,
        employeeNo: membersTable.employeeNo,
        name: membersTable.name,
        email: membersTable.email,
        phone: membersTable.phone,
        packageName: membersTable.packageName,
        paystackSubscriptionCode: membersTable.paystackSubscriptionCode,
        paystackPlanCode: membersTable.paystackPlanCode,
        paystackCustomerCode: membersTable.paystackCustomerCode,
      })
      .from(membersTable);

    // Filter to those with a subscription code
    const withSubs = members.filter((m) => m.paystackSubscriptionCode);

    // Optionally enrich with live Paystack data (non-fatal if Paystack is down)
    const enriched: Array<typeof withSubs[0] & { subscriptionStatus?: string; nextPaymentDate?: string; planName?: string; amount?: number }> = [];

    if (isPaystackConfigured()) {
      for (const m of withSubs) {
        try {
          const sub = await fetchSubscription(m.paystackSubscriptionCode!);
          enriched.push({
            ...m,
            subscriptionStatus: sub.status,
            nextPaymentDate: sub.next_payment_date,
            planName: sub.plan?.name,
            amount: sub.amount != null ? sub.amount / 100 : undefined,
          });
        } catch {
          // If subscription fetch fails, return member without live data
          enriched.push({ ...m, subscriptionStatus: "unknown" });
        }
      }
    } else {
      // Paystack not configured — return members without live enrichment
      enriched.push(...withSubs.map((m) => ({ ...m, subscriptionStatus: "unknown" })));
    }

    res.json({ subscriptions: enriched });
  } catch (err) {
    logger.error({ err }, "Failed to list member subscriptions");
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /paystack/orders/ledger ──────────────────────────────────────────── */
// Staff-only — returns successful Paystack orders enriched with member names,
// used by the Financials & Ledger tab to merge alongside cash transactions.
router.get("/paystack/orders/ledger", requireStaff, async (req: Request, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;

    let orders = await db
      .select()
      .from(paystackOrdersTable)
      .where(eq(paystackOrdersTable.status, "success"))
      .orderBy(desc(paystackOrdersTable.createdAt));

    // Optional date window (YYYY-MM-DD strings, server-local midnight boundaries)
    if (from) {
      const fromDate = new Date(from + "T00:00:00.000");
      orders = orders.filter((o) => new Date(o.createdAt) >= fromDate);
    }
    if (to) {
      const toDate = new Date(to + "T23:59:59.999");
      orders = orders.filter((o) => new Date(o.createdAt) <= toDate);
    }

    // Batch member-name lookup (one query per unique member id — table is small)
    const memberIds = [...new Set(orders.filter((o) => o.memberId).map((o) => o.memberId as string))];
    const memberMap = new Map<string, string>();
    for (const mid of memberIds) {
      const rows = await db
        .select({ id: membersTable.id, name: membersTable.name })
        .from(membersTable)
        .where(eq(membersTable.id, mid))
        .limit(1);
      if (rows[0]) memberMap.set(rows[0].id, rows[0].name);
    }

    const rows = orders.map((o) => {
      const meta = (o.metadata as Record<string, unknown>) ?? {};
      return {
        id: o.id,
        reference: o.reference,
        type: o.type,
        memberId: o.memberId,
        memberName: o.memberId ? (memberMap.get(o.memberId) ?? o.customerEmail) : o.customerEmail,
        customerEmail: o.customerEmail,
        customerPhone: o.customerPhone,
        amount: Number(o.amount),
        currency: o.currency,
        channel: o.channel,
        packageName: (meta.packageName as string) ?? "",
        itemName: (meta.itemName as string) ?? "",
        createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt),
      };
    });

    res.json({ orders: rows, total: rows.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /staff-alerts ────────────────────────────────────────────────────── */
// ?includeResolved=true returns dismissed alerts too (for audit view in Financials)
router.get("/staff-alerts", requireStaff, async (req: Request, res: Response) => {
  try {
    const includeResolved = req.query["includeResolved"] === "true";
    const alerts = await db
      .select()
      .from(staffAlertsTable)
      .where(includeResolved ? undefined : eq(staffAlertsTable.dismissed, false))
      .orderBy(desc(staffAlertsTable.createdAt));
    res.json({ alerts });
  } catch (err) {
    logger.error({ err }, "Failed to fetch staff alerts");
    res.status(500).json({ error: "Failed to fetch staff alerts" });
  }
});

/* ── POST /staff-alerts/:id/dismiss ──────────────────────────────────────── */
router.post("/staff-alerts/:id/dismiss", requireStaff, async (req: Request, res: Response) => {
  const { id } = req.params;
  const auth = req.headers.authorization;
  const payload = auth?.startsWith("Bearer ") ? decodeToken(auth.slice(7)) : null;
  const dismissedBy = payload?.name ?? payload?.username ?? "Staff";
  try {
    await db
      .update(staffAlertsTable)
      .set({ dismissed: true, dismissedAt: new Date(), dismissedBy })
      .where(eq(staffAlertsTable.id, String(id)));
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err, id }, "Failed to dismiss staff alert");
    res.status(500).json({ error: "Failed to dismiss staff alert" });
  }
});

export default router;

