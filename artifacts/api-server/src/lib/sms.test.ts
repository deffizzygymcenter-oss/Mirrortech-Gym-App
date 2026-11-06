import { afterEach, describe, expect, it, vi } from "vitest";
import { ARKESEL_UNICODE_SMS_MAX_CHARACTERS, isArkeselUnicodeSms } from "@workspace/api-zod";
import { sendSms } from "./sms.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Arkesel Unicode SMS length", () => {
  it("distinguishes GSM text from Unicode text", () => {
    expect(isArkeselUnicodeSms("Plain GSM text")).toBe(false);
    expect(isArkeselUnicodeSms("Hello 👋")).toBe(true);
  });

  it("does not call Arkesel when a Unicode SMS exceeds the limit", async () => {
    vi.stubEnv("ARKESEL_API_KEY", "test-key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendSms("0241234567", "🙂".repeat(202));

    expect(result.ok).toBe(false);
    expect(result.error).toContain(String(ARKESEL_UNICODE_SMS_MAX_CHARACTERS));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends Unicode SMS at the limit", async () => {
    vi.stubEnv("ARKESEL_API_KEY", "test-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: "success", data: [{ id: "test-message" }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendSms("0241234567", "🙂".repeat(201));

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
