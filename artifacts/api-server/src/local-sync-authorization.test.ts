import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import app, { isLocalSyncMemberPathAllowed, isLocalSyncPathAllowed } from "./app.js";
import { signToken, isLocalSyncRole } from "./lib/auth.js";
import { runtimeDevice } from "./routes/hikvision.js";
import { isPhoneOnlyMemberPatch } from "./routes/members.js";

const originalLocalOnly = process.env.LOCAL_SYNC_ONLY;
const originalLocalHikvision = process.env.HIKVISION_LOCAL_MODE;

const baseDevice = {
  id: "device-1",
  name: "Gym terminal",
  host: "audible-overprice-passover.ngrok-free.dev",
  port: 80,
  username: "admin",
  password: "not-a-real-password",
  protocol: "https" as const,
  location: "Gym",
  localIp: "192.168.0.118",
  addedAt: "2026-01-01T00:00:00.000Z",
};

afterEach(() => {
  if (originalLocalOnly === undefined) delete process.env.LOCAL_SYNC_ONLY;
  else process.env.LOCAL_SYNC_ONLY = originalLocalOnly;
  if (originalLocalHikvision === undefined) delete process.env.HIKVISION_LOCAL_MODE;
  else process.env.HIKVISION_LOCAL_MODE = originalLocalHikvision;
});

describe("local sync authorization boundary", () => {
  it("rejects requests without a bearer token", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";

    const response = await request(app).get("/api/local-sync/devices");

    expect(response.status).toBe(401);
    expect(response.body.error).toContain("login required");
  });

  it("rejects invalid and non-front-desk bearer tokens", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";

    const invalid = await request(app)
      .get("/api/local-sync/devices")
      .set("Authorization", "Bearer definitely-invalid");
    const admin = await request(app)
      .get("/api/local-sync/devices")
      .set("Authorization", `Bearer ${signToken({
        userId: "admin-1",
        username: "admin",
        name: "Admin",
        role: "admin",
      })}`);

    expect(invalid.status).toBe(403);
    expect(admin.status).toBe(403);
    expect(admin.body.error).toContain("cashier and front desk");
  });

  it("recognizes only cashier and front desk roles for local sync", () => {
    expect(isLocalSyncRole("cashier")).toBe(true);
    expect(isLocalSyncRole("frontDesk")).toBe(true);
    expect(isLocalSyncRole("admin")).toBe(false);
    expect(isLocalSyncRole("manager")).toBe(false);
    expect(isLocalSyncRole(undefined)).toBe(false);
  });

  it("blocks unrelated API routes when LOCAL_SYNC_ONLY is enabled", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";

    const response = await request(app).get("/api/packages");

    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Endpoint unavailable in local sync mode");
  });

  it("does not expose local sync endpoints in the normal production mode", async () => {
    delete process.env.LOCAL_SYNC_ONLY;

    const response = await request(app).get("/api/local-sync/devices");

    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Local sync mode is not enabled");
  });

  it("requires the local staff role before reaching John’s face-push endpoint", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";
    process.env.HIKVISION_LOCAL_MODE = "true";
    const adminToken = signToken({
      userId: "admin-1",
      username: "admin",
      name: "Admin",
      role: "admin",
    });
    const frontDeskToken = signToken({
      userId: "front-desk-1",
      username: "frontdesk",
      name: "Front Desk",
      role: "frontDesk",
    });

    const anonymous = await request(app).post("/api/local-sync/john-face/push").send({});
    const admin = await request(app)
      .post("/api/local-sync/john-face/push")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    const malformedFrontDeskRequest = await request(app)
      .post("/api/local-sync/john-face/push")
      .set("Authorization", `Bearer ${frontDeskToken}`)
      .send({ employeeNo: "some-other-member" });

    expect(anonymous.status).toBe(401);
    expect(admin.status).toBe(403);
    expect(malformedFrontDeskRequest.status).toBe(400);
    expect(malformedFrontDeskRequest.body.error).toContain("profile photo reference");
  });

  it("keeps only the dedicated local paths allowlisted", () => {
    expect(isLocalSyncPathAllowed("/auth/login")).toBe(true);
    expect(isLocalSyncPathAllowed("/local-sync/devices")).toBe(true);
    expect(isLocalSyncPathAllowed("/local-sync/devices/device-1/status")).toBe(true);
    expect(isLocalSyncPathAllowed("/local-sync/john-face/push", "POST")).toBe(true);
    expect(isLocalSyncPathAllowed("/local-sync/john-face/push", "GET")).toBe(false);
    expect(isLocalSyncPathAllowed("/local-sync/john-face/other", "POST")).toBe(false);
    expect(isLocalSyncPathAllowed("/members", "GET")).toBe(true);
    expect(isLocalSyncPathAllowed("/members/device-1", "GET")).toBe(true);
    expect(isLocalSyncPathAllowed("/members/device-1", "PUT")).toBe(true);
    expect(isLocalSyncPathAllowed("/members/device-1/transactions", "GET")).toBe(true);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/sync-to-devices", "POST")).toBe(true);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/sync-to-devices", "GET")).toBe(false);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/devices/device-1/face-photo", "GET")).toBe(true);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/devices/device-1/face-photo", "POST")).toBe(false);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/fingerprint-to-devices", "POST")).toBe(true);
    expect(isLocalSyncPathAllowed("/hik/members/member-1/fingerprint-to-devices", "GET")).toBe(false);
    expect(isLocalSyncPathAllowed("/members", "POST")).toBe(false);
    expect(isLocalSyncPathAllowed("/members/device-1/renew", "POST")).toBe(false);
    expect(isLocalSyncPathAllowed("/packages")).toBe(false);
    expect(isLocalSyncPathAllowed("/hik/devices/device-1/door/1/unlock")).toBe(false);
  });

  it("routes local face sync through staff authentication", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";

    const response = await request(app)
      .post("/api/hik/members/member-1/sync-to-devices")
      .send({});

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("Staff login required");
  });

  it("lets cashier staff reach the local face-sync handler", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";
    const token = signToken({
      userId: "cashier-1",
      username: "cashier",
      name: "Cashier",
      role: "cashier",
    });

    const response = await request(app)
      .post("/api/hik/members/member-1/sync-to-devices")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(403);
  });

  it("lets cashier staff reach the read-only local terminal face preview", async () => {
    process.env.LOCAL_SYNC_ONLY = "true";
    const token = signToken({
      userId: "cashier-1",
      username: "cashier",
      name: "Cashier",
      role: "cashier",
    });

    const response = await request(app)
      .get("/api/hik/members/member-1/devices/device-1/face-photo")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(403);
    expect(response.body.error).not.toBe("Endpoint unavailable in local sync mode");
  });

  it("keeps terminal face readback unavailable outside the local sync service", async () => {
    delete process.env.LOCAL_SYNC_ONLY;
    const token = signToken({
      userId: "admin-1",
      username: "admin",
      name: "Admin",
      role: "admin",
    });

    const response = await request(app)
      .get("/api/hik/members/member-1/devices/device-1/face-photo")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Local sync mode is not enabled");
  });

  it("allows only read-only member data and phone-update routes", () => {
    expect(isLocalSyncMemberPathAllowed("/members", "GET")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/stats", "GET")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/device-1", "GET")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/device-1", "PUT")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/device-1/transactions", "GET")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/device-1/approvals", "GET")).toBe(true);
    expect(isLocalSyncMemberPathAllowed("/members/device-1", "DELETE")).toBe(false);
    expect(isLocalSyncMemberPathAllowed("/members/import", "POST")).toBe(false);
    expect(isLocalSyncMemberPathAllowed("/members/device-1/renew", "POST")).toBe(false);
  });
});

