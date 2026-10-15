import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import http from "node:http";

import app from "../app.js";
import {
  applicationsTable,
  attendanceTable,
  db,
  eq,
  membersTable,
  notificationLogsTable,
} from "@workspace/db";
import { signToken } from "../lib/auth.js";

const memberId = crypto.randomUUID();
const employeeNo = `EGRESS-${crypto.randomUUID().slice(0, 8)}`;
const attendanceIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const notificationId = crypto.randomUUID();
const pendingApplicationId = crypto.randomUUID();
const approvedApplicationId = crypto.randomUUID();
process.env.SESSION_SECRET ??= "egress-projection-tests-use-a-long-secret-2026";

function adminAuth(): string {
  return `Bearer ${signToken({
    userId: "egress-projection-admin",
    username: "egress-projection-admin",
    name: "Egress Projection Admin",
    role: "admin",
  })}`;
}

async function seedFixtures() {
  const now = new Date();
  await db.insert(applicationsTable).values([
    {
      id: pendingApplicationId,
      status: "pending",
      name: "Egress Pending Application",
    },
    {
      id: approvedApplicationId,
      status: "approved",
      name: "Egress Approved Application",
    },
  ]);
  await db.insert(membersTable).values({
    id: memberId,
    employeeNo,
    name: "Egress Projection Test Member",
    phone: "0200000000",
    email: "egress-projection@example.test",
    emergencyName: "Emergency Contact",
    emergencyPhone: "0200000001",
    packageName: "Projection Package",
    startDate: "2026-09-01",
    endDate: "2026-12-31",
    credentialType: "qr",
    paymentMethod: "cash",
    paymentAmount: "100",
    paymentRef: "egress-projection",
    paymentDate: "2026-09-01",
    dateOfBirth: "1990-01-01",
    medicalConditions: "This wide field must not be returned by member list",
    currentMedication: "This wide field must not be returned by member list",
    fitnessGoals: ["This wide field must not be returned by member list"],
    termsPdfUrl: "https://example.test/large-terms-document.pdf",
    renewalHistory: [{
      date: "2026-09-01",
      oldEndDate: "",
      newEndDate: "2026-12-31",
      packageName: "Projection Package",
      paymentAmount: 100,
      paymentMethod: "cash",
      paymentRef: "egress-projection",
    }],
  });

  await db.insert(attendanceTable).values([
    {
      id: attendanceIds[0],
      timestamp: new Date(now.getTime() - 60_000),
      employeeNo,
      name: "Egress Projection Test Member",
      cardNo: "CARD-EGRESS",
      credentialType: "card",
      doorNo: 1,
      deviceId: "device-egress",
      deviceName: "Projection Door",
      direction: "entry",
      eventType: "access",
      membershipStatus: "active",
      membershipExpiry: "2026-12-31",
      memberPackage: "Projection Package",
      raw: { veryLargeDevicePayload: "must not cross the API boundary" },
    },
    {
      id: attendanceIds[1],
      timestamp: new Date(now.getTime() - 30_000),
      employeeNo: "OTHER-EGRESS-MEMBER",
      name: "Other Member",
      cardNo: "CARD-OTHER",
      credentialType: "card",
      doorNo: 1,
      deviceId: "device-egress",
      deviceName: "Projection Door",
      direction: "entry",
      eventType: "access",
      membershipStatus: "expired",
      membershipExpiry: "2026-01-01",
      memberPackage: "Old Package",
      raw: { veryLargeDevicePayload: "must not cross the API boundary" },
    },
    {
      id: attendanceIds[2],
      timestamp: new Date(now.getTime() - 120_000),
      employeeNo,
      name: "Egress Projection Test Member",
      cardNo: "CARD-EGRESS-OLD",
      credentialType: "card",
      doorNo: 1,
      deviceId: "device-egress",
      deviceName: "Projection Door",
      direction: "entry",
      eventType: "access",
      membershipStatus: "active",
      membershipExpiry: "2026-12-31",
      memberPackage: "Projection Package",
      raw: { veryLargeDevicePayload: "must not cross the API boundary" },
    },
  ]);

  await db.insert(notificationLogsTable).values({
    id: notificationId,
    memberId,
    memberName: "Egress Projection Test Member",
    channels: ["email"],
    sentAt: now,
    status: "ok",
    notificationType: "reminder",
    emailOk: true,
    waOk: null,
    error: null,
    waError: null,
    waMessageId: null,
  });
}

async function removeFixtures() {
  await db.delete(applicationsTable).where(eq(applicationsTable.id, pendingApplicationId));
  await db.delete(applicationsTable).where(eq(applicationsTable.id, approvedApplicationId));
  await db.delete(notificationLogsTable).where(eq(notificationLogsTable.memberId, memberId));
  for (const id of attendanceIds) {
    await db.delete(attendanceTable).where(eq(attendanceTable.id, id));
  }
  await db.delete(membersTable).where(eq(membersTable.id, memberId));
}

async function readInitialAttendanceStream(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let req: http.ClientRequest | undefined;
    let body = "";

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      req?.destroy();
      server.close(() => error ? reject(error) : resolve(body));
    };

    server.on("error", (error) => finish(error));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        finish(new Error("Could not bind stream test server"));
        return;
      }

      req = http.get({
        hostname: "127.0.0.1",
        port: address.port,
        path: "/api/attendance/stream",
        headers: { Authorization: adminAuth() },
      }, (res) => {
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
          if (body.includes('"type":"record"')) finish();
        });
        res.on("error", (error) => finish(error));
      });
      req.on("error", (error) => {
        if (!settled && (error as NodeJS.ErrnoException).code !== "ECONNRESET") finish(error);
      });
    });

    timer = setTimeout(() => finish(new Error("Attendance stream did not send its seed record")), 5_000);
  });
}

