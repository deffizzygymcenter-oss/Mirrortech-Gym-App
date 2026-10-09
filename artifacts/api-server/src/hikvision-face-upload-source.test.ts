import { describe, expect, it } from "vitest";
import { isHikvisionResponseSuccessful } from "./lib/hikvision.js";
import { selectMemberFacePhoto } from "./lib/member-face-photo-source.js";

describe("QR member face photo selection", () => {
  it("uses the approved member profile photo instead of a cached photo when explicitly requested", () => {
    expect(selectMemberFacePhoto({
      requestPhoto: "request-photo",
      cachedPhoto: "first-registration-photo",
      profilePhoto: "approved-member-photo",
      preferredSource: "member-profile",
    })).toEqual({
      photoBase64: "approved-member-photo",
      source: "member-profile",
    });
  });

  it("does not fall back to a cached photo when the preferred profile photo is unavailable", () => {
    expect(selectMemberFacePhoto({
      cachedPhoto: "first-registration-photo",
      preferredSource: "member-profile",
    })).toBeNull();
  });

  it("preserves the existing request, cache, profile fallback order for other callers", () => {
    expect(selectMemberFacePhoto({
      requestPhoto: "request-photo",
      cachedPhoto: "cached-photo",
      profilePhoto: "profile-photo",
    })).toEqual({ photoBase64: "request-photo", source: "request" });
    expect(selectMemberFacePhoto({
      cachedPhoto: "cached-photo",
      profilePhoto: "profile-photo",
    })).toEqual({ photoBase64: "cached-photo", source: "cache" });
    expect(selectMemberFacePhoto({
      profilePhoto: "profile-photo",
    })).toEqual({ photoBase64: "profile-photo", source: "member-profile" });
  });
});

describe("Hikvision ISAPI face-upload response status", () => {
  it("accepts HTTP 200 with a successful ISAPI status", () => {
    expect(isHikvisionResponseSuccessful({
      status: 200,
      data: { statusCode: 1, statusString: "OK", subStatusCode: "ok" },
      raw: "",
    })).toBe(true);
    expect(isHikvisionResponseSuccessful({
      status: 200,
      data: { ResponseStatus: { statusCode: 1, statusString: "OK", subStatusCode: "ok" } },
      raw: "",
    })).toBe(true);
  });

  it("rejects HTTP 200 when the ISAPI body reports an operation error", () => {
    expect(isHikvisionResponseSuccessful({
      status: 200,
      data: {
        statusCode: 6,
        statusString: "Invalid Content",
        subStatusCode: "employeeNoNotExist",
        errorMsg: "FaceDataRecord",
      },
      raw: "",
    })).toBe(false);
  });

  it("rejects non-2xx HTTP responses and accepts legacy empty HTTP-success bodies", () => {
    expect(isHikvisionResponseSuccessful({ status: 400, data: {}, raw: "" })).toBe(false);
    expect(isHikvisionResponseSuccessful({ status: 200, data: {}, raw: "" })).toBe(true);
  });
});
