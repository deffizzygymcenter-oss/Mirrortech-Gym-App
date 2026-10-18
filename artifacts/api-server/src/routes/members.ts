import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import {
  db, membersTable, applicationsTable, packagesTable,
  eq, or, and, gte, lt, sql,
} from "@workspace/db";
import { decodeToken, isFrontDeskRole, isLocalSyncRole } from "../lib/auth.js";
import { uploadToCloudinary, isCloudinaryConfigured } from "../lib/cloudinary.js";
import { sendWelcomeEmail, sendPaymentReceiptEmail, sendRenewalEmail, isEmailConfigured } from "../lib/email.js";
import { sendSms, isSmsConfigured } from "../lib/sms.js";
import { logger } from "../lib/logger.js";
import { fetchSubscription, cancelSubscription, isPaystackConfigured } from "../lib/paystack.js";
import { activateMembership } from "../lib/membership-activation.js";
import { ListMemberSummariesResponse } from "@workspace/api-zod";

/* ── Cancel an existing Paystack subscription when a package changes ────── */
/**
 * If `row` has a paystackSubscriptionCode, fetch it to get the email_token,
 * cancel it via Paystack, and return { cleared: true }.
 * On any Paystack error the function logs a warning and returns { cleared: false, error }.
 * The caller is responsible for clearing the DB column.
 */
async function maybeCancelOldSubscription(
  row: DBMember,
  newPackageName: string,
): Promise<{ cancelled: boolean; warning?: string }> {
  const code = row.paystackSubscriptionCode;
  const oldPackage = row.packageName;
  if (!code) return { cancelled: false };
  if (oldPackage === newPackageName) return { cancelled: false }; // package unchanged

  if (!isPaystackConfigured()) {
    const warning =
      `Member ${row.employeeNo} has paystackSubscriptionCode "${code}" ` +
      `but PAYSTACK_SECRET_KEY is not configured — subscription NOT cancelled automatically. ` +
      `Please cancel it manually in the Paystack dashboard.`;
    logger.warn(warning);
    return { cancelled: false, warning };
  }

  try {
    const sub = await fetchSubscription(code);
    await cancelSubscription(code, sub.email_token);
    logger.info({ employeeNo: row.employeeNo, subscriptionCode: code }, "Paystack subscription cancelled after package change");
    return { cancelled: true };
  } catch (err) {
    const warning =
      `Failed to cancel Paystack subscription "${code}" for member ${row.employeeNo} ` +
      `after package change (${oldPackage} → ${newPackageName}): ${(err as Error).message}. ` +
      `Please cancel it manually in the Paystack dashboard.`;
    logger.warn({ err }, warning);
    return { cancelled: false, warning };
  }
}

/**
 * A group renewal can be initiated by a sub-member, while the recurring
 * Paystack subscription belongs to the primary payer. Resolve that payer only
 * when the selected package keeps the group together; a sub-member leaving for
 * an individual package must not cancel the remaining group's subscription.
 */
async function subscriptionOwnerForRenewal(
  row: DBMember,
  selectedPackageType: string,
): Promise<DBMember> {
  if (!row.groupId || row.id === row.groupId || selectedPackageType !== "group") {
    return row;
  }

  const primaryRows = await db.select().from(membersTable)
    .where(eq(membersTable.id, row.groupId))
    .limit(1);
  return primaryRows[0] ?? row;
}

async function packageTypeForName(packageName: string): Promise<string> {
  const rows = await db.select({ packageType: packagesTable.packageType })
    .from(packagesTable)
    .where(eq(packagesTable.name, packageName))
    .limit(1);
  return rows[0]?.packageType ?? "individual";
}

async function cancelSubscriptionBeforeRenewal(
  row: DBMember,
  newPackageName: string,
  selectedPackageType: string,
): Promise<{ warning?: string }> {
  const owner = await subscriptionOwnerForRenewal(row, selectedPackageType);
  const result = await maybeCancelOldSubscription(owner, newPackageName);
  if (result.warning) return { warning: result.warning };

  if (result.cancelled && owner.paystackSubscriptionCode) {
    // Match the old code as well as the owner ID so a concurrent new
    // subscription can never be cleared by this older renewal request.
    await db.update(membersTable)
      .set({
        paystackSubscriptionCode: null,
        paystackPlanCode: null,
        updatedAt: new Date(),
      })
      .where(and(
        eq(membersTable.id, owner.id),
        eq(membersTable.paystackSubscriptionCode, owner.paystackSubscriptionCode),
      ));
  }

  return {};
}

/* ── Staff-only guard (mirrors the one in applications.ts) ─────────────── */
function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  next();
}

/** Front Desk can view members, with the separate phone-only update exception. */
function requireMemberManagementWrite(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  if (isFrontDeskRole(payload.role)) {
    res.status(403).json({ error: "Front Desk Member Management is view-only" });
    return;
  }
  next();
}

export function isPhoneOnlyMemberPatch(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === "phone" && typeof (body as { phone?: unknown }).phone === "string";
}

function requireMemberUpdate(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }

  if (
    (process.env.LOCAL_SYNC_ONLY === "true" && isLocalSyncRole(payload.role)) ||
    isFrontDeskRole(payload.role)
  ) {
    if (!isPhoneOnlyMemberPatch(req.body)) {
      res.status(403).json({ error: "Local front desk may update only the member phone number" });
      return;
    }
  }

  next();
}

