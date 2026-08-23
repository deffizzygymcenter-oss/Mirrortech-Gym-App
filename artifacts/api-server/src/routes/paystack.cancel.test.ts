/**
 * Integration test: DELETE /api/paystack/subscriptions/:code
 *
 * Verifies that cancelling a Paystack subscription via the API:
 *   1. Returns HTTP 200 { success: true }
 *   2. Clears the paystackSubscriptionCode column to NULL in the members table
 *
 * Paystack API calls (fetchSubscription, cancelSubscription) are stubbed so
 * the test does not require live Paystack credentials and runs in CI.
 * The real Neon database is used to assert the DB state change.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import request from "supertest";
import crypto from "node:crypto";

// ── Mock the Paystack lib BEFORE importing the app ───────────────────────────
// vi.mock hoisting ensures this runs before any module that imports the lib.
vi.mock("../lib/paystack.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/paystack.js")>();
  return {
    ...actual,
    // Paystack is "configured" in the test environment
    isPaystackConfigured: vi.fn(() => true),
    // fetchSubscription returns a stub with an email_token
    fetchSubscription: vi.fn(async (_code: string) => ({
      id: 1,
      status: "active",
      subscription_code: _code,
      email_token: "test-email-token-abc123",
      customer: { email: "test@example.com" },
      plan: { name: "Monthly", plan_code: "PLN_test" },
    })),
    // cancelSubscription succeeds silently
    cancelSubscription: vi.fn(async () => undefined),
  };
});

// ── Import app AFTER mocks are installed ─────────────────────────────────────
import app from "../app.js";
import { db, membersTable, eq } from "@workspace/db";
import { signToken } from "../lib/auth.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

const SUB_CODE = `SUB_TEST_${crypto.randomUUID().slice(0, 8)}`;

/** A valid staff JWT for auth-protected routes */
function staffToken(): string {
  return signToken({
    userId: "test-staff-id",
    username: "teststaff",
    name: "Test Staff",
    role: "admin",
  });
}

/** Create a minimal member row with a paystackSubscriptionCode for testing. */
async function seedMember(): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(membersTable).values({
    id,
    employeeNo: `TEST${Date.now()}`,
    name: "Test Member",
    phone: "0200000000",
    email: "testmember@example.com",
    packageName: "Monthly",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    credentialType: "qr",
    paymentMethod: "paystack",
    paymentAmount: "150",
    paymentRef: "ref_test",
    paymentDate: "2026-01-01",
    dateOfBirth: "",
    renewalHistory: [],
    groupId: null,
    primaryPayerId: null,
    paystackSubscriptionCode: SUB_CODE,
  });
  return id;
}

/** Delete the seeded test member by id (cleanup). */
async function deleteMember(id: string): Promise<void> {
  await db.delete(membersTable).where(eq(membersTable.id, id));
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("DELETE /api/paystack/subscriptions/:code", () => {
  let memberId: string;

  beforeAll(async () => {
    memberId = await seedMember();
  });

  afterAll(async () => {
    // Clean up regardless of test outcome
    await deleteMember(memberId);
  });

  it("returns 401 without a valid JWT", async () => {
    const res = await request(app)
      .delete(`/api/paystack/subscriptions/${encodeURIComponent(SUB_CODE)}`)
      .expect(401);
    expect(res.body).toMatchObject({ error: expect.any(String) });
  });

  it("returns 200 and clears paystackSubscriptionCode in the DB", async () => {
    const token = staffToken();

    const res = await request(app)
      .delete(`/api/paystack/subscriptions/${encodeURIComponent(SUB_CODE)}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(res.body).toMatchObject({ success: true });

    // Assert the DB field is now NULL
    const rows = await db
      .select({ paystackSubscriptionCode: membersTable.paystackSubscriptionCode })
      .from(membersTable)
      .where(eq(membersTable.id, memberId))
      .limit(1);

    expect(rows).toHaveLength(1);
    expect(rows[0].paystackSubscriptionCode).toBeNull();
  });

  it("does not affect other members' subscription codes", async () => {
    // Seed a second member with a different code
    const otherId = crypto.randomUUID();
    const otherCode = `SUB_OTHER_${crypto.randomUUID().slice(0, 8)}`;
    await db.insert(membersTable).values({
      id: otherId,
      employeeNo: `TEST_OTHER_${Date.now()}`,
      name: "Other Member",
      phone: "0211111111",
      email: "other@example.com",
      packageName: "Monthly",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      credentialType: "qr",
      paymentMethod: "paystack",
      paymentAmount: "150",
      paymentRef: "ref_other",
      paymentDate: "2026-01-01",
      dateOfBirth: "",
      renewalHistory: [],
      groupId: null,
      primaryPayerId: null,
      paystackSubscriptionCode: otherCode,
    });

    try {
      const token = staffToken();
      // Cancel the first member's (already-cleared) code — re-cancel is a no-op in DB
      // but we verify the OTHER member's code is untouched.
      await request(app)
        .delete(`/api/paystack/subscriptions/${encodeURIComponent(SUB_CODE)}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      const rows = await db
        .select({ paystackSubscriptionCode: membersTable.paystackSubscriptionCode })
        .from(membersTable)
        .where(eq(membersTable.id, otherId))
        .limit(1);

      expect(rows[0].paystackSubscriptionCode).toBe(otherCode);
    } finally {
      await deleteMember(otherId);
    }
  });
});
