import { describe, expect, it, vi } from "vitest";
import {
  JOHN_LOCAL_FACE_EMPLOYEE_NO,
  JOHN_LOCAL_FACE_TERMINAL_HOST,
  JohnLocalFacePushError,
  pushJohnProfileFaceOnly,
  selectJohnLocalFaceTarget,
  type JohnLocalFaceDevice,
} from "./john-local-face-push.js";

const johnTerminal: JohnLocalFaceDevice = {
  id: "gym-terminal",
  name: "Gym terminal",
  host: JOHN_LOCAL_FACE_TERMINAL_HOST,
  port: 80,
  protocol: "http",
  username: "admin",
  password: "test-only",
};

describe("John-only local face push boundaries", () => {
  it("selects only the unique local HTTP terminal at the configured LAN IP", () => {
    const remote = { ...johnTerminal, id: "remote", host: "terminal.example.com", protocol: "https" as const };
    expect(selectJohnLocalFaceTarget([remote, johnTerminal])).toBe(johnTerminal);
  });

  it("rejects a missing or ambiguous terminal instead of choosing another device", () => {
    expect(() => selectJohnLocalFaceTarget([])).toThrow(JohnLocalFacePushError);
    expect(() => selectJohnLocalFaceTarget([johnTerminal, { ...johnTerminal, id: "duplicate" }]))
      .toThrow(/More than one local terminal/);
    expect(() => selectJohnLocalFaceTarget([
      { ...johnTerminal, host: "192.168.0.119" },
    ])).toThrow(/No local HTTP terminal/);
    expect(() => selectJohnLocalFaceTarget([
      { ...johnTerminal, protocol: "https" },
    ])).toThrow(/No local HTTP terminal/);
  });

  it("loads only the saved profile photo and invokes only the face-upload operation", async () => {
    const loadProfilePhoto = vi.fn(async (url: string) => {
      expect(url).toBe("https://images.example/john.jpg");
      return "john-profile-photo";
    });
    const uploadFace = vi.fn(async () => ({ status: 200 }));

    await expect(pushJohnProfileFaceOnly({
      employeeNo: JOHN_LOCAL_FACE_EMPLOYEE_NO,
      memberName: "John Soretire",
      profilePhotoUrl: " https://images.example/john.jpg ",
      terminal: johnTerminal,
      loadProfilePhoto,
      uploadFace,
    })).resolves.toEqual({ status: 200 });

    expect(loadProfilePhoto).toHaveBeenCalledTimes(1);
    expect(uploadFace).toHaveBeenCalledTimes(1);
    expect(uploadFace).toHaveBeenCalledWith(
      JOHN_LOCAL_FACE_EMPLOYEE_NO,
      "john-profile-photo",
      "John Soretire",
    );
  });

  it("does not load or upload a photo for another member or terminal", async () => {
    const loadProfilePhoto = vi.fn(async () => "some-photo");
    const uploadFace = vi.fn(async () => ({ status: 200 }));

    await expect(pushJohnProfileFaceOnly({
      employeeNo: "OTHER-MEMBER",
      memberName: "Other member",
      profilePhotoUrl: "https://images.example/other.jpg",
      terminal: johnTerminal,
      loadProfilePhoto,
      uploadFace,
    })).rejects.toThrow(/limited to John/);

    await expect(pushJohnProfileFaceOnly({
      employeeNo: JOHN_LOCAL_FACE_EMPLOYEE_NO,
      memberName: "John Soretire",
      profilePhotoUrl: "https://images.example/john.jpg",
      terminal: { ...johnTerminal, host: "192.168.0.119" },
      loadProfilePhoto,
      uploadFace,
    })).rejects.toThrow(/limited to the local HTTP terminal/);

    expect(loadProfilePhoto).not.toHaveBeenCalled();
    expect(uploadFace).not.toHaveBeenCalled();
  });

  it("never falls back when John’s profile photo is missing or unavailable", async () => {
    const loadProfilePhoto = vi.fn(async () => undefined);
    const uploadFace = vi.fn(async () => ({ status: 200 }));
    const baseInput = {
      employeeNo: JOHN_LOCAL_FACE_EMPLOYEE_NO,
      memberName: "John Soretire",
      terminal: johnTerminal,
      loadProfilePhoto,
      uploadFace,
    };

    await expect(pushJohnProfileFaceOnly({
      ...baseInput,
      profilePhotoUrl: null,
    })).rejects.toThrow(/no saved profile photo/);
    expect(loadProfilePhoto).not.toHaveBeenCalled();

    await expect(pushJohnProfileFaceOnly({
      ...baseInput,
      profilePhotoUrl: "https://images.example/john.jpg",
    })).rejects.toThrow(/could not be loaded/);
    expect(loadProfilePhoto).toHaveBeenCalledTimes(1);
    expect(uploadFace).not.toHaveBeenCalled();
  });
});
