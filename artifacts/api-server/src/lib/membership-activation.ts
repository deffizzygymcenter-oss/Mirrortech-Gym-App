/**
 * Shared membership activation / extension logic.
 *
 * Called from:
 *  - POST /applications/:id/approve  (applications.ts)
 *  - POST /members/:id/renew          (members.ts)
 *  - POST /paystack/webhook           (paystack.ts)  — charge.success / subscription.create
 *  - POST /paystack/verify            (paystack.ts)  — manual verify after popup
 *
 * Appends a RenewalEntry to the member's renewalHistory when the member already
 * exists and is being renewed; otherwise this helper should not be used for
 * first-time enrollments (those stay in applications.ts).
 *
 * Group renewals are applied to every member whose groupId points at the
 * initiating member's primary payer. The payment is recorded on the primary
 * payer only, so a group renewal cannot create duplicate revenue entries.
 */

import { db, membersTable, packagesTable, eq } from "@workspace/db";
import { logger } from "./logger.js";
import { sendSms, isSmsConfigured } from "./sms.js";

export interface ActivationParams {
  packageName: string;
  startDate: string;      // YYYY-MM-DD
  endDate: string;        // YYYY-MM-DD
  paymentMethod: string;  // "paystack" | "momo" | "cash" | ...
  paymentAmount: number;
  paymentRef: string;     // Paystack reference or manual ref
  channel?: string;       // paystack channel: card | mobile_money | bank
  paystackSubscriptionCode?: string;
  paystackCustomerCode?: string;
  paystackPlanCode?: string;
  approvedBy?: string;
  /**
   * Custom SMS to send after activation.
   *  - undefined (default) → send the standard "proceed to front desk" message
   *  - null                → skip SMS entirely (caller sends its own)
   *  - string              → send this message instead of the default
   */
  smsMessage?: string | null;
}

/**
 * Extends / renews an existing member's membership and sends the Paystack
 * confirmation SMS immediately.
 *
 * Returns the updated member row, or null if the member was not found.
 */
export async function activateMembership(
  memberId: string,
  params: ActivationParams,
): Promise<(typeof membersTable.$inferSelect) | null> {
  const rows = await db
    .select()
    .from(membersTable)
    .where(eq(membersTable.id, memberId))
    .limit(1);

  if (!rows.length) {
    logger.warn({ memberId }, "activateMembership: member not found");
    return null;
  }

  const existing = rows[0];

  const packageRows = await db
    .select({ packageType: packagesTable.packageType })
    .from(packagesTable)
    .where(eq(packagesTable.name, params.packageName))
    .limit(1);
  const isGroupRenewal = packageRows[0]?.packageType === "group";

  interface RenewalEntry {
    date: string; oldEndDate: string; newEndDate: string;
    packageName: string; paymentAmount: number;
    paymentMethod: string; paymentRef: string; approvedBy?: string;
  }

  const groupRows = existing.groupId
    ? await db.select().from(membersTable).where(eq(membersTable.groupId, existing.groupId))
    : [existing];
  const leavesGroup = Boolean(existing.groupId && !isGroupRenewal);
  const affected = existing.groupId && isGroupRenewal
    ? (groupRows.length ? groupRows : [existing])
    : [existing];
  const primaryPayerId = existing.groupId ?? existing.id;
  const now = new Date();
  const paymentDate = now.toISOString().slice(0, 10);

  await db.transaction(async (tx) => {
    if (leavesGroup && existing.groupId) {
      // A primary payer cannot leave behind a group keyed by their member ID.
      // Dissolve the group in that case; otherwise detach only the departing
      // member and clear the primary's group marker when they have no
      // sub-members left.
      if (existing.id === primaryPayerId) {
        await tx.update(membersTable)
          .set({ groupId: null, primaryPayerId: null, updatedAt: now })
          .where(eq(membersTable.groupId, primaryPayerId));
      } else {
        await tx.update(membersTable)
          .set({ groupId: null, primaryPayerId: null, updatedAt: now })
          .where(eq(membersTable.id, existing.id));

        const remainingSubMembers = groupRows.filter(
          (member) => member.id !== existing.id && member.id !== primaryPayerId,
        );
        if (remainingSubMembers.length === 0) {
          await tx.update(membersTable)
            .set({ groupId: null, updatedAt: now })
            .where(eq(membersTable.id, primaryPayerId));
        }
      }
    }

    for (const member of affected) {
      const isPrimaryPayer = member.id === primaryPayerId;
      const memberPaymentAmount = isGroupRenewal
        ? (isPrimaryPayer ? params.paymentAmount : 0)
        : params.paymentAmount;
      const memberPaymentMethod = isGroupRenewal && !isPrimaryPayer ? "group" : params.paymentMethod;
      const memberPaymentRef = isGroupRenewal && !isPrimaryPayer ? "" : params.paymentRef;
      const entry: RenewalEntry = {
        date: now.toISOString(),
        oldEndDate: member.endDate,
        newEndDate: params.endDate,
        packageName: params.packageName,
        paymentAmount: memberPaymentAmount,
        paymentMethod: memberPaymentMethod,
        paymentRef: memberPaymentRef,
        ...(params.approvedBy ? { approvedBy: params.approvedBy } : {}),
      };

      const patch: Record<string, unknown> = {
        packageName: params.packageName,
        startDate: params.startDate,
        endDate: params.endDate,
        paymentAmount: String(memberPaymentAmount),
        paymentMethod: memberPaymentMethod,
        paymentRef: memberPaymentRef,
        paymentDate,
        renewalHistory: [
          ...((member.renewalHistory as RenewalEntry[]) ?? []),
          entry,
        ],
        updatedAt: now,
        ...(leavesGroup ? { groupId: null, primaryPayerId: null } : {}),
      };

      // Subscription metadata belongs to the member who initiated the
      // Paystack renewal, not to every member in the group.
      if (member.id === memberId) {
        if (params.paystackSubscriptionCode)
          patch.paystackSubscriptionCode = params.paystackSubscriptionCode;
        if (params.paystackCustomerCode)
          patch.paystackCustomerCode = params.paystackCustomerCode;
        if (params.paystackPlanCode)
          patch.paystackPlanCode = params.paystackPlanCode;
      }

      await tx.update(membersTable).set(patch).where(eq(membersTable.id, member.id));
    }
  });

  const updated = (
    await db.select().from(membersTable).where(eq(membersTable.id, memberId)).limit(1)
  )[0];
  if (!updated) return null;

  // ── Post-activation SMS ──────────────────────────────────────────────────
  // null  → skip (caller handles its own SMS)
  // str   → send that string
  // undef → default "proceed to front desk" message
  if (params.smsMessage !== null && isSmsConfigured() && updated.phone) {
    const msg =
      params.smsMessage ??
      "Payment received! Please proceed to the front desk to print your receipt and activate your face access.";
    sendSms(updated.phone, msg)
      .then((r) => {
        if (!r.ok) logger.warn({ arkeselError: r.error }, "Paystack activation SMS rejected");
        else logger.info({ messageId: r.messageId }, "Paystack activation SMS sent");
      })
      .catch((err) => logger.warn({ err }, "Paystack activation SMS failed"));
  }

  return updated;
}
