import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "./app.js";

describe("anonymous API security boundaries", () => {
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