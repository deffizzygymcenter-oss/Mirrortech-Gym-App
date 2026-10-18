import { describe, expect, it } from "vitest";
import request from "supertest";

import app from "../app.js";
import { signToken } from "../lib/auth.js";

process.env.SESSION_SECRET ??= "member-summary-egress-tests-use-a-long-secret-2026";

function adminAuth(): string {
  return `Bearer ${signToken({
    userId: "member-summary-egress-admin",
    username: "member-summary-egress-admin",
    name: "Member Summary Egress Admin",
    role: "admin",
  })}`;
}

describe("compact member summary endpoint", () => {
  it("returns only the fields needed by summary screens", async () => {
    const response = await request(app)
      .get("/api/members/summary")
      .set("Authorization", adminAuth());

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(response.body.members.length);
    for (const member of response.body.members as Record<string, unknown>[]) {
      expect(Object.keys(member).sort()).toEqual([
        "computedStatus",
        "employeeNo",
        "endDate",
        "hasFaceEnrolled",
        "hasFingerprintEnrolled",
        "id",
        "lastSyncedAt",
        "name",
        "packageName",
        "photoUrl",
        "startDate",
      ]);
      expect(member).not.toHaveProperty("phone");
      expect(member).not.toHaveProperty("paymentRef");
      expect(member).not.toHaveProperty("paymentAmount");
      expect(member).not.toHaveProperty("renewalHistory");
      expect(member).not.toHaveProperty("emergencyPhone");
    }
  });
});