const router: IRouter = Router();

type DBMember = typeof membersTable.$inferSelect;
const memberListSelection = {
  id: membersTable.id,
  employeeNo: membersTable.employeeNo,
  name: membersTable.name,
  phone: membersTable.phone,
  email: membersTable.email,
  emergencyName: membersTable.emergencyName,
  emergencyPhone: membersTable.emergencyPhone,
  packageName: membersTable.packageName,
  startDate: membersTable.startDate,
  endDate: membersTable.endDate,
  credentialType: membersTable.credentialType,
  paymentMethod: membersTable.paymentMethod,
  paymentAmount: membersTable.paymentAmount,
  registrationFeeCharged: membersTable.registrationFeeCharged,
  paymentRef: membersTable.paymentRef,
  paymentDate: membersTable.paymentDate,
  cardNo: membersTable.cardNo,
  hasFaceEnrolled: membersTable.hasFaceEnrolled,
  hasFingerprintEnrolled: membersTable.hasFingerprintEnrolled,
  lastSyncedAt: membersTable.lastSyncedAt,
  photoUrl: membersTable.photoUrl,
  dateOfBirth: membersTable.dateOfBirth,
  renewalHistory: membersTable.renewalHistory,
  groupId: membersTable.groupId,
  primaryPayerId: membersTable.primaryPayerId,
  enrolledBy: membersTable.enrolledBy,
  paystackSubscriptionCode: membersTable.paystackSubscriptionCode,
  createdAt: membersTable.createdAt,
  updatedAt: membersTable.updatedAt,
} as const;

const memberSummarySelection = {
  id: membersTable.id,
  employeeNo: membersTable.employeeNo,
  name: membersTable.name,
  packageName: membersTable.packageName,
  startDate: membersTable.startDate,
  endDate: membersTable.endDate,
  hasFaceEnrolled: membersTable.hasFaceEnrolled,
  hasFingerprintEnrolled: membersTable.hasFingerprintEnrolled,
  lastSyncedAt: membersTable.lastSyncedAt,
  photoUrl: membersTable.photoUrl,
} as const;

interface RenewalEntry {
  date: string; oldEndDate: string; newEndDate: string;
  packageName: string; paymentAmount: number; paymentMethod: string; paymentRef: string;
  approvedBy?: string;
}

interface Member {
  id: string; employeeNo: string; name: string; phone: string; email: string;
  emergencyName: string; emergencyPhone: string; packageName: string;
  startDate: string; endDate: string; credentialType: string;
  paymentMethod: string; paymentAmount: number; registrationFeeCharged?: number; paymentRef: string; paymentDate: string;
  createdAt: string; updatedAt?: string; cardNo?: string;
  hasFaceEnrolled?: boolean; hasFingerprintEnrolled?: boolean; lastSyncedAt?: string; photoUrl?: string;
  renewalHistory?: RenewalEntry[];
  groupId?: string | null; primaryPayerId?: string | null;
  hasAutoRenew?: boolean;
  enrolledBy?: string;
}

function serialize(row: DBMember): Member {
  return {
    id: row.id,
    employeeNo: row.employeeNo,
    name: row.name,
    phone: row.phone,
    email: row.email,
    emergencyName: row.emergencyName,
    emergencyPhone: row.emergencyPhone,
    packageName: row.packageName,
    startDate: row.startDate,
    endDate: row.endDate,
    credentialType: row.credentialType,
    paymentMethod: row.paymentMethod,
    paymentAmount: Number(row.paymentAmount ?? 0),
    registrationFeeCharged: row.registrationFeeCharged != null ? Number(row.registrationFeeCharged) : undefined,
    paymentRef: row.paymentRef,
    paymentDate: row.paymentDate,
    cardNo: row.cardNo ?? undefined,
    hasFaceEnrolled: row.hasFaceEnrolled,
    hasFingerprintEnrolled: row.hasFingerprintEnrolled,
    lastSyncedAt: row.lastSyncedAt ?? undefined,
    photoUrl: row.photoUrl ?? undefined,
    renewalHistory: (row.renewalHistory as RenewalEntry[]) ?? [],
    groupId: row.groupId ?? null,
    primaryPayerId: row.primaryPayerId ?? null,
    hasAutoRenew: Boolean(row.paystackSubscriptionCode),
    enrolledBy: row.enrolledBy ?? undefined,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : (row.updatedAt ?? undefined),
  };
}

function computeStatus(m: Member): "active" | "expired" {
  if (!m.endDate) return "active";
  return new Date(m.endDate) >= new Date() ? "active" : "expired";
}

function paramStr(p: string | string[]): string { return Array.isArray(p) ? p[0] : p; }

async function findMember(idOrNo: string): Promise<DBMember | null> {
  const rows = await db.select().from(membersTable)
    .where(or(eq(membersTable.id, idOrNo), eq(membersTable.employeeNo, idOrNo)))
    .limit(1);
  return rows[0] ?? null;
}

export async function checkSubscription(employeeNo: string) {
  const rows = await db.select().from(membersTable)
    .where(eq(membersTable.employeeNo, employeeNo)).limit(1);
  if (!rows.length) return { found: false, status: "not_found", member: null };
  const m = serialize(rows[0]);
  const status = computeStatus(m);
  return { found: true, status, member: { ...m, computedStatus: status } };
}

