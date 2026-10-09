import { afterEach, describe, expect, it, vi } from "vitest";
import { HikvisionClient } from "./lib/hikvision.js";

const client = () => new HikvisionClient({
  host: "192.168.0.118",
  username: "admin",
  password: "not-a-real-password",
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Hikvision face photo readback diagnostics", () => {
  it("preserves HTTP and content metadata when the terminal returns an error", async () => {
    const hikvision = client();
    vi.spyOn(hikvision, "_binaryRequest").mockResolvedValue({
      status: 404,
      contentType: "application/json",
      buffer: Buffer.from('{"subStatusCode":"notSupport"}'),
    });

    const result = await hikvision.readFacePictureDiagnostic("MBR15769");

    expect(result).toMatchObject({
      status: 404,
      contentType: "application/json",
      reason: "terminal returned HTTP 404",
    });
    expect(result.photo).toBeUndefined();
  });

  it("reports a short non-image response instead of claiming no terminal photo exists", async () => {
    const hikvision = client();
    vi.spyOn(hikvision, "_binaryRequest").mockResolvedValue({
      status: 200,
      contentType: "application/json",
      buffer: Buffer.from('{"statusString":"notSupport"}'),
    });

    const result = await hikvision.readFacePictureDiagnostic("MBR15769");

    expect(result.reason).toContain("response body was too small");
    expect(result.status).toBe(200);
    expect(result.photo).toBeUndefined();
  });

  it("extracts a valid JPEG from a multipart response", async () => {
    const hikvision = client();
    const boundary = "face-boundary";
    const jpeg = Buffer.alloc(256, 0x5a);
    jpeg[0] = 0xff;
    jpeg[1] = 0xd8;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`),
      jpeg,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    vi.spyOn(hikvision, "_binaryRequest").mockResolvedValue({
      status: 200,
      contentType: `multipart/form-data; boundary=${boundary}`,
      buffer: body,
    });

    const result = await hikvision.readFacePictureDiagnostic("MBR15769");

    expect(result.reason).toBe("face image read successfully");
    expect(result.photo).toEqual(jpeg);
  });

  it("keeps the existing image-only helper behavior", async () => {
    const hikvision = client();
    const jpeg = Buffer.alloc(256, 0x5a);
    jpeg[0] = 0xff;
    jpeg[1] = 0xd8;
    vi.spyOn(hikvision, "_binaryRequest").mockResolvedValue({
      status: 200,
      contentType: "image/jpeg",
      buffer: jpeg,
    });

    await expect(hikvision.downloadFacePicture("MBR15769")).resolves.toEqual(jpeg);
  });
});
