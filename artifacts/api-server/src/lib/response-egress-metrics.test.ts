import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import {
  createResponseEgressMetricsMiddleware,
  type ApiResponseMetric,
} from "./response-egress-metrics.js";

describe("API response egress metrics", () => {
  it("records response byte counts and request counts without query values or response data", async () => {
    const records: ApiResponseMetric[] = [];
    const record = vi.fn((metric: ApiResponseMetric) => records.push(metric));
    const app = express();
    app.use(createResponseEgressMetricsMiddleware(record));
    app.get("/api/members", (_req, res) => {
      res.json({ members: [{ name: "Private member name" }] });
    });
    app.get("/api/applications", (_req, res) => res.json({ applications: [] }));
    app.get("/api/attendance", (_req, res) => res.json({ records: [] }));
    app.get("/api/untracked", (_req, res) => res.json({ ok: true }));

    const body = { members: [{ name: "Private member name" }] };
    await request(app).get("/api/members?search=private-search-value").expect(200);
    await request(app).get("/api/applications").expect(200);
    await request(app).get("/api/attendance").expect(200);
    await request(app).get("/api/untracked").expect(200);
    await request(app).post("/api/members").send({}).expect(404);

    expect(records).toHaveLength(3);
    expect(records[0]).toMatchObject({
      metric: "api_response_size",
      route: "members.list",
      statusCode: 200,
      responseBytes: Buffer.byteLength(JSON.stringify(body)),
      responseBytesSource: "content-length",
      requestCount: 1,
    });
    expect(records[1].route).toBe("applications.list");
    expect(records[2].route).toBe("attendance.list");
    expect(JSON.stringify(records)).not.toContain("private-search-value");
    expect(JSON.stringify(records)).not.toContain("Private member name");
    expect(records.every((metric) => metric.durationMs >= 0)).toBe(true);
  });
});
