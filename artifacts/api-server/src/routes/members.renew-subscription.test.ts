import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import crypto from "node:crypto";

vi.mock("../lib/paystack.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/paystack.js")>();
  return {
    ...actual,
    isPaystackConfigured: vi.fn(() => true),
    fetchSubscription: vi.fn(async (code: string) => ({
      id: 1,
      status: "active",
      subscription_code: code,
      email_token: "test-email-token",
      customer: { email: "member@example.test", customer_code: "CUS_test" },
      plan: { name: "Test Plan", plan_code: "PLN_test", amount: 10000, interval: "monthly" },
    })),
    cancelSubscription: vi.fn(async () => undefined),
    verifyWebhookSignature: vi.fn(() => true),
  };
});

import app from "../app.js";
import {
  db,
  eq,
  membersTable,
  packagesTable,
  paystackOrdersTable,
} from "@workspace/db";
import { signToken } from "../lib/auth.js";
import {
  cancelSubscription,
  fetchSubscription,
  verifyWebhookSignature,
} from "../lib/paystack.js";

const GROUP_PACKAGE_ID = `renew-sub-group-${crypto.randomUUID()}`;
const INDIVIDUAL_PACKAGE_ID = `renew-sub-individual-${crypto.randomUUID()}`;
const GROUP_PACKAGE_NAME = `Renewal Subscription Group ${crypto.randomUUID().slice(0, 8)}`;
const INDIVIDUAL_PACKAGE_NAME = `Renewal Subscription Individual ${crypto.randomUUID().slice(0, 8)}`;
const seededMemberIds: string[] = [];
const createdOrderRefs: string[] = [];
process.env.SESSION_SECRET ??= "member-renewal-tests-use-a-long-secret-2026";

function staffToken(): string {
  return signToken({
    userId: "renew-subscription-test-staff",
    username: "renew-subscription-test-staff",
    name: "Renewal Test Staff",
    role: "admin",
  });
}

async function seedMember(params: {
  packageName?: string;
  subscriptionCode?: string | null;
  groupId?: string | null;
  primaryPayerId?: string | null;
  email?: string;
} = {}) {
  const id = crypto.randomUUID();
  seededMemberIds.push(id);
  await db.insert(membersTable).values({
    id,
    employeeNo: `RNS-${crypto.randomUUID().slice(0, 10)}`,
    name: "Renewal Subscription Test Member",
    phone: `02${crypto.randomUUID().replace(/\D/g, "").slice(0, 8)}`,
    email: params.email ?? `${id}@example.test`,
    emergencyName: "",
    emergencyPhone: "",
    packageName: params.packageName ?? GROUP_PACKAGE_NAME,
    startDate: "2026-01-01",
    endDate: "2026-01-31",
    credentialType: "qr",
    paymentMethod: "paystack",
    paymentAmount: "500",
    paymentRef: "initial-subscription",
    paymentDate: "2026-01-01",
    dateOfBirth: "",
    renewalHistory: [],
    groupId: params.groupId ?? null,
    primaryPayerId: params.primaryPayerId ?? null,
    paystackSubscriptionCode: params.subscriptionCode ?? null,
    paystackPlanCode: params.subscriptionCode ? "PLN_test" : null,
  });
  return id;
}

async function readMember(id: string) {
  return (await db.select().from(membersTable).where(eq(membersTable.id, id)).limit(1))[0];
}

beforeAll(async () => {
  await db.insert(packagesTable).values([
    {
      id: GROUP_PACKAGE_ID,
      name: GROUP_PACKAGE_NAME,
      price: "500",
      renewalPrice: "500",
      duration: 30,
      months: 1,
      features: [],
      active: true,
      packageType: "group",
      minMembers: 2,
      maxMembers: 4,
    },
    {
      id: INDIVIDUAL_PACKAGE_ID,
      name: INDIVIDUAL_PACKAGE_NAME,
      price: "150",
      renewalPrice: "150",
      duration: 30,
      months: 1,
      features: [],
      active: true,
      packageType: "individual",
      minMembers: 1,
      maxMembers: null,
    },
  ]);
});

beforeEach(() => {
  vi.mocked(fetchSubscription).mockReset();
  vi.mocked(cancelSubscription).mockReset();
  vi.mocked(verifyWebhookSignature).mockReset();
  vi.mocked(fetchSubscription).mockImplementation(async (code: string) => ({
    id: 1,
    status: "active",
    subscription_code: code,
    email_token: "test-email-token",
    customer: { email: "member@example.test", customer_code: "CUS_test" },
    plan: { name: "Test Plan", plan_code: "PLN_test", amount: 10000, interval: "monthly" },
  }));
  vi.mocked(cancelSubscription).mockResolvedValue(undefined);
  vi.mocked(verifyWebhookSignature).mockReturnValue(true);
});