beforeEach(seedFixtures);
afterEach(removeFixtures);
afterAll(async () => {
  await db.delete(notificationLogsTable).where(eq(notificationLogsTable.memberId, memberId));
  await db.delete(attendanceTable).where(eq(attendanceTable.employeeNo, employeeNo));
  await db.delete(membersTable).where(eq(membersTable.id, memberId));
});

describe("egress-sensitive response projections", () => {
  it("filters applications in the database when a status is requested", async () => {
    const [pendingResponse, allResponse] = await Promise.all([
      request(app)
        .get("/api/applications")
        .set("Authorization", adminAuth())
        .query({ status: "pending" }),
      request(app)
        .get("/api/applications")
        .set("Authorization", adminAuth()),
    ]);

    expect(pendingResponse.status).toBe(200);
    expect(pendingResponse.body.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: pendingApplicationId, status: "pending" }),
    ]));
    expect(pendingResponse.body.applications).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: approvedApplicationId }),
    ]));
    expect(pendingResponse.body.total).toBe(pendingResponse.body.applications.length);
    const pending = pendingResponse.body.applications.find(
      (application: { id: string }) => application.id === pendingApplicationId,
    );
    expect(pending).toHaveProperty("facePhotoUrl");
    expect(pending).not.toHaveProperty("medicalConditions");
    expect(pending).not.toHaveProperty("currentMedication");
    expect(pending).not.toHaveProperty("termsPdfUrl");

    expect(allResponse.status).toBe(200);
    expect(allResponse.body.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: pendingApplicationId, status: "pending" }),
      expect.objectContaining({ id: approvedApplicationId, status: "approved" }),
    ]));
  });

  it("keeps the member list contract while excluding wide profile fields", async () => {
    const response = await request(app)
      .get("/api/members")
      .set("Authorization", adminAuth())
      .query({ search: employeeNo });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ total: 1 });
    const member = response.body.members[0] as Record<string, unknown>;
    expect(member).toMatchObject({
      id: memberId,
      employeeNo,
      name: "Egress Projection Test Member",
      emergencyName: "Emergency Contact",
      packageName: "Projection Package",
      renewalHistory: expect.any(Array),
    });
    expect(member).not.toHaveProperty("medicalConditions");
    expect(member).not.toHaveProperty("currentMedication");
    expect(member).not.toHaveProperty("fitnessGoals");
    expect(member).not.toHaveProperty("termsPdfUrl");
  });

  it("filters attendance in SQL before applying the response limit and excludes raw payloads", async () => {
    const response = await request(app)
      .get("/api/attendance")
      .set("Authorization", adminAuth())
      .query({ employeeNo, limit: 1 });

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.records[0]).toMatchObject({
      id: attendanceIds[0],
      employeeNo,
      name: "Egress Projection Test Member",
    });
    expect(response.body.records[0]).not.toHaveProperty("raw");
  });

  it("keeps attendance stats and stream seed records compact", async () => {
    const [statsResponse, streamBody] = await Promise.all([
      request(app).get("/api/attendance/stats").set("Authorization", adminAuth()),
      readInitialAttendanceStream(),
    ]);

    expect(statsResponse.status).toBe(200);
    expect(statsResponse.body).toHaveProperty("checkInsToday");
    expect(statsResponse.body.lastEntry).not.toHaveProperty("raw");
    expect(statsResponse.body.recentExpired[0]).not.toHaveProperty("raw");
    expect(streamBody).toContain('"type":"connected"');
    expect(streamBody).toContain('"type":"record"');
    expect(streamBody).not.toContain('"raw"');
    expect(streamBody).not.toContain("veryLargeDevicePayload");
  });

  it("returns the notification log projection and looks up only requested send recipients", async () => {
    const logResponse = await request(app)
      .get("/api/notifications/log")
      .set("Authorization", adminAuth());
    expect(logResponse.status).toBe(200);
    const logEntry = (logResponse.body.log as Record<string, unknown>[])
      .find((entry) => entry.id === notificationId);
    expect(logEntry).toMatchObject({
      id: notificationId,
      memberId,
      memberName: "Egress Projection Test Member",
      channels: ["email"],
      notificationType: "reminder",
    });
    expect(Object.keys(logEntry ?? {}).sort()).toEqual([
      "channels",
      "emailOk",
      "error",
      "id",
      "memberId",
      "memberName",
      "notificationType",
      "sentAt",
      "status",
      "waError",
      "waMessageId",
      "waOk",
    ]);

    const sendResponse = await request(app)
      .post("/api/notifications/send")
      .set("Authorization", adminAuth())
      .send({
        memberIds: [employeeNo],
        channels: ["email"],
        message: "Hello {name}",
        subject: "Projection test",
      });
    expect(sendResponse.status).toBe(200);
    expect(sendResponse.body.results).toEqual([
      expect.objectContaining({
        memberId,
        name: "Egress Projection Test Member",
      }),
    ]);
    expect(JSON.stringify(sendResponse.body)).not.toContain("medicalConditions");
    expect(JSON.stringify(sendResponse.body)).not.toContain("termsPdfUrl");
  });
});