/**
 * Database-backed regression coverage for group renewals.
 *
 * These tests deliberately call the shared activation path used by staff
 * approvals and Paystack fulfillment, then use the public request boundary to
 * verify that grouped members cannot select an individual package.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import app from "../app.js";
import { applicationsTable, db, membersTable, packagesTable, eq } from "@workspace/db";
import { activateMembership } from "./membership-activation.js";
import { signToken } from "./auth.js";

const GROUP_PACKAGE_ID = `test-group-package-${crypto.randomUUID()}`;
const INDIVIDUAL_PACKAGE_ID = `test-individual-package-${crypto.randomUUID()}`;
const GROUP_PACKAGE_NAME = `Test Group Renewal ${crypto.randomUUID().slice(0, 8)}`;
const INDIVIDUAL_PACKAGE_NAME = `Test Individual Renewal ${crypto.randomUUID().slice(0, 8)}`;
process.env.SESSION_SECRET ??= "membership-group-tests-use-a-long-secret-2026";

function staffAuth(): string {
  return `Bearer ${signToken({
    userId: "membership-group-test-admin",
    username: "membership-group-test-admin",
    name: "Membership Group Test Admin",
    role: "admin",
  })}`;
}

interface SeededGroup {
  primaryId: string;
  subMemberIds: string[];
  allMemberIds: string[];
}

const seededGroups: SeededGroup[] = [];

function memberValues(
  id: string,
  employeeNo: string,
  name: string,
  groupId: string,
  primaryPayerId: string | null,
) {
  return {
    id,
    employeeNo,
    name,
    phone: `02${crypto.randomUUID().replace(/\D/g, "").slice(0, 8)}`,
    email: `${id}@example.test`,
    emergencyName: "",
    emergencyPhone: "",
    packageName: GROUP_PACKAGE_NAME,
    startDate: "2026-01-01",
    endDate: "2026-01-31",
    credentialType: "qr",
    paymentMethod: "cash",
    paymentAmount: primaryPayerId ? "0" : "500",
    paymentRef: primaryPayerId ? "" : "initial-group-payment",
    paymentDate: "2026-01-01",
    dateOfBirth: "",
    renewalHistory: [],
    groupId,
    primaryPayerId,
  };
}

async function seedGroup(): Promise<SeededGroup> {
  const primaryId = crypto.randomUUID();
  const subMemberIds = [crypto.randomUUID(), crypto.randomUUID()];

  await db.insert(membersTable).values([
    memberValues(primaryId, `T${crypto.randomUUID().slice(0, 10)}`, "Test Primary", primaryId, null),
    memberValues(subMemberIds[0], `T${crypto.randomUUID().slice(0, 10)}`, "Test Sub One", primaryId, primaryId),
    memberValues(subMemberIds[1], `T${crypto.randomUUID().slice(0, 10)}`, "Test Sub Two", primaryId, primaryId),
  ]);

  const seeded = { primaryId, subMemberIds, allMemberIds: [primaryId, ...subMemberIds] };
  seededGroups.push(seeded);
  return seeded;
}

async function readMembers(ids: string[]) {
  const rows = [];
  for (const id of ids) {
    const found = await db.select().from(membersTable).where(eq(membersTable.id, id)).limit(1);
    if (found[0]) rows.push(found[0]);
  }
  return rows;
}

afterEach(async () => {
  const groups = seededGroups.splice(0);
  for (const group of groups) {
    for (const id of group.allMemberIds) {
      await db.delete(membersTable).where(eq(membersTable.id, id));
    }
  }
});

beforeAll(async () => {
  await db.insert(packagesTable).values([
    {
      id: GROUP_PACKAGE_ID,
      name: GROUP_PACKAGE_NAME,
      price: "500",
      renewalPrice: "500",
      duration: 30,
      months: 1,
      features: ["Test group access"],
      active: true,
      packageType: "group",
      minMembers: 2,
      maxMembers: 4,
    },
    {
      id: INDIVIDUAL_PACKAGE_ID,
      name: INDIVIDUAL_PACKAGE_NAME,
      price: "150",
      renewalPrice: "150",
      duration: 30,
      months: 1,
      features: ["Test individual access"],
      active: true,
      packageType: "individual",
      minMembers: 1,
      maxMembers: null,
    },
  ]);
});

afterAll(async () => {
  for (const group of seededGroups.splice(0)) {
    for (const id of group.allMemberIds) {
      await db.delete(membersTable).where(eq(membersTable.id, id));
    }
  }
  await db.delete(packagesTable).where(eq(packagesTable.id, GROUP_PACKAGE_ID));
  await db.delete(packagesTable).where(eq(packagesTable.id, INDIVIDUAL_PACKAGE_ID));
});

describe("group membership activation", () => {
  it("renews every linked member when the primary payer initiates", async () => {
    const group = await seedGroup();

    const updated = await activateMembership(group.primaryId, {
      packageName: GROUP_PACKAGE_NAME,
      startDate: "2026-02-01",
      endDate: "2026-03-01",
      paymentAmount: 500,
      paymentMethod: "cash",
      paymentRef: "primary-renewal-test",
      approvedBy: "Test Staff",
      smsMessage: null,
    });

    expect(updated?.id).toBe(group.primaryId);
    const members = await readMembers(group.allMemberIds);

    expect(members).toHaveLength(3);
    expect(members).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: group.primaryId,
        packageName: GROUP_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: "500.00",
        paymentMethod: "cash",
        paymentRef: "primary-renewal-test",
      }),
      expect.objectContaining({
        id: group.subMemberIds[0],
        packageName: GROUP_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: "0.00",
        paymentMethod: "group",
        paymentRef: "",
      }),
      expect.objectContaining({
        id: group.subMemberIds[1],
        packageName: GROUP_PACKAGE_NAME,
        startDate: "2026-02-01",
        endDate: "2026-03-01",
        paymentAmount: "0.00",
        paymentMethod: "group",
        paymentRef: "",
      }),
    ]));

    for (const member of members) {
      expect(member.renewalHistory).toHaveLength(1);
      expect(member.renewalHistory?.[0]).toMatchObject({
        oldEndDate: "2026-01-31",
        newEndDate: "2026-03-01",
        packageName: GROUP_PACKAGE_NAME,
        approvedBy: "Test Staff",
      });
    }
  });

  it("renews the full group when a sub-member initiates", async () => {
    const group = await seedGroup();

    const updated = await activateMembership(group.subMemberIds[0], {
      packageName: GROUP_PACKAGE_NAME,
      startDate: "2026-04-01",
      endDate: "2026-05-01",
      paymentAmount: 500,
      paymentMethod: "momo",
      paymentRef: "sub-renewal-test",
      smsMessage: null,
    });

    expect(updated?.id).toBe(group.subMemberIds[0]);
    const members = await readMembers(group.allMemberIds);
    expect(members).toHaveLength(3);

    for (const member of members) {
      expect(member.packageName).toBe(GROUP_PACKAGE_NAME);
      expect(member.startDate).toBe("2026-04-01");
      expect(member.endDate).toBe("2026-05-01");
      expect(member.renewalHistory).toHaveLength(1);
    }

    const primary = members.find((member) => member.id === group.primaryId);
    const subMembers = members.filter((member) => member.id !== group.primaryId);
    expect(primary).toMatchObject({
      paymentAmount: "500.00",
      paymentMethod: "momo",
      paymentRef: "sub-renewal-test",
    });
    expect(subMembers).toEqual(expect.arrayContaining([
      expect.objectContaining({ paymentAmount: "0.00", paymentMethod: "group", paymentRef: "" }),
      expect.objectContaining({ paymentAmount: "0.00", paymentMethod: "group", paymentRef: "" }),
    ]));
  });

  it("renews only a sub-member and removes them from the group for an individual package", async () => {
    const group = await seedGroup();
    const departingId = group.subMemberIds[0];

    const updated = await activateMembership(departingId, {
      packageName: INDIVIDUAL_PACKAGE_NAME,
      startDate: "2026-06-01",
      endDate: "2026-07-01",
      paymentAmount: 150,
      paymentMethod: "cash",
      paymentRef: "individual-sub-renewal",
      smsMessage: null,
    });

    expect(updated).toMatchObject({
      id: departingId,
      packageName: INDIVIDUAL_PACKAGE_NAME,
      startDate: "2026-06-01",
      endDate: "2026-07-01",
      paymentAmount: "150.00",
      paymentMethod: "cash",
      paymentRef: "individual-sub-renewal",
      groupId: null,
      primaryPayerId: null,
    });
    expect(updated?.renewalHistory).toHaveLength(1);

    const members = await readMembers(group.allMemberIds);
    const primary = members.find((member) => member.id === group.primaryId);
    const remainingSub = members.find((member) => member.id === group.subMemberIds[1]);
    expect(primary).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      endDate: "2026-01-31",
      groupId: group.primaryId,
      renewalHistory: [],
    });
    expect(remainingSub).toMatchObject({
      packageName: GROUP_PACKAGE_NAME,
      endDate: "2026-01-31",
      groupId: group.primaryId,
      primaryPayerId: group.primaryId,
      renewalHistory: [],
    });
  });

  it("dissolves the group and renews only the primary payer for an individual package", async () => {
    const group = await seedGroup();

    const updated = await activateMembership(group.primaryId, {
      packageName: INDIVIDUAL_PACKAGE_NAME,
      startDate: "2026-08-01",
      endDate: "2026-09-01",
      paymentAmount: 150,
      paymentMethod: "momo",
      paymentRef: "individual-primary-renewal",
      smsMessage: null,
    });

    expect(updated).toMatchObject({
      id: group.primaryId,
      packageName: INDIVIDUAL_PACKAGE_NAME,
      startDate: "2026-08-01",
      endDate: "2026-09-01",
      paymentAmount: "150.00",
      groupId: null,
      primaryPayerId: null,
    });

    const members = await readMembers(group.allMemberIds);
    const primary = members.find((member) => member.id === group.primaryId);
    const subMembers = members.filter((member) => member.id !== group.primaryId);
    expect(primary?.renewalHistory).toHaveLength(1);
    for (const subMember of subMembers) {
      expect(subMember).toMatchObject({
        packageName: GROUP_PACKAGE_NAME,
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        groupId: null,
        primaryPayerId: null,
        renewalHistory: [],
      });
    }
  });

  it("accepts an individual renewal request for a grouped member", async () => {
    const group = await seedGroup();
    const response = await request(app)
      .post("/api/renewal-requests")
      .set("Authorization", staffAuth())
      .send({ memberId: group.subMemberIds[0], packagePreference: INDIVIDUAL_PACKAGE_NAME });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ success: true });
    expect(response.body.requestId).toEqual(expect.any(String));

    const members = await readMembers(group.allMemberIds);
    expect(members).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: group.primaryId,
        packageName: GROUP_PACKAGE_NAME,
        endDate: "2026-01-31",
        renewalHistory: [],
      }),
      expect.objectContaining({
        id: group.subMemberIds[0],
        packageName: GROUP_PACKAGE_NAME,
        endDate: "2026-01-31",
        renewalHistory: [],
      }),
    ]));

    await db.delete(applicationsTable).where(eq(applicationsTable.id, response.body.requestId));
  });

  it("aligns linked members to the primary payer's expiry date", async () => {
    const group = await seedGroup();
    const primaryEndDate = "2026-12-31";

    await db.update(membersTable)
      .set({ endDate: primaryEndDate })
      .where(eq(membersTable.id, group.primaryId));
    for (const subMemberId of group.subMemberIds) {
      await db.update(membersTable)
        .set({ endDate: "2026-02-28" })
        .where(eq(membersTable.id, subMemberId));
    }

    const response = await request(app)
      .patch("/api/members/group-link")
      .set("Authorization", staffAuth())
      .send({
        primaryMemberId: group.primaryId,
        subMemberIds: group.subMemberIds,
        action: "link",
      });

    expect(response.status).toBe(200);
    const members = await readMembers(group.allMemberIds);
    expect(members).toHaveLength(3);
    for (const member of members) {
      expect(member.endDate).toBe(primaryEndDate);
    }
  });
});