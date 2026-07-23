/**
 * Integration tests: GET /api/staff-alerts
 *                    POST /api/staff-alerts/:id/dismiss
 *
 * Verifies that duplicate-subscription staff alerts:
 *   1. Survive a page refresh — GET returns every un-dismissed row inserted
 *      directly into the DB.
 *   2. Stay visible until explicitly dismissed — un-dismissed alerts keep
 *      appearing across repeated GET calls.
 *   3. Disappear after POST …/dismiss — dismissed rows are excluded from
 *      subsequent GET responses (simulating a poll interval re-fetch).
 *   4. Poll re-fetch never re-shows a dismissed alert — calling GET again
 *      after dismiss returns an empty list for the dismissed id.
 *
 * The real Neon database is used for all assertions.
 * No Paystack network calls are made by these tests.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import crypto from "node:crypto";

import app from "../app.js";
import { db, staffAlertsTable, eq, inArray } from "@workspace/db";
import { signToken } from "../lib/auth.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function staffToken(): string {
  return signToken({
    userId: "test-staff-id",
    username: "teststaff",
    name: "Test Staff",
    role: "admin",
  });
}

/** Insert a staff_alerts row directly (simulates the webhook handler inserting it). */
async function seedAlert(overrides: Partial<typeof staffAlertsTable.$inferInsert> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(staffAlertsTable).values({
    id,
    type: "duplicate_subscription",
    memberId: `member_${crypto.randomUUID().slice(0, 8)}`,
    memberName: "Test Member",
    memberEmail: "testmember@example.com",
    existingCode: `SUB_EXISTING_${crypto.randomUUID().slice(0, 8)}`,
    duplicateCode: `SUB_DUPE_${crypto.randomUUID().slice(0, 8)}`,
    dismissed: false,
    ...overrides,
  });
  return id;
}

/** Remove seeded rows by id list (cleanup). */
async function deleteAlerts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(staffAlertsTable).where(inArray(staffAlertsTable.id, ids));
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("GET /api/staff-alerts", () => {
  const seededIds: string[] = [];

  afterAll(async () => {
    await deleteAlerts(seededIds);
  });

  it("returns an inserted alert so it survives a page refresh", async () => {
    const id = await seedAlert();
    seededIds.push(id);

    const res = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${staffToken()}`)
      .expect(200);

    expect(res.body).toHaveProperty("alerts");
    const ids = (res.body.alerts as { id: string }[]).map((a) => a.id);
    expect(ids).toContain(id);
  });

  it("keeps an alert visible across repeated GET calls (stays until dismissed)", async () => {
    const id = await seedAlert();
    seededIds.push(id);

    // First poll
    const res1 = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${staffToken()}`)
      .expect(200);

    const ids1 = (res1.body.alerts as { id: string }[]).map((a) => a.id);
    expect(ids1).toContain(id);

    // Second poll — simulates the 60-second interval re-fetch
    const res2 = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${staffToken()}`)
      .expect(200);

    const ids2 = (res2.body.alerts as { id: string }[]).map((a) => a.id);
    expect(ids2).toContain(id);
  });

  it("does not return alerts that were inserted already dismissed", async () => {
    const id = await seedAlert({ dismissed: true });
    seededIds.push(id);

    const res = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${staffToken()}`)
      .expect(200);

    const ids = (res.body.alerts as { id: string }[]).map((a) => a.id);
    expect(ids).not.toContain(id);
  });

  it("returns 401 without a valid staff token", async () => {
    await request(app)
      .get("/api/staff-alerts")
      .expect(401);
  });
});

describe("POST /api/staff-alerts/:id/dismiss", () => {
  const seededIds: string[] = [];

  afterAll(async () => {
    await deleteAlerts(seededIds);
  });

  it("marks the row dismissed and removes it from the GET response", async () => {
    const id = await seedAlert();
    seededIds.push(id);

    const token = staffToken();

    // Confirm it appears before dismiss
    const before = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const beforeIds = (before.body.alerts as { id: string }[]).map((a) => a.id);
    expect(beforeIds).toContain(id);

    // Dismiss
    const dismissRes = await request(app)
      .post(`/api/staff-alerts/${id}/dismiss`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(dismissRes.body).toMatchObject({ ok: true });

    // Confirm DB row is marked dismissed
    const rows = await db
      .select({ dismissed: staffAlertsTable.dismissed })
      .from(staffAlertsTable)
      .where(eq(staffAlertsTable.id, id))
      .limit(1);

    expect(rows).toHaveLength(1);
    expect(rows[0].dismissed).toBe(true);

    // Confirm GET no longer returns the dismissed alert (simulates poll re-fetch)
    const after = await request(app)
      .get("/api/staff-alerts")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const afterIds = (after.body.alerts as { id: string }[]).map((a) => a.id);
    expect(afterIds).not.toContain(id);
  });

  it("poll interval re-fetch never re-shows a dismissed alert", async () => {
    const id = await seedAlert();
    seededIds.push(id);

    const token = staffToken();

    // Dismiss once
    await request(app)
      .post(`/api/staff-alerts/${id}/dismiss`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    // Simulate 3 consecutive poll re-fetches (as the 60 s interval would do)
    for (let i = 0; i < 3; i++) {
      const res = await request(app)
        .get("/api/staff-alerts")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      const ids = (res.body.alerts as { id: string }[]).map((a) => a.id);
      expect(ids).not.toContain(id);
    }
  });

  it("returns 401 without a valid staff token", async () => {
    const id = await seedAlert();
    seededIds.push(id);

    await request(app)
      .post(`/api/staff-alerts/${id}/dismiss`)
      .expect(401);
  });
});