afterEach(async () => {
  for (const id of seededMemberIds.splice(0)) {
    await db.delete(membersTable).where(eq(membersTable.id, id));
  }
  for (const reference of createdOrderRefs.splice(0)) {
    await db.delete(paystackOrdersTable).where(eq(paystackOrdersTable.reference, reference));
  }
});

afterAll(async () => {
  await db.delete(packagesTable).where(eq(packagesTable.id, GROUP_PACKAGE_ID));
  await db.delete(packagesTable).where(eq(packagesTable.id, INDIVIDUAL_PACKAGE_ID));
});

describe("staff renewals with auto-renew subscriptions", () => {
  it("cancels the old subscription before moving the primary payer to an individual package", async () => {
    const oldCode = `SUB_SWITCH_${crypto.randomUUID().slice(0, 8)}`;
    const memberId = await seedMember({ subscriptionCode: oldCode });
    await db.update(membersTable)
      .set({ groupId: memberId })
      .where(eq(membersTable.id, memberId));

    const response = await request(app)
      .post(`/api/members/${memberId}/renew`)
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({
        packageName: INDIVIDUAL_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: 150,
        paymentMethod: "cash",
        paymentRef: "staff-switch",
      });

    expect(response.status).toBe(200);
    expect(fetchSubscription).toHaveBeenCalledWith(oldCode);
    expect(cancelSubscription).toHaveBeenCalledWith(oldCode, "test-email-token");

    expect(await readMember(memberId)).toMatchObject({
      packageName: INDIVIDUAL_PACKAGE_NAME,
      paystackSubscriptionCode: null,
      paystackPlanCode: null,
      groupId: null,
      primaryPayerId: null,
    });
  });

  it("keeps an active subscription when staff renews onto the same package", async () => {
    const oldCode = `SUB_SAME_${crypto.randomUUID().slice(0, 8)}`;
    const memberId = await seedMember({ subscriptionCode: oldCode });

    const response = await request(app)
      .post(`/api/members/${memberId}/renew`)
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({
        packageName: GROUP_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: 500,
        paymentMethod: "cash",
        paymentRef: "staff-same-package",
      });

    expect(response.status).toBe(200);
    expect(fetchSubscription).not.toHaveBeenCalled();
    expect(cancelSubscription).not.toHaveBeenCalled();
    expect((await readMember(memberId))?.paystackSubscriptionCode).toBe(oldCode);
  });

  it("does not renew or clear the subscription when Paystack cancellation fails", async () => {
    const oldCode = `SUB_FAIL_${crypto.randomUUID().slice(0, 8)}`;
    const memberId = await seedMember({ subscriptionCode: oldCode });
    vi.mocked(cancelSubscription).mockRejectedValueOnce(new Error("Paystack is unavailable"));

    const response = await request(app)
      .post(`/api/members/${memberId}/renew`)
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({
        packageName: INDIVIDUAL_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: 150,
        paymentMethod: "cash",
        paymentRef: "staff-failed-cancel",
      });

    expect(response.status).toBe(409);
    expect(response.body.error).toContain("Renewal was not applied");
    expect(await readMember(memberId)).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      endDate: "2026-01-31",
      paystackSubscriptionCode: oldCode,
      paystackPlanCode: "PLN_test",
    });
  });

  it("does not let the Edit Member endpoint change a package when cancellation fails", async () => {
    const oldCode = `SUB_EDIT_FAIL_${crypto.randomUUID().slice(0, 8)}`;
    const memberId = await seedMember({ subscriptionCode: oldCode });
    vi.mocked(cancelSubscription).mockRejectedValueOnce(new Error("Paystack is unavailable"));

    const response = await request(app)
      .put(`/api/members/${memberId}`)
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({ packageName: INDIVIDUAL_PACKAGE_NAME });

    expect(response.status).toBe(409);
    expect(response.body.error).toContain("Member was not updated");
    expect(await readMember(memberId)).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      paystackSubscriptionCode: oldCode,
      paystackPlanCode: "PLN_test",
    });
  });

  it("does not let an existing-member upsert change a package when cancellation fails", async () => {
    const oldCode = `SUB_UPSERT_FAIL_${crypto.randomUUID().slice(0, 8)}`;
    const memberId = await seedMember({ subscriptionCode: oldCode });
    const employeeNo = (await readMember(memberId))!.employeeNo;
    vi.mocked(cancelSubscription).mockRejectedValueOnce(new Error("Paystack is unavailable"));

    const response = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({ employeeNo, packageName: INDIVIDUAL_PACKAGE_NAME });

    expect(response.status).toBe(409);
    expect(response.body.error).toContain("Member was not updated");
    expect(await readMember(memberId)).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      paystackSubscriptionCode: oldCode,
      paystackPlanCode: "PLN_test",
    });
  });

  it("lets a group sub-member leave individually without cancelling the primary payer's subscription", async () => {
    const primaryCode = `SUB_PRIMARY_${crypto.randomUUID().slice(0, 8)}`;
    const primaryId = await seedMember({ subscriptionCode: primaryCode });
    await db.update(membersTable).set({ groupId: primaryId }).where(eq(membersTable.id, primaryId));
    const subMemberId = await seedMember({ groupId: primaryId, primaryPayerId: primaryId });

    const response = await request(app)
      .post(`/api/members/${subMemberId}/renew`)
      .set("Authorization", `Bearer ${staffToken()}`)
      .send({
        packageName: INDIVIDUAL_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: 150,
        paymentMethod: "cash",
        paymentRef: "sub-member-departure",
      });

    expect(response.status).toBe(200);
    expect(cancelSubscription).not.toHaveBeenCalled();
    expect((await readMember(primaryId))?.paystackSubscriptionCode).toBe(primaryCode);
    expect(await readMember(subMemberId)).toMatchObject({
      packageName: INDIVIDUAL_PACKAGE_NAME,
      groupId: null,
      primaryPayerId: null,
    });
  });

  it("does not renew a member from an old subscription code matched only by email", async () => {
    const memberId = await seedMember({ email: "old-subscription@example.test" });
    const reference = `old-subscription-webhook-${crypto.randomUUID()}`;
    createdOrderRefs.push(reference);

    const response = await request(app)
      .post("/api/paystack/webhook")
      .set("Authorization", `Bearer ${staffToken()}`)
      .set("x-paystack-signature", "valid-test-signature")
      .send({
        event: "charge.success",
        data: {
          id: 123,
          reference,
          status: "success",
          amount: 15000,
          channel: "card",
          customer: { id: 1, email: "old-subscription@example.test", customer_code: "CUS_old" },
          subscription: { subscription_code: "SUB_CANCELLED_OLD" },
        },
      });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await readMember(memberId)).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      endDate: "2026-01-31",
      renewalHistory: [],
    });
    const orders = await db.select().from(paystackOrdersTable)
      .where(eq(paystackOrdersTable.reference, reference))
      .limit(1);
    expect(orders).toHaveLength(0);
  });

  it("marks a pending old-subscription webhook as failed before it can renew a changed member", async () => {
    const memberId = await seedMember();
    const reference = `stale-pending-webhook-${crypto.randomUUID()}`;
    createdOrderRefs.push(reference);
    await db.insert(paystackOrdersTable).values({
      id: crypto.randomUUID(),
      reference,
      type: "subscription",
      memberId,
      customerEmail: "old-subscription@example.test",
      customerPhone: "0200000000",
      amount: "150",
      currency: "GHS",
      channel: "card",
      status: "pending",
      metadata: { subscriptionCode: "SUB_CANCELLED_OLD" },
    });

    const response = await request(app)
      .post("/api/paystack/webhook")
      .set("Authorization", `Bearer ${staffToken()}`)
      .set("x-paystack-signature", "valid-test-signature")
      .send({
        event: "charge.success",
        data: {
          id: 124,
          reference,
          status: "success",
          amount: 15000,
          channel: "card",
          customer: { id: 1, email: "old-subscription@example.test", customer_code: "CUS_old" },
          subscription: { subscription_code: "SUB_CANCELLED_OLD" },
        },
      });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await readMember(memberId)).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      endDate: "2026-01-31",
      renewalHistory: [],
    });
    const order = (await db.select().from(paystackOrdersTable)
      .where(eq(paystackOrdersTable.reference, reference))
      .limit(1))[0];
    expect(order).toMatchObject({
      status: "failed",
      metadata: expect.objectContaining({ activationSkipped: "subscription_not_active" }),
    });
  });
});