describe("Hikvision runtime target selection", () => {
  it("uses localIp and HTTP in local mode", () => {
    process.env.HIKVISION_LOCAL_MODE = "true";

    expect(runtimeDevice(baseDevice)).toMatchObject({
      host: "192.168.0.118",
      port: 80,
      protocol: "http",
    });
  });

  it("keeps the configured hostname and protocol in production mode", () => {
    delete process.env.HIKVISION_LOCAL_MODE;

    expect(runtimeDevice(baseDevice)).toMatchObject({
      host: "audible-overprice-passover.ngrok-free.dev",
      port: 80,
      protocol: "https",
    });
  });
});

describe("Front Desk member update boundary", () => {
  it("accepts exactly a string phone field", () => {
    expect(isPhoneOnlyMemberPatch({ phone: "+233 20 123 4567" })).toBe(true);
    expect(isPhoneOnlyMemberPatch({ phone: "" })).toBe(true);
  });

  it("rejects every additional or non-phone field", () => {
    expect(isPhoneOnlyMemberPatch({ phone: "+233 20 123 4567", name: "Changed" })).toBe(false);
    expect(isPhoneOnlyMemberPatch({ email: "changed@example.com" })).toBe(false);
    expect(isPhoneOnlyMemberPatch({ phone: 233201234567 })).toBe(false);
    expect(isPhoneOnlyMemberPatch({})).toBe(false);
  });
});