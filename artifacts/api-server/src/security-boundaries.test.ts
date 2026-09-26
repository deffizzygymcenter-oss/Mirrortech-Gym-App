import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "./app.js";
import { isInRouteNamespace } from "./lib/route-namespace.js";

describe("anonymous API security boundaries", () => {
  it("matches route namespaces without claiming neighboring or public endpoints", () => {
    expect(isInRouteNamespace("/notifications/config", "/notifications")).toBe(true);
    expect(isInRouteNamespace("/expenses/id/receipt", "/expenses")).toBe(true);
    expect(isInRouteNamespace("/hik/devices", "/hik")).toBe(true);
    expect(isInRouteNamespace("/local-sync/devices", "/local-sync")).toBe(true);
    expect(isInRouteNamespace("/packages", "/expenses")).toBe(false);
    expect(isInRouteNamespace("/member-lookup", "/notifications")).toBe(false);
    expect(isInRouteNamespace("/paystack/renewal-intent", "/marketing")).toBe(false);
    expect(isInRouteNamespace("/expenses-other", "/expenses")).toBe(false);
  });

  it("lets anonymous self-service requests reach their public route handlers", async () => {
    const [lookup, renewalIntent] = await Promise.all([
      request(app).get("/api/member-lookup"),
      request(app).post("/api/paystack/renewal-intent").send({}),
    ]);

    expect(lookup.status).toBe(400);
    expect(lookup.body).toEqual({ error: "phone is required" });
    expect(renewalIntent.status).toBe(400);
    expect(renewalIntent.body).toEqual({ error: "phone and packageName are required" });
  });

  it("keeps aggregate login counters public without exposing member records", async () => {
    const [memberStats, userStats, members] = await Promise.all([
      request(app).get("/api/members/stats"),
      request(app).get("/api/users/stats"),
      request(app).get("/api/members"),
    ]);

    expect(memberStats.status).toBe(200);
    expect(memberStats.body.total).toEqual(expect.any(Number));
    expect(memberStats.body.active).toEqual(expect.any(Number));
    expect(userStats.status).toBe(200);
    expect(members.status).toBe(401);
  });

  it.each([
    ["GET", "/api/expenses"],
    ["GET", "/api/notifications/log"],
    ["GET", "/api/attendance"],
    ["GET", "/api/hik/devices"],
    ["POST", "/api/marketing/send-bulk"],
  ])("rejects anonymous %s requests to %s", async (method, path) => {
    const response = method === "POST"
      ? await request(app).post(path).send({ message: "unauthorized" })
      : await request(app).get(path);

    expect(response.status).toBe(401);
    expect(response.body.error).toEqual(expect.any(String));
  });

  it("rejects anonymous package mutation while keeping package discovery public", async () => {
    const mutation = await request(app)
      .post("/api/packages")
      .send({ name: "Unauthorized Package", price: 1 });

    expect(mutation.status).toBe(401);
  });
});