/* ── Stats ──────────────────────────────────────────────────────────────── */
router.get("/members/stats", async (_req: Request, res: Response) => {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await db.select({
    total: sql<number>`count(*)`,
    active: sql<number>`count(*) filter (where ${membersTable.endDate} = '' or ${membersTable.endDate} >= ${today})`,
    newThisMonth: sql<number>`count(*) filter (where ${membersTable.createdAt} >= ${monthStart})`,
  }).from(membersTable);
  const total = Number(rows[0]?.total ?? 0);
  const active = Number(rows[0]?.active ?? 0);
  res.json({
    total,
    active,
    expired: total - active,
    newThisMonth: Number(rows[0]?.newThisMonth ?? 0),
  });
});

/* ── Expired list ───────────────────────────────────────────────────────── */
router.get("/members/expired", async (_req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.select(memberListSelection).from(membersTable).where(and(
    lt(membersTable.endDate, today),
    sql`${membersTable.endDate} <> ''`,
  ));
  const members = rows.map(serialize)
    .map((m) => ({ ...m, computedStatus: computeStatus(m) }))
    .filter((m) => m.computedStatus === "expired");
  res.json({ members, total: members.length });
});

/* ── Compact list for dashboard and enrollment screens ──────────────────── */
router.get("/members/summary", async (_req: Request, res: Response): Promise<void> => {
  const rows = await db.select(memberSummarySelection).from(membersTable);
  const now = new Date();
  const members = rows.map((row) => ({
    ...row,
    computedStatus: !row.endDate || new Date(row.endDate) >= now ? "active" as const : "expired" as const,
  }));
  res.json(ListMemberSummariesResponse.parse({ members, total: members.length }));
});

/* ── List all ───────────────────────────────────────────────────────────── */
router.get("/members", async (req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const filters = [
    req.query.status === "expired"
      ? and(lt(membersTable.endDate, today), sql`${membersTable.endDate} <> ''`)
      : req.query.status === "active"
        ? or(eq(membersTable.endDate, ""), gte(membersTable.endDate, today))
        : undefined,
    typeof req.query.search === "string" && req.query.search.trim()
      ? (() => {
          const q = req.query.search!.toString().toLowerCase().trim();
          return or(
            sql`lower(${membersTable.name}) like ${`%${q}%`}`,
            sql`lower(${membersTable.phone}) like ${`%${q}%`}`,
            sql`lower(${membersTable.employeeNo}) like ${`%${q}%`}`,
          );
        })()
      : undefined,
  ].filter((filter): filter is NonNullable<typeof filter> => Boolean(filter));
  const baseQuery = db.select(memberListSelection).from(membersTable);
  const query = filters.length ? baseQuery.where(and(...filters)) : baseQuery;
  const requestedLimit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
  const rows = requestedLimit && requestedLimit > 0
    ? await query.limit(requestedLimit)
    : await query;
  let members = rows.map(serialize).map((m) => ({ ...m, computedStatus: computeStatus(m) }));
  if (req.query.search) {
    const q = (req.query.search as string).toLowerCase().trim();
    members = members.filter((m) =>
      m.name?.toLowerCase().includes(q) ||
      m.phone?.toLowerCase().includes(q) ||
      m.employeeNo?.toLowerCase().includes(q)
    );
  }
  // Keep the response contract's total equal to the number returned. The
  // database now applies the expensive filters before transferring rows.
  res.json({ members, total: members.length });
});

