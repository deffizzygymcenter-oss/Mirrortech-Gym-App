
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

