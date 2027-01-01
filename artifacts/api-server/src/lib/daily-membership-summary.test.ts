import { describe, expect, it } from "vitest";
import {
  buildDailyMembershipSummary,
  formatDailyMembershipSummary,
  splitDailySummarySms,
  type DailySummaryApplication,
  type DailySummaryMember,
} from "./daily-membership-summary.js";

const reportDate = "2027-01-02";

function member(
  overrides: Partial<DailySummaryMember> & Pick<DailySummaryMember, "id">,
): DailySummaryMember {
  return {
    employeeNo: overrides.id,
    name: overrides.id,
    phone: "0240000000",
    paymentAmount: "0",
    createdAt: new Date("2027-01-01T12:00:00.000Z"),
    renewalHistory: [],
    ...overrides,
  };
}

function application(
  overrides: Partial<DailySummaryApplication>,
): DailySummaryApplication {
  return {
    status: "approved",
    employeeNo: "NEW-1",
    name: "New Member",
    phone: "0241111111",
    paymentAmount: "300.00",
    updatedAt: new Date("2027-01-02T12:00:00.000Z"),
    renewalMemberId: null,
    ...overrides,
  };
}

describe("daily membership summary", () => {
  it("separates approved new memberships from renewals and avoids group double-counting", () => {
    const members = [
      member({
        id: "new-application",
        employeeNo: "NEW-1",
        name: "Akua",
        phone: "0241111111",
        paymentAmount: "300.00",
        createdAt: new Date("2027-01-02T12:00:00.000Z"),
      }),
      member({
        id: "new-direct",
        employeeNo: "NEW-2",
        name: "Kojo",
        phone: "0242222222",
        paymentAmount: "100.00",
        createdAt: new Date("2027-01-02T12:00:00.000Z"),
      }),
      member({
        id: "new-unpaid",
        employeeNo: "NEW-3",
        name: "Ama",
        paymentAmount: "0",
        createdAt: new Date("2027-01-02T12:00:00.000Z"),
      }),
      member({
        id: "group-primary",
        employeeNo: "OLD-1",
        name: "Yaw",
        phone: "0243333333",
        createdAt: new Date("2026-12-01T12:00:00.000Z"),
        renewalHistory: [{
          date: "2027-01-02T12:00:00.000Z",
          paymentAmount: 500,
          paymentMethod: "cash",
        }],
      }),
      member({
        id: "group-member",
        employeeNo: "OLD-2",
        name: "Esi",
        phone: "0244444444",
        createdAt: new Date("2026-12-01T12:00:00.000Z"),
        renewalHistory: [{
          date: "2027-01-02T12:00:00.000Z",
          paymentAmount: 0,
          paymentMethod: "group",
        }],
      }),
      member({
        id: "old-renewal",
        employeeNo: "OLD-3",
        name: "Nana",
        createdAt: new Date("2026-12-01T12:00:00.000Z"),
        renewalHistory: [{
          date: "2027-01-03T12:00:00.000Z",
          paymentAmount: 900,
        }],
      }),
    ];
    const applications = [
      application({ employeeNo: "NEW-1", paymentAmount: "300.00" }),
      application({
        employeeNo: "PENDING-1",
        status: "pending",
        updatedAt: new Date("2027-01-02T12:00:00.000Z"),
        paymentAmount: "800.00",
      }),
      application({
        employeeNo: "RENEWAL-1",
        renewalMemberId: "group-primary",
        updatedAt: new Date("2027-01-02T12:00:00.000Z"),
        paymentAmount: "700.00",
      }),
    ];

    const summary = buildDailyMembershipSummary(members, applications, reportDate);

    expect(summary.newMembers.map((person) => person.name)).toEqual(["Akua", "Ama", "Kojo"]);
    expect(summary.renewedMembers.map((person) => person.name)).toEqual(["Esi", "Yaw"]);
    expect(summary.newRevenueCents).toBe(40_000);
    expect(summary.renewalRevenueCents).toBe(50_000);
    expect(summary.totalRevenueCents).toBe(90_000);
  });

  it("formats counts, separate totals, names, and phone numbers", () => {
    const summary = buildDailyMembershipSummary(
      [
        member({
          id: "new",
          employeeNo: "NEW-1",
          name: "Akua",
          phone: "0241111111",
          paymentAmount: "300.00",
          createdAt: new Date("2027-01-02T12:00:00.000Z"),
        }),
      ],
      [application({ employeeNo: "NEW-1", paymentAmount: "300.00" })],
      reportDate,
    );

    const sms = formatDailyMembershipSummary(summary, "Deffizzy Gym");

    expect(sms).toContain("New memberships: 1 people | GHS 300.00");
    expect(sms).toContain("Renewals: 0 people | GHS 0.00");
    expect(sms).toContain("Total received: GHS 300.00");
    expect(sms).toContain("Akua | 0241111111");
    expect(sms).toContain("Renewed members:\n- None");
  });

  it("splits long reports without exceeding the Arkesel Unicode limit or dropping contacts", () => {
    const members = Array.from({ length: 35 }, (_, index) => ({
      id: `member-${index}`,
      name: `Member ${index}`,
      phone: `024000${String(index).padStart(4, "0")}`,
    }));
    const summary = {
      date: reportDate,
      newMembers: members,
      renewedMembers: [],
      newRevenueCents: 0,
      renewalRevenueCents: 0,
      totalRevenueCents: 0,
    };

    const parts = splitDailySummarySms(formatDailyMembershipSummary(summary, "Gym"));
    const joined = parts.join("\n");

    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.length <= 402)).toBe(true);
    for (const person of members) {
      expect(joined).toContain(person.name);
      expect(joined).toContain(person.phone);
    }
  });
});
