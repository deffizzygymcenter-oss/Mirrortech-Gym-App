import { describe, expect, it, vi } from "vitest";
import { HikvisionClient, type HikvisionResponse } from "./lib/hikvision.js";

function response(status: number, data: Record<string, unknown> = {}): HikvisionResponse {
  return { status, data, raw: JSON.stringify(data) };
}

function client(): HikvisionClient {
  return new HikvisionClient({
    host: "192.0.2.1",
    username: "admin",
    password: "test-only",
  });
}

describe("Hikvision fingerprint template upload", () => {
  it("uses the DS-K1T SetUp contract first", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request").mockResolvedValue(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
      fingerID: 2,
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "PUT",
      "/ISAPI/AccessControl/FingerPrint/SetUp?format=json",
      {
        FingerPrintCfg: {
          employeeNo: "287",
          fingerPrintID: 2,
          fingerType: "normalFP",
          fingerData: "dGVtcGxhdGU=",
        },
      },
    );
  });

  it("falls back to the older Record contract when SetUp is unsupported", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(400, { subStatusCode: "notSupport" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
      fingerID: 1,
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "PUT",
      "/ISAPI/AccessControl/FingerPrint/Record?format=json",
      {
        FingerPrintInfo: {
          employeeNo: "287",
          fingerType: "normalFP",
          fingerData: "dGVtcGxhdGU=",
          fingerID: 1,
        },
      },
    );
  });

  it("does not hide a real SetUp validation error behind the legacy fallback", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValue(response(400, { subStatusCode: "invalidParam" }));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(400);
    expect(request).toHaveBeenCalledTimes(1);
  });
});