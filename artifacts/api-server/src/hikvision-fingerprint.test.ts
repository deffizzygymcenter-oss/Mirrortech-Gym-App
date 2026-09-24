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
  it("uses the DS-K1T SetUp contract with POST first", async () => {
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
      "POST",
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

  it("falls back to the Record contract when SetUp is unsupported", async () => {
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
      "POST",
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

  it("falls back to Record for an HTTP 400 from SetUp", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(400, { subStatusCode: "invalidParam" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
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

  it("falls back when the SetUp error text contains methodNotAllowed", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(500, { errorMsg: "", subStatusCode: "methodNotAllowed" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/Record?format=json",
      expect.objectContaining({ FingerPrintInfo: expect.any(Object) }),
    );
  });
});