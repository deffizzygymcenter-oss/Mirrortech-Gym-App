import { describe, expect, it } from "vitest";
import { calculateNewMemberRegistrationFee } from "./routes/applications.js";

describe("new-member registration fee", () => {
  it("uses the configured fee for normal new-member approvals", () => {
    expect(calculateNewMemberRegistrationFee(200, "individual")).toBe(200);
    expect(calculateNewMemberRegistrationFee(350, "group")).toBe(350);
  });

  it("keeps the existing walk-in waiver", () => {
    expect(calculateNewMemberRegistrationFee(200, "walkin")).toBe(0);
  });
});