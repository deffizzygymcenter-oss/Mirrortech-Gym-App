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
  it("uses FingerPrintDownload with the required reader flag first", async () => {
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
      "/ISAPI/AccessControl/FingerPrintDownload?format=json",
      {
        FingerPrintCfg: {
          employeeNo: "287",
          enableCardReader: [1],
          fingerPrintID: 2,
          fingerType: "normalFP",
          fingerData: "dGVtcGxhdGU=",
        },
      },
    );
  });

  it("falls back to SetUp when Download returns a method error", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(400, { subStatusCode: "methodNotAllowed" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/SetUp?format=json",
      expect.objectContaining({
        FingerPrintCfg: expect.objectContaining({ enableCardReader: [1] }),
      }),
    );
  });

  it("falls back to SetUp for an unsupported capability response", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(400, { subStatusCode: "notSupport" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/SetUp?format=json",
      expect.objectContaining({
        FingerPrintCfg: expect.objectContaining({ enableCardReader: [1] }),
      }),
    );
  });

  it("does not fall back for an unrelated Download validation error", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(400, { subStatusCode: "invalidParam" }));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(400);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("continues to Record if the SetUp compatibility request is rejected", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockResolvedValueOnce(response(404, { subStatusCode: "notSupport" }))
      .mockResolvedValueOnce(response(400, { subStatusCode: "invalidParam" }))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/Record?format=json",
      expect.objectContaining({ FingerPrintInfo: expect.any(Object) }),
    );
  });

  it("falls back when the Download request throws a method error", async () => {
    const hik = client();
    const request = vi.spyOn(hik, "_request")
      .mockRejectedValueOnce(new Error("methodNotAllowed"))
      .mockResolvedValueOnce(response(200));

    const result = await hik.addFingerprint({
      employeeNo: "287",
      fingerData: "dGVtcGxhdGU=",
    });

    expect(result.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/SetUp?format=json",
      expect.objectContaining({
        FingerPrintCfg: expect.objectContaining({ enableCardReader: [1] }),
      }),
    );
  });
});