/* ── GET /members/groups — all linked groups (must be before /:id) ───────── */
router.get("/members/groups", async (_req: Request, res: Response) => {
  try {
    const allRows = await db.select(memberListSelection).from(membersTable);
    const allMembers = allRows.map(serialize).map((m) => ({ ...m, computedStatus: computeStatus(m) }));
    const groupIds = [...new Set(allMembers.filter((m) => m.groupId).map((m) => m.groupId as string))];
    const groups = groupIds.map((gid) => {
      const members = allMembers.filter((m) => m.groupId === gid);
      const primary = members.find((m) => m.id === gid) ?? null;
      const subMembers = members.filter((m) => m.id !== gid);
      return { groupId: gid, primary, subMembers };
    });
    res.json({ groups, total: groups.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /members/group/:groupId — members in a group (before /:id) ──────── */
router.get("/members/group/:groupId", async (req: Request, res: Response) => {
  const gid = String(req.params.groupId);
  const rows = await db.select(memberListSelection).from(membersTable).where(eq(membersTable.groupId, gid));
  const members = rows.map(serialize).map((m) => ({ ...m, computedStatus: computeStatus(m) }));
  res.json({ members, total: members.length });
});

/* ── Get single ─────────────────────────────────────────────────────────── */
router.get("/members/:id", async (req: Request, res: Response) => {
  const row = await findMember(paramStr(req.params.id));
  if (!row) return void res.status(404).json({ error: "Not found" });
  const m = serialize(row);
  res.json({ member: { ...m, computedStatus: computeStatus(m) } });
});

/* ── CSV import ─────────────────────────────────────────────────────────── */
router.post("/members/import", requireMemberManagementWrite, async (req: Request, res: Response) => {
  const incoming: Partial<Member>[] = req.body.members || [];
  const existing = await db.select({ employeeNo: membersTable.employeeNo }).from(membersTable);
  const existingNos = new Set(existing.map((r) => r.employeeNo));
  let added = 0; let skipped = 0;
  for (const m of incoming) {
    if (!m.employeeNo || existingNos.has(m.employeeNo)) { skipped++; continue; }
    await db.insert(membersTable).values({
      id: crypto.randomUUID(),
      employeeNo: m.employeeNo,
      name: m.name || "", phone: m.phone || "", email: m.email || "",
      emergencyName: m.emergencyName || "", emergencyPhone: m.emergencyPhone || "",
      packageName: m.packageName || "", startDate: m.startDate || "", endDate: m.endDate || "",
      credentialType: m.credentialType || "none", paymentMethod: m.paymentMethod || "",
      paymentAmount: String(m.paymentAmount ?? 0), paymentRef: m.paymentRef || "",
      paymentDate: m.paymentDate || "", renewalHistory: [],
    });
    existingNos.add(m.employeeNo);
    added++;
  }
  res.json({ success: true, added, skipped });
});

/* ── Renew membership ───────────────────────────────────────────────────── */
router.post("/members/:id/renew", requireMemberManagementWrite, async (req: Request, res: Response) => {
  const row = await findMember(paramStr(req.params.id));
  if (!row) return void res.status(404).json({ error: "Not found" });
  const { packageName, startDate, endDate, paymentAmount, paymentMethod, paymentRef } = req.body;
  if (!packageName || !startDate || !endDate)
    return void res.status(400).json({ error: "packageName, startDate, endDate are required" });
  const packageRows = await db.select({ packageType: packagesTable.packageType, frozen: packagesTable.frozen })
    .from(packagesTable)
    .where(eq(packagesTable.name, String(packageName)))
    .limit(1);
  if (!packageRows.length) return void res.status(400).json({ error: "Package not found" });
  if (packageRows[0].frozen) return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
  const renewAuth = req.headers.authorization;
  const renewStaff = renewAuth?.startsWith("Bearer ") ? decodeToken(renewAuth.slice(7)) : null;

  const subscriptionResult = await cancelSubscriptionBeforeRenewal(
    row,
    String(packageName),
    packageRows[0].packageType,
  );
  if (subscriptionResult.warning) {
    return void res.status(409).json({
      error: `Renewal was not applied because the existing auto-renew subscription could not be cancelled. ${subscriptionResult.warning}`,
    });
  }

  const activated = await activateMembership(row.id, {
    packageName: String(packageName),
    startDate: String(startDate),
    endDate: String(endDate),
    paymentAmount: Number(paymentAmount ?? 0),
    paymentMethod: String(paymentMethod ?? ""),
    paymentRef: String(paymentRef ?? ""),
    ...(renewStaff?.name ? { approvedBy: renewStaff.name } : {}),
    smsMessage: null,
  });
  if (!activated) return void res.status(404).json({ error: "Not found" });

  const updated = serialize(activated);

  // Fire-and-forget renewal email + receipt
  if (isEmailConfigured() && updated.email) {
    sendRenewalEmail({
      name: updated.name, email: updated.email,
      packageName: updated.packageName, endDate: updated.endDate,
    }).catch((err) => logger.warn({ err }, "Failed to send renewal email"));
    if (paymentAmount && Number(paymentAmount) > 0) {
      sendPaymentReceiptEmail({
        name: updated.name, email: updated.email, packageName: updated.packageName,
        paymentAmount: paymentAmount ?? 0, paymentMethod: paymentMethod ?? "",
        paymentRef: paymentRef ?? "", paymentDate: new Date().toISOString().slice(0, 10),
        endDate: updated.endDate,
      }).catch((err) => logger.warn({ err }, "Failed to send renewal receipt email"));
    }
  } else if (!isEmailConfigured()) {
    logger.warn("Renewal email skipped — BREVO_API_KEY not configured");
  }

  // Fire-and-forget renewal + payment receipt SMS via Arkesel
  if (isSmsConfigured() && updated.phone) {
    const expDate = updated.endDate
      ? new Date(updated.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" })
      : "—";
    // Renewal confirmation
    const renewalMsg =
      `Hi ${updated.name || "Member"}, your ${updated.packageName || "membership"} at Deffizzy Gym ` +
      `has been renewed and is valid until ${expDate}. Keep it up! 💪 - Deffizzy Gym`;
    sendSms(updated.phone, renewalMsg)
      .then((r) => { if (!r.ok) logger.warn({ arkeselError: r.error }, "Renewal SMS rejected by Arkesel"); })
      .catch((err) => logger.warn({ err }, "Failed to send renewal SMS"));
    // Payment receipt (only if a payment amount was provided)
    if (paymentAmount && Number(paymentAmount) > 0) {
      const receiptMsg =
        `Hi ${updated.name || "Member"}, payment of GHS ${Number(paymentAmount).toLocaleString("en-GH", { minimumFractionDigits: 2 })} received. ` +
        `Package: ${updated.packageName || "membership"}. Valid until: ${expDate}. ` +
        `Ref: ${String(paymentRef ?? "N/A")}. Thank you! - Deffizzy Gym`;
      sendSms(updated.phone, receiptMsg)
        .then((r) => { if (!r.ok) logger.warn({ arkeselError: r.error }, "Renewal receipt SMS rejected by Arkesel"); })
        .catch((err) => logger.warn({ err }, "Failed to send renewal receipt SMS"));
    }
  } else if (!isSmsConfigured()) {
    logger.warn("Renewal SMS skipped — ARKESEL_API_KEY not configured");
  }

  // Fire-and-forget Hikvision sync
  const hikPort = process.env.PORT ?? "8080";
  fetch(`http://localhost:${hikPort}/api/hik/members/${encodeURIComponent(row.id)}/sync-to-devices`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
  }).catch(() => {});

  res.json({ success: true, member: { ...updated, computedStatus: computeStatus(updated) } });
});

/* ── Create / upsert (JSON body, optional photoBase64) ──────────────────── */
router.post("/members", async (req: Request, res: Response) => {
  const {
    employeeNo, name, phone, email, emergencyName, emergencyPhone,
    packageName, startDate, endDate, credentialType,
    paymentMethod, paymentAmount, registrationFeeCharged, paymentRef, paymentDate, photoBase64, dateOfBirth,
  } = req.body as Record<string, string | number | undefined>;

  if (!employeeNo) return void res.status(400).json({ error: "employeeNo is required" });

  let photoUrl: string | undefined;
  if (photoBase64 && isCloudinaryConfigured()) {
    try {
      const r = await uploadToCloudinary(String(photoBase64), `member_${String(employeeNo)}`, "deffizzy-gym/members");
      if (r) photoUrl = r.url;
    } catch { /* non-fatal */ }
  }

  const existing = await db.select().from(membersTable)
    .where(eq(membersTable.employeeNo, String(employeeNo))).limit(1);

  if (existing.length) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (name !== undefined) patch.name = String(name);
    if (phone !== undefined) patch.phone = String(phone);
    if (email !== undefined) patch.email = String(email);
    if (emergencyName !== undefined) patch.emergencyName = String(emergencyName);
    if (emergencyPhone !== undefined) patch.emergencyPhone = String(emergencyPhone);
    if (packageName !== undefined) patch.packageName = String(packageName);
    if (startDate !== undefined) patch.startDate = String(startDate);
    if (endDate !== undefined) patch.endDate = String(endDate);
    if (credentialType !== undefined) patch.credentialType = String(credentialType);
    if (paymentMethod !== undefined) patch.paymentMethod = String(paymentMethod);
    if (paymentAmount !== undefined) patch.paymentAmount = String(paymentAmount);
    if (registrationFeeCharged !== undefined) patch.registrationFeeCharged = String(registrationFeeCharged);
    if (paymentRef !== undefined) patch.paymentRef = String(paymentRef);
    if (paymentDate !== undefined) patch.paymentDate = String(paymentDate);
    if (dateOfBirth !== undefined) patch.dateOfBirth = String(dateOfBirth);
    if (photoUrl) { patch.photoUrl = photoUrl; patch.hasFaceEnrolled = true; }

    // Package changes must fail closed when an attached recurring plan cannot
    // be canceled. Clearing the local code without Paystack confirmation would
    // leave the customer charged while future webhook renewals are ignored.
    const newPkg = packageName !== undefined ? String(packageName) : undefined;
    if (newPkg !== undefined && newPkg !== existing[0].packageName) {
      const subscriptionResult = await cancelSubscriptionBeforeRenewal(
        existing[0],
        newPkg,
        await packageTypeForName(newPkg),
      );
      if (subscriptionResult.warning) {
        return void res.status(409).json({
          error: `Member was not updated because the existing auto-renew subscription could not be cancelled. ${subscriptionResult.warning}`,
        });
      }
    }

    await db.update(membersTable).set(patch).where(eq(membersTable.id, existing[0].id));
    const m = serialize((await db.select().from(membersTable).where(eq(membersTable.id, existing[0].id)).limit(1))[0]);
    return void res.json({
      success: true, created: false, cloudinaryUploaded: !!photoUrl,
      member: { ...m, computedStatus: computeStatus(m) },
    });
  }

  const enrollAuth = req.headers.authorization;
  const enrollStaff = enrollAuth?.startsWith("Bearer ") ? decodeToken(enrollAuth.slice(7)) : null;

  const id = crypto.randomUUID();
  await db.insert(membersTable).values({
    id, employeeNo: String(employeeNo),
    name: String(name || ""), phone: String(phone || ""), email: String(email || ""),
    emergencyName: String(emergencyName || ""), emergencyPhone: String(emergencyPhone || ""),
    packageName: String(packageName || ""), startDate: String(startDate || ""), endDate: String(endDate || ""),
    credentialType: String(credentialType || "qr"), paymentMethod: String(paymentMethod || ""),
    paymentAmount: String(paymentAmount || 0),
    registrationFeeCharged: registrationFeeCharged !== undefined ? String(registrationFeeCharged) : undefined,
    paymentRef: String(paymentRef || ""),
    paymentDate: String(paymentDate || new Date().toISOString().slice(0, 10)),
    dateOfBirth: String(dateOfBirth || ""),
    renewalHistory: [],
    ...(enrollStaff?.name ? { enrolledBy: enrollStaff.name } : {}),
    ...(photoUrl ? { photoUrl, hasFaceEnrolled: true } : {}),
  });
  const m = serialize((await db.select().from(membersTable).where(eq(membersTable.id, id)).limit(1))[0]);

  // Fire-and-forget welcome email
  if (isEmailConfigured() && m.email) {
    sendWelcomeEmail({
      name: m.name, email: m.email, employeeNo: m.employeeNo,
      packageName: m.packageName, startDate: m.startDate, endDate: m.endDate,
    }).catch((err) => logger.warn({ err }, "Failed to send welcome email"));
    if (m.paymentAmount && Number(m.paymentAmount) > 0) {
      sendPaymentReceiptEmail({
        name: m.name, email: m.email, packageName: m.packageName,
        paymentAmount: m.paymentAmount, paymentMethod: m.paymentMethod,
        paymentRef: m.paymentRef, paymentDate: m.paymentDate, endDate: m.endDate,
      }).catch((err) => logger.warn({ err }, "Failed to send registration receipt email"));
    }
  } else if (!isEmailConfigured()) {
    logger.warn("Registration email skipped — BREVO_API_KEY not configured");
  }

  // Fire-and-forget welcome SMS via Arkesel
  if (isSmsConfigured() && m.phone) {
    const expDate = m.endDate
      ? new Date(m.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" })
      : "—";
    const welcomeMsg =
      `Welcome to Deffizzy Gym, ${m.name || "Member"}! ` +
      `Your ${m.packageName || "membership"} is active until ${expDate}. ` +
      `Member ID: ${m.employeeNo}. See you at the gym! 💪`;
    sendSms(m.phone, welcomeMsg)
      .then((r) => { if (!r.ok) logger.warn({ arkeselError: r.error }, "Welcome SMS rejected by Arkesel"); })
      .catch((err) => logger.warn({ err }, "Failed to send welcome SMS"));

    // Also send payment receipt SMS if a payment was made
    if (m.paymentAmount && Number(m.paymentAmount) > 0) {
      const expDate2 = m.endDate
        ? new Date(m.endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" })
        : "—";
      const receiptMsg =
        `Hi ${m.name || "Member"}, payment of GHS ${Number(m.paymentAmount).toLocaleString("en-GH", { minimumFractionDigits: 2 })} received. ` +
        `Package: ${m.packageName || "membership"}. Valid until: ${expDate2}. ` +
        `Ref: ${m.paymentRef || "N/A"}. Thank you! - Deffizzy Gym`;
      sendSms(m.phone, receiptMsg)
        .then((r) => { if (!r.ok) logger.warn({ arkeselError: r.error }, "Registration receipt SMS rejected by Arkesel"); })
        .catch((err) => logger.warn({ err }, "Failed to send registration receipt SMS"));
    }
  } else if (!isSmsConfigured()) {
    logger.warn("Registration SMS skipped — ARKESEL_API_KEY not configured");
  }

  res.json({ success: true, created: true, cloudinaryUploaded: !!photoUrl, member: { ...m, computedStatus: computeStatus(m) } });
});

/* ── Update ─────────────────────────────────────────────────────────────── */
router.put("/members/:id", requireMemberUpdate, async (req: Request, res: Response) => {
  const row = await findMember(paramStr(req.params.id));
  if (!row) return void res.status(404).json({ error: "Not found" });
  const allowed = ["name","phone","email","emergencyName","emergencyPhone","packageName",
    "startDate","endDate","credentialType","paymentMethod","paymentAmount","registrationFeeCharged","paymentRef",
    "paymentDate","employeeNo","dateOfBirth"] as const;
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  for (const k of allowed) {
    if (req.body[k] !== undefined) patch[k] = (k === "paymentAmount" || k === "registrationFeeCharged") ? String(req.body[k]) : req.body[k];
  }

  // Package changes must fail closed: a local code must never be cleared while
  // Paystack still owns a live recurring subscription.
  const newPkg = req.body.packageName !== undefined ? String(req.body.packageName) : undefined;
  if (newPkg !== undefined && newPkg !== row.packageName) {
    const subscriptionResult = await cancelSubscriptionBeforeRenewal(
      row,
      newPkg,
      await packageTypeForName(newPkg),
    );
    if (subscriptionResult.warning) {
      return void res.status(409).json({
        error: `Member was not updated because the existing auto-renew subscription could not be cancelled. ${subscriptionResult.warning}`,
      });
    }
  }

  await db.update(membersTable).set(patch).where(eq(membersTable.id, row.id));
  const m = serialize((await db.select().from(membersTable).where(eq(membersTable.id, row.id)).limit(1))[0]);
  res.json({ success: true, member: { ...m, computedStatus: computeStatus(m) } });
});

/* ── Bulk delete by filter ──────────────────────────────────────────────── */
router.delete("/members/bulk", requireMemberManagementWrite, async (req: Request, res: Response) => {
  try {
    const { status, package: pkg, search } = req.query as Record<string, string>;
    let members = (await db.select().from(membersTable))
      .map(serialize)
      .map((m) => ({ ...m, computedStatus: computeStatus(m) }));

    if (status === "active") members = members.filter((m) => m.computedStatus === "active");
    if (status === "expired") members = members.filter((m) => m.computedStatus === "expired");
    if (pkg && pkg !== "all") members = members.filter((m) => m.packageName === pkg);
    if (search) {
      const q = search.toLowerCase();
      members = members.filter((m) =>
        m.name.toLowerCase().includes(q) ||
        m.employeeNo.toLowerCase().includes(q) ||
        (m.phone || "").includes(q) ||
        (m.email || "").toLowerCase().includes(q)
      );
    }

    let deleted = 0;
    for (const m of members) {
      await db.delete(membersTable).where(eq(membersTable.id, m.id));
      deleted++;
    }
    res.json({ deleted });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Delete ─────────────────────────────────────────────────────────────── */
router.delete("/members/:id", requireMemberManagementWrite, async (req: Request, res: Response) => {
  const row = await findMember(paramStr(req.params.id));
  if (!row) return void res.json({ success: false });
  await db.delete(membersTable).where(eq(membersTable.id, row.id));
  res.json({ success: true });
});

/* ── GET /members/:id/transactions ─────────────────────────────────────── */
// Returns a unified, newest-first, paginated payment timeline combining the
// initial enrollment payment and every renewal entry stored in renewalHistory.
router.get("/members/:id/transactions", async (req: Request, res: Response) => {
  try {
    const row = await findMember(paramStr(req.params.id));
    if (!row) return void res.status(404).json({ error: "Not found" });
    const m = serialize(row);

    const page  = Math.max(1, parseInt((req.query.page  as string) || "1",  10));
    const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || "10", 10)));

    interface Transaction {
      id: string; type: "enrollment" | "renewal"; date: string;
      packageName: string; paymentAmount: number; paymentMethod: string; paymentRef: string;
      registrationFeeCharged?: number;
      oldEndDate?: string; newEndDate?: string;
      startDate?: string; endDate?: string;
      approvedBy?: string;
    }

    const txs: Transaction[] = [];

    // 1. Initial enrollment payment
    txs.push({
      id:          `${m.id}_enrollment`,
      type:        "enrollment",
      date:        m.paymentDate || m.createdAt,
      packageName: m.packageName,
      paymentAmount: Number(m.paymentAmount ?? 0),
      paymentMethod: m.paymentMethod,
      paymentRef:  m.paymentRef,
      registrationFeeCharged: m.registrationFeeCharged,
      startDate:   m.startDate,
      endDate:     m.endDate,
      approvedBy:  m.enrolledBy,
    });

    // 2. Renewal entries
    const history = (m.renewalHistory ?? []) as RenewalEntry[];
    history.forEach((r, i) => {
      txs.push({
        id:          `${m.id}_renewal_${i}`,
        type:        "renewal",
        date:        r.date,
        packageName: r.packageName,
        paymentAmount: Number(r.paymentAmount ?? 0),
        paymentMethod: r.paymentMethod,
        paymentRef:  r.paymentRef,
        oldEndDate:  r.oldEndDate,
        newEndDate:  r.newEndDate,
        approvedBy:  r.approvedBy,
      });
    });

    // Sort newest first
    txs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const total    = txs.length;
    const offset   = (page - 1) * limit;
    const items    = txs.slice(offset, offset + limit);
    const pages    = Math.ceil(total / limit);

    res.json({ transactions: items, total, page, limit, pages });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /members/:id/approvals (staff) ─────────────────────────────────── */
// Returns all applications whose phone matches this member's phone, newest first.
// Covers the original sign-up application plus any re-applications.
router.get("/members/:id/approvals", requireStaff, async (req: Request, res: Response) => {
  try {
    const row = await findMember(paramStr(req.params.id));
    if (!row) return void res.status(404).json({ error: "Not found" });
    const m = serialize(row);

    // Primary linkage: phone number (the mechanism used throughout applications.ts)
    const appRows = m.phone
      ? await db.select().from(applicationsTable).where(eq(applicationsTable.phone, m.phone))
      : [];

    // Sort newest-first in JS (avoids needing desc import in every environment)
    const apps = appRows
      .map((a) => ({
        id:               a.id,
        status:           a.status,
        submittedAt:      a.submittedAt instanceof Date ? a.submittedAt.toISOString() : String(a.submittedAt),
        updatedAt:        a.updatedAt instanceof Date ? a.updatedAt.toISOString() : (a.updatedAt ?? undefined),
        name:             a.name,
        phone:            a.phone,
        packagePreference: a.packagePreference,
        paymentAmount:    a.paymentAmount != null ? Number(a.paymentAmount) : undefined,
        paymentMethod:    a.paymentMethod ?? undefined,
        paymentRef:       a.paymentRef    ?? undefined,
        startDate:        a.startDate     ?? undefined,
        endDate:          a.endDate       ?? undefined,
        employeeNo:       a.employeeNo    ?? undefined,
        approvedBy:       a.approvedBy    ?? undefined,
      }))
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    res.json({ applications: apps, total: apps.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── PATCH /members/group-link — link/unlink group members (staff) ─────── */
router.patch("/members/group-link", requireStaff, async (req: Request, res: Response) => {
  try {
    const { primaryMemberId, subMemberIds, action } = req.body as {
      primaryMemberId?: string;
      subMemberIds?: string[];
      action?: "link" | "unlink";
    };

    if (!subMemberIds?.length) return void res.status(400).json({ error: "subMemberIds is required" });

    if (action === "unlink") {
      // Remove group linkage from each sub-member
      for (const sid of subMemberIds) {
        const row = await findMember(sid);
        if (!row) continue;
        await db.update(membersTable).set({ groupId: null, primaryPayerId: null, updatedAt: new Date() }).where(eq(membersTable.id, row.id));
      }
      // Check if primary payer still has any sub-members; if not, clear their own groupId
      if (primaryMemberId) {
        const remaining = await db.select({ id: membersTable.id }).from(membersTable).where(eq(membersTable.primaryPayerId, primaryMemberId));
        if (!remaining.length) {
          await db.update(membersTable).set({ groupId: null, updatedAt: new Date() }).where(eq(membersTable.id, primaryMemberId));
        }
      }
      return void res.json({ success: true, action: "unlink", unlinked: subMemberIds.length });
    }

    // Link
    if (!primaryMemberId) return void res.status(400).json({ error: "primaryMemberId is required for link action" });
    const primary = await findMember(primaryMemberId);
    if (!primary) return void res.status(404).json({ error: "Primary payer not found" });

    // Set the primary payer's own groupId to their id (so they self-identify as group owner)
    const rowsToLink: DBMember[] = [];
    for (const sid of subMemberIds) {
      const row = await findMember(sid);
      if (row) rowsToLink.push(row);
    }

    // A group shares the primary payer's membership window. This also repairs
    // older groups whose members were linked before expiry-date syncing existed.
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.update(membersTable)
        .set({ groupId: primary.id, updatedAt: now })
        .where(eq(membersTable.id, primary.id));

      for (const row of rowsToLink) {
        await tx.update(membersTable)
          .set({
            groupId: primary.id,
            primaryPayerId: primary.id,
            endDate: primary.endDate,
            updatedAt: now,
          })
          .where(eq(membersTable.id, row.id));
      }

      // Keep any existing members in this group aligned as well.
      await tx.update(membersTable)
        .set({ endDate: primary.endDate, updatedAt: now })
        .where(eq(membersTable.groupId, primary.id));
    });

    res.json({ success: true, action: "link", primaryMemberId: primary.id, linked: rowsToLink.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});


/* ── POST /members/register — multipart face photo → Cloudinary ─────────── */
const registerUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).single("photo");

router.post("/members/register", (req: Request, res: Response) => {
  (registerUpload as any)(req, res, async (err: unknown) => {
    if (err) return void res.status(400).json({ error: "File upload error", detail: String(err) });
    const {
      employeeNo, name, phone, email, emergencyName, emergencyPhone,
      packageName, startDate, endDate, credentialType, paymentMethod, paymentAmount, paymentRef, paymentDate,
    } = req.body as Record<string, string>;
    if (!employeeNo) return void res.status(400).json({ error: "employeeNo is required" });

    let photoUrl: string | undefined;
    const file = (req as any).file as { buffer: Buffer; mimetype: string } | undefined;
    if (file) {
      if (!isCloudinaryConfigured())
        return void res.status(500).json({ error: "Cloudinary not configured" });
      try {
        const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "gym_face_id", public_id: `member_${employeeNo}`, overwrite: true,
              resource_type: "image",
              transformation: [{ width: 600, height: 600, crop: "limit" }, { quality: "auto:good" }, { fetch_format: "auto" }] },
            (error, res2) => { if (error || !res2) return reject(error ?? new Error("Upload failed")); resolve(res2 as { secure_url: string }); }
          );
          stream.end(file.buffer);
        });
        photoUrl = result.secure_url;
      } catch (e) { return void res.status(500).json({ error: "Photo upload failed", detail: String(e) }); }
    }

    const existing = await db.select().from(membersTable).where(eq(membersTable.employeeNo, employeeNo)).limit(1);
    const payload = {
      name: name || "", phone: phone || "", email: email || "",
      emergencyName: emergencyName || "", emergencyPhone: emergencyPhone || "",
      packageName: packageName || "", startDate: startDate || "", endDate: endDate || "",
      credentialType: credentialType || "qr", paymentMethod: paymentMethod || "",
      paymentAmount: String(Number(paymentAmount) || 0), paymentRef: paymentRef || "",
      paymentDate: paymentDate || new Date().toISOString().slice(0, 10),
      updatedAt: new Date(),
      ...(photoUrl ? { photoUrl, hasFaceEnrolled: false } : {}),
    };

    if (existing.length) {
      await db.update(membersTable).set(payload).where(eq(membersTable.id, existing[0].id));
      const m = serialize((await db.select().from(membersTable).where(eq(membersTable.id, existing[0].id)).limit(1))[0]);
      return void res.json({ success: true, created: false, cloudinaryUploaded: !!photoUrl, photoUrl, member: { ...m, computedStatus: computeStatus(m) } });
    }
    const id = crypto.randomUUID();
    await db.insert(membersTable).values({ id, employeeNo, renewalHistory: [], ...payload });
    const m = serialize((await db.select().from(membersTable).where(eq(membersTable.id, id)).limit(1))[0]);
    res.json({ success: true, created: true, cloudinaryUploaded: !!photoUrl, photoUrl, member: { ...m, computedStatus: computeStatus(m) } });
  });
});

export default router;
