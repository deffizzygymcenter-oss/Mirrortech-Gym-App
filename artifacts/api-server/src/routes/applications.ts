import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db, applicationsTable, membersTable, packagesTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { sendSms, isSmsConfigured } from "../lib/sms.js";
import { sendApprovalEmail, sendRenewalEmail, sendPaymentReceiptEmail, isEmailConfigured } from "../lib/email.js";
import { uploadToCloudinary } from "../lib/cloudinary.js";
import { logger } from "../lib/logger.js";
import { loadSettings } from "./settings.js";
import { activateMembership } from "../lib/membership-activation.js";

/** Normalise a Ghanaian phone to E.164-ish (strip leading 0, prepend 233). */
function normalisePhone(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  const variants: string[] = [digits];
  if (digits.startsWith("0") && digits.length === 10) variants.push("233" + digits.slice(1));
  if (digits.startsWith("233")) variants.push("0" + digits.slice(3));
  return [...new Set(variants)];
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TERMS_IMAGE_PATH = path.resolve(__dirname, "../public", "terms-and-conditions.png");

function readTermsImage(): Buffer | null {
  try {
    return fs.readFileSync(TERMS_IMAGE_PATH);
  } catch {
    return null;
  }
}

export interface Application {
  id: string; status: "pending" | "approved" | "declined";
  submittedAt: string; updatedAt?: string;
  name: string; phone: string; email: string;
  packagePreference: string; preferredStartDate: string;
  emergencyName: string; emergencyPhone: string;
  emergencyRelationship?: string;
  medicalConditions?: string; currentMedication?: string; allergies?: string;
  bloodPressureHistory?: string; heartCondition?: string;
  doctorName?: string; doctorPhone?: string;
  fitnessGoals?: string[]; preferredWorkoutTime?: string;
  facePhotoUrl?: string; termsAcceptedAt?: string; termsSignatureName?: string; termsPdfUrl?: string;
  employeeNo?: string; credentialType?: string;
  startDate?: string; endDate?: string;
  paymentMethod?: string; paymentAmount?: number; paymentRef?: string;
  registrationFeeCharged?: number;
  // Group / family membership
  primaryPayerRole?: string;   // 'primary' | 'sub-member'
  primaryPayerRef?: string;    // phone or name of the primary payer (entered by sub-member)
  // Self-service renewal requests
  renewalMemberId?: string;    // set → this is a renewal request for an existing member
}

type DBApp = typeof applicationsTable.$inferSelect;

function serialize(row: DBApp): Application {
  return {
    id: row.id, status: row.status,
    submittedAt: row.submittedAt instanceof Date ? row.submittedAt.toISOString() : String(row.submittedAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : (row.updatedAt ?? undefined),
    name: row.name, phone: row.phone, email: row.email,
    packagePreference: row.packagePreference, preferredStartDate: row.preferredStartDate,
    emergencyName: row.emergencyName, emergencyPhone: row.emergencyPhone,
    emergencyRelationship: row.emergencyRelationship,
    medicalConditions: row.medicalConditions, currentMedication: row.currentMedication,
    allergies: row.allergies, bloodPressureHistory: row.bloodPressureHistory,
    heartCondition: row.heartCondition, doctorName: row.doctorName, doctorPhone: row.doctorPhone,
    fitnessGoals: row.fitnessGoals, preferredWorkoutTime: row.preferredWorkoutTime,
    facePhotoUrl: row.facePhotoUrl ?? undefined,
    termsAcceptedAt: row.termsAcceptedAt instanceof Date ? row.termsAcceptedAt.toISOString() : (row.termsAcceptedAt ?? undefined),
    termsSignatureName: row.termsSignatureName, termsPdfUrl: row.termsPdfUrl ?? undefined,
    employeeNo: row.employeeNo ?? undefined, credentialType: row.credentialType ?? undefined,
    startDate: row.startDate ?? undefined, endDate: row.endDate ?? undefined,
    paymentMethod: row.paymentMethod ?? undefined,
    paymentAmount: row.paymentAmount != null ? Number(row.paymentAmount) : undefined,
    paymentRef: row.paymentRef ?? undefined,
    registrationFeeCharged: row.registrationFeeCharged != null ? Number(row.registrationFeeCharged) : undefined,
    primaryPayerRole: row.primaryPayerRole ?? undefined,
    primaryPayerRef: row.primaryPayerRef ?? undefined,
    renewalMemberId: row.renewalMemberId ?? undefined,
  };
}

const PACKAGE_MONTHS: Record<string, number> = {
  "Monthly Basic": 1, "Monthly Premium": 1, "Quarterly": 3, "Annual": 12,
};

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function generateMemberNo(maxNo: number): string {
  return `MBR${String(maxNo + 1).padStart(4, "0")}`;
}

export function calculateNewMemberRegistrationFee(configuredFee: number, packageType?: string): number {
  return packageType === "walkin" ? 0 : configuredFee;
}

function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  const role = payload.role.toLowerCase().replace(/[\s_-]/g, "");
  if (!["admin", "manager", "frontdesk", "cashier"].includes(role)) {
    res.status(403).json({ error: "Staff access required" });
    return;
  }
  next();
}

const router: IRouter = Router();

/* ── GET /member-lookup (public) — safe info for self-service renewal ─────── */
router.get("/member-lookup", async (req: Request, res: Response) => {
  const raw = String(req.query.phone ?? "").trim();
  if (!raw) return void res.status(400).json({ error: "phone is required" });
  const variants = normalisePhone(raw);
  // Try each phone variant
  let row: (typeof membersTable.$inferSelect) | undefined;
  for (const v of variants) {
    const rows = await db.select().from(membersTable).where(eq(membersTable.phone, v)).limit(1);
    if (rows.length) { row = rows[0]; break; }
  }
  if (!row) return void res.json({ found: false });
  const status = row.endDate && new Date(row.endDate) >= new Date() ? "active" : "expired";
  const groupRows = row.groupId
    ? await db.select({
        id: membersTable.id, name: membersTable.name, employeeNo: membersTable.employeeNo,
        packageName: membersTable.packageName,
      }).from(membersTable).where(eq(membersTable.groupId, row.groupId))
    : [];
  const groupPrimary = row.groupId
    ? groupRows.find((member) => member.id === row.groupId)
    : undefined;
  res.json({
    found: true,
    member: {
      id: row.id,
      name: row.name,
      employeeNo: row.employeeNo,
      packageName: row.packageName,
      endDate: row.endDate,
      status,
      groupId: row.groupId ?? null,
      primaryPayerId: row.primaryPayerId ?? null,
      groupMemberCount: groupRows.length || undefined,
      groupPrimaryName: groupPrimary?.name ?? undefined,
      groupPackageName: groupPrimary?.packageName ?? undefined,
    },
  });
});

/* ── POST /renewal-requests (public) — member self-service renewal request ── */
router.post("/renewal-requests", async (req: Request, res: Response) => {
  const { memberId, packagePreference } = req.body as { memberId?: string; packagePreference?: string };
  if (!memberId || !packagePreference)
    return void res.status(400).json({ error: "memberId and packagePreference are required" });

  const memberRows = await db.select().from(membersTable).where(eq(membersTable.id, memberId)).limit(1);
  if (!memberRows.length) return void res.status(404).json({ error: "Member not found" });
  const m = memberRows[0];
  const packageRows = await db.select({ packageType: packagesTable.packageType, frozen: packagesTable.frozen })
    .from(packagesTable)
    .where(eq(packagesTable.name, packagePreference.trim()))
    .limit(1);
  if (!packageRows.length) return void res.status(400).json({ error: "Package not found" });
  if (packageRows[0].frozen) {
    return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
  }

  const id = crypto.randomUUID();
  await db.insert(applicationsTable).values({
    id,
    name: m.name,
    phone: m.phone,
    email: m.email ?? "",
    packagePreference: packagePreference.trim(),
    preferredStartDate: "",
    emergencyName: "", emergencyPhone: "", emergencyRelationship: "",
    medicalConditions: "", currentMedication: "", allergies: "",
    bloodPressureHistory: "", heartCondition: "",
    doctorName: "", doctorPhone: "",
    fitnessGoals: [], preferredWorkoutTime: "",
    termsAcceptedAt: new Date(),
    termsSignatureName: m.name,
    renewalMemberId: memberId,
  });

  logger.info({ memberId, packagePreference, appId: id }, "Self-service renewal request submitted");
  res.json({ success: true, requestId: id });
});

/* ── POST /applications (public) ─────────────────────────────────────────── */
router.post("/applications", async (req: Request, res: Response) => {
  const {
    name, phone, email, packagePreference, preferredStartDate, emergencyName, emergencyPhone,
    emergencyRelationship, medicalConditions, currentMedication, allergies, bloodPressureHistory,
    heartCondition, doctorName, doctorPhone, fitnessGoals, preferredWorkoutTime,
    termsSignatureName, primaryPayerRole, primaryPayerRef,
  } = req.body as Partial<Application>;
  const facePhoto = (req.body as { facePhoto?: string }).facePhoto;

  if (!name || !phone)
    return void res.status(400).json({ error: "name and phone are required" });
  if (!termsSignatureName || termsSignatureName.trim().length < 2)
    return void res.status(400).json({ error: "Terms & Conditions must be signed with a full name" });
  const requestedPackageName = (packagePreference ?? "").trim();
  if (requestedPackageName) {
    const requestedPackage = await db.select({ id: packagesTable.id, frozen: packagesTable.frozen })
      .from(packagesTable).where(eq(packagesTable.name, requestedPackageName)).limit(1);
    if (!requestedPackage.length) return void res.status(400).json({ error: "Package not found" });
    if (requestedPackage[0].frozen) {
      return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
    }
  }

  const id = crypto.randomUUID();
  const termsAcceptedAt = new Date();

  let facePhotoUrl: string | undefined;
  if (facePhoto) {
    try {
      const uploaded = await uploadToCloudinary(facePhoto, `applications/${id}`, "deffizzy-gym/applications");
      if (uploaded) facePhotoUrl = uploaded.url;
    } catch (err) {
      req.log.warn({ err }, "Failed to upload application face photo");
    }
  }

  const trimmed = {
    name: name.trim(), phone: phone.trim(), email: (email ?? "").trim(),
    packagePreference: (packagePreference ?? "").trim(),
    emergencyName: (emergencyName ?? "").trim(), emergencyPhone: (emergencyPhone ?? "").trim(),
    emergencyRelationship: (emergencyRelationship ?? "").trim(),
    medicalConditions: (medicalConditions ?? "").trim(), currentMedication: (currentMedication ?? "").trim(),
    allergies: (allergies ?? "").trim(), bloodPressureHistory: (bloodPressureHistory ?? "").trim(),
    heartCondition: (heartCondition ?? "").trim(), doctorName: (doctorName ?? "").trim(),
    doctorPhone: (doctorPhone ?? "").trim(), fitnessGoals: fitnessGoals ?? [],
    preferredWorkoutTime: (preferredWorkoutTime ?? "").trim(),
    termsSignatureName: termsSignatureName.trim(),
  };

  await db.insert(applicationsTable).values({
    id, name: trimmed.name, phone: trimmed.phone,
    email: trimmed.email, packagePreference: trimmed.packagePreference,
    preferredStartDate: (preferredStartDate ?? "").trim(),
    emergencyName: trimmed.emergencyName, emergencyPhone: trimmed.emergencyPhone,
    emergencyRelationship: trimmed.emergencyRelationship,
    medicalConditions: trimmed.medicalConditions, currentMedication: trimmed.currentMedication,
    allergies: trimmed.allergies, bloodPressureHistory: trimmed.bloodPressureHistory,
    heartCondition: trimmed.heartCondition, doctorName: trimmed.doctorName, doctorPhone: trimmed.doctorPhone,
    fitnessGoals: trimmed.fitnessGoals, preferredWorkoutTime: trimmed.preferredWorkoutTime,
    facePhotoUrl, termsAcceptedAt, termsSignatureName: trimmed.termsSignatureName,
    primaryPayerRole: (primaryPayerRole ?? "").trim() || null,
    primaryPayerRef: (primaryPayerRef ?? "").trim() || null,
  });
  const row = (await db.select().from(applicationsTable).where(eq(applicationsTable.id, id)).limit(1))[0];

  // Do not echo medical, emergency, biometric, payment, or contact data to the
  // unauthenticated applicant. Staff can retrieve the complete record through
  // the authenticated GET /applications endpoint.
  res.status(201).json({
    success: true,
    application: { id, status: row.status, submittedAt: row.submittedAt },
  });
});

/* ── GET /applications/next-member-no (staff) ────────────────────────────── */
router.get("/applications/next-member-no", requireStaff, async (_req: Request, res: Response) => {
  const rows = await db.select({ employeeNo: membersTable.employeeNo }).from(membersTable);
  const nums = rows.map((r) => parseInt(r.employeeNo.replace(/\D/g, ""), 10)).filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;
  res.json({ employeeNo: generateMemberNo(max) });
});

/* ── GET /applications (staff) ───────────────────────────────────────────── */
router.get("/applications", requireStaff, async (req: Request, res: Response) => {
  const status = req.query.status as string | undefined;
  const listSelection = {
    id: applicationsTable.id,
    status: applicationsTable.status,
    submittedAt: applicationsTable.submittedAt,
    name: applicationsTable.name,
    phone: applicationsTable.phone,
    email: applicationsTable.email,
    packagePreference: applicationsTable.packagePreference,
    preferredStartDate: applicationsTable.preferredStartDate,
    emergencyName: applicationsTable.emergencyName,
    emergencyPhone: applicationsTable.emergencyPhone,
    facePhotoUrl: applicationsTable.facePhotoUrl,
    primaryPayerRole: applicationsTable.primaryPayerRole,
    primaryPayerRef: applicationsTable.primaryPayerRef,
    renewalMemberId: applicationsTable.renewalMemberId,
  } as const;
  const rows = status
    ? await db.select(listSelection).from(applicationsTable)
      .where(eq(applicationsTable.status, status as Application["status"]))
    : await db.select(listSelection).from(applicationsTable);
  const applications = rows.map((row) => ({
    ...row,
    submittedAt: row.submittedAt instanceof Date ? row.submittedAt.toISOString() : String(row.submittedAt),
    facePhotoUrl: row.facePhotoUrl ?? undefined,
  }));
  res.json({ applications, total: applications.length });
});

/* ── POST /applications/:id/approve (staff) ──────────────────────────────── */
router.post("/applications/:id/approve", requireStaff, async (req: Request, res: Response) => {
  try {
    const appRows = await db.select().from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1);
    if (!appRows.length) return void res.status(404).json({ error: "Application not found" });
    const app = serialize(appRows[0]);

    const memberRows = await db.select({ employeeNo: membersTable.employeeNo }).from(membersTable);
    const nums = memberRows.map((r) => parseInt(r.employeeNo.replace(/\D/g, ""), 10)).filter(Boolean);
    const max = nums.length ? Math.max(...nums) : 0;

    const {
      employeeNo: reqEmployeeNo, credentialType, startDate, endDate: reqEndDate,
      paymentMethod, paymentAmount, paymentRef,
      primaryMemberId,  // optional: the existing member ID to link as primary payer
      packageName: overridePackageName, // optional: staff can override the applicant's chosen package
    } = req.body as Partial<Application> & { primaryMemberId?: string; packageName?: string };

    const resolvedPackageName = overridePackageName?.trim() || app.packagePreference;
    const selectedPackageRows = await db.select({ id: packagesTable.id, frozen: packagesTable.frozen })
      .from(packagesTable).where(eq(packagesTable.name, resolvedPackageName)).limit(1);
    if (!selectedPackageRows.length) return void res.status(400).json({ error: "Package not found" });
    if (selectedPackageRows[0].frozen) {
      return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
    }
    const start = startDate || app.preferredStartDate || new Date().toISOString().slice(0, 10);
    const months = PACKAGE_MONTHS[resolvedPackageName] ?? 1;
    const endDate = reqEndDate || addMonths(start, months);
    let effectiveEndDate = endDate;

    const approveAuth = req.headers.authorization!;
    const approveStaff = decodeToken(approveAuth.slice(7));
    const pmLabel = (paymentMethod || "cash").charAt(0).toUpperCase() + (paymentMethod || "cash").slice(1);

    /* ── RENEWAL PATH: update existing member ────────────────────────────── */
    if (app.renewalMemberId) {
      const existingRows = await db.select().from(membersTable)
        .where(eq(membersTable.id, app.renewalMemberId)).limit(1);
      if (!existingRows.length)
        return void res.status(404).json({ error: "Member not found for renewal" });

      const existing = existingRows[0];
      const renewalPackageRows = await db.select({ packageType: packagesTable.packageType, frozen: packagesTable.frozen })
        .from(packagesTable)
        .where(eq(packagesTable.name, resolvedPackageName))
        .limit(1);
      if (!renewalPackageRows.length) {
        return void res.status(400).json({ error: "Package not found" });
      }
      if (renewalPackageRows[0].frozen) {
        return void res.status(409).json({ error: "This package is currently pending and cannot be selected" });
      }

      const activated = await activateMembership(app.renewalMemberId, {
        packageName: resolvedPackageName,
        startDate: start,
        endDate,
        paymentAmount: Number(paymentAmount ?? 0),
        paymentMethod: paymentMethod ?? "cash",
        paymentRef: paymentRef ?? "",
        ...(approveStaff?.name ? { approvedBy: approveStaff.name } : {}),
        smsMessage: null,
      });
      if (!activated) return void res.status(404).json({ error: "Member not found for renewal" });

      await db.update(applicationsTable).set({
        status: "approved", updatedAt: new Date(),
        startDate: start, endDate,
        paymentMethod: paymentMethod ?? "cash",
        paymentAmount: String(paymentAmount ?? 0), paymentRef: paymentRef ?? "",
        ...(approveStaff?.name ? { approvedBy: approveStaff.name } : {}),
      }).where(eq(applicationsTable.id, String(req.params.id)));

      const updated = activated;

      // Notifications — same as /members/:id/renew
      let emailOk: boolean | undefined; let emailError: string | undefined;
      let smsOk: boolean | undefined; let smsError: string | undefined;
      if (isEmailConfigured() && updated.email) {
        sendRenewalEmail({ name: updated.name, email: updated.email, packageName: resolvedPackageName, endDate })
          .catch((e) => logger.warn({ err: e }, "Renewal email failed"));
        if (paymentAmount && Number(paymentAmount) > 0) {
          sendPaymentReceiptEmail({
            name: updated.name, email: updated.email, packageName: resolvedPackageName,
            paymentAmount: Number(paymentAmount), paymentMethod: paymentMethod ?? "cash",
            paymentRef: paymentRef ?? "", paymentDate: new Date().toISOString().slice(0, 10), endDate,
          }).catch((e) => logger.warn({ err: e }, "Payment receipt email failed"));
        }
        emailOk = true;
      }
      if (isSmsConfigured() && updated.phone) {
        const expDate = endDate ? new Date(endDate).toLocaleDateString("en-GH", { year: "numeric", month: "long", day: "numeric" }) : "—";
        const renewMsg = `Hi ${updated.name}, your ${resolvedPackageName} at Deffizzy Gym has been renewed and is valid until ${expDate}. Payment: GHS ${Number(paymentAmount ?? 0).toLocaleString("en-GH", { minimumFractionDigits: 2 })} (${pmLabel}). Keep it up! - Deffizzy Gym`;
        const smsResult = await sendSms(updated.phone, renewMsg);
        smsOk = smsResult.ok; smsError = smsResult.error;
      }

      logger.info({ memberId: app.renewalMemberId, packageName: resolvedPackageName }, "Renewal request approved");
      return void res.json({
        success: true,
        renewedMember: true,
        member: {
          id: updated.id, employeeNo: updated.employeeNo, name: updated.name,
          phone: updated.phone, email: updated.email,
          packageName: resolvedPackageName, startDate: start, endDate,
          credentialType: updated.credentialType,
        },
        notifications: { emailOk, emailError, smsOk, smsError },
      });
    }

    /* ── NEW MEMBER PATH ─────────────────────────────────────────────────── */
    const employeeNo = reqEmployeeNo || generateMemberNo(max);
    const [settings, packageRows] = await Promise.all([
      loadSettings(),
      db.select({ packageType: packagesTable.packageType })
        .from(packagesTable)
        .where(eq(packagesTable.name, resolvedPackageName))
        .limit(1),
    ]);
    // Registration fees are server-owned: they are applied once when a new
    // member is created and never during the renewal branch above.
    const registrationFeeCharged = calculateNewMemberRegistrationFee(
      settings.registrationFee,
      packageRows[0]?.packageType,
    );

    // Resolve group linkage
    let groupId: string | null = null;
    let primaryPayerId: string | null = null;
    let autoLinkedPayerName: string | null = null;

    if (primaryMemberId) {
      // Staff explicitly picked the primary payer in the dialog
      groupId = primaryMemberId;
      primaryPayerId = primaryMemberId;
      const payerRows = await db.select().from(membersTable)
        .where(eq(membersTable.id, primaryMemberId)).limit(1);
      if (payerRows.length) {
        effectiveEndDate = payerRows[0].endDate;
        await db.update(membersTable)
          .set({ groupId: primaryMemberId, updatedAt: new Date() })
          .where(eq(membersTable.id, primaryMemberId));
        autoLinkedPayerName = payerRows[0].name ?? null;
      }
    } else if ((app.primaryPayerRole === "sub" || app.primaryPayerRole === "sub-member") && app.primaryPayerRef) {
      // Auto-resolve: look up primary payer by the phone the applicant entered at registration
      const payerRows = await db.select().from(membersTable)
        .where(eq(membersTable.phone, app.primaryPayerRef.trim()))
        .limit(1);
      if (payerRows.length) {
        groupId = payerRows[0].id;
        primaryPayerId = payerRows[0].id;
        effectiveEndDate = payerRows[0].endDate;
        // Ensure the primary payer also has their groupId set (makes them visible as a group leader)
        await db.update(membersTable)
          .set({ groupId: payerRows[0].id, updatedAt: new Date() })
          .where(eq(membersTable.id, payerRows[0].id));
        autoLinkedPayerName = payerRows[0].name;
      }
    }

    const memberId = crypto.randomUUID();
    await db.insert(membersTable).values({
      id: memberId, employeeNo, name: app.name, phone: app.phone, email: app.email,
      emergencyName: app.emergencyName, emergencyPhone: app.emergencyPhone,
      packageName: resolvedPackageName, startDate: start, endDate: effectiveEndDate,
      credentialType: credentialType || "qr",
      paymentMethod: paymentMethod || "cash", paymentAmount: String(paymentAmount ?? 0),
      registrationFeeCharged: String(registrationFeeCharged),
      paymentRef: paymentRef || "", paymentDate: new Date().toISOString().slice(0, 10),
      dateOfBirth: "",
      renewalHistory: [],
      groupId,
      primaryPayerId,
      ...(app.facePhotoUrl ? { photoUrl: app.facePhotoUrl, hasFaceEnrolled: false } : {}),
    });

    await db.update(applicationsTable).set({
      status: "approved", updatedAt: new Date(),
      employeeNo, credentialType: credentialType || "qr",
      startDate: start, endDate: effectiveEndDate,
      paymentMethod: paymentMethod || "cash",
      paymentAmount: String(paymentAmount ?? 0), paymentRef: paymentRef || "",
      registrationFeeCharged: String(registrationFeeCharged),
      ...(approveStaff?.name ? { approvedBy: approveStaff.name } : {}),
    }).where(eq(applicationsTable.id, String(req.params.id)));

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    if (app.email && isEmailConfigured()) {
      try {
        await sendApprovalEmail({
          name: app.name, email: app.email, employeeNo,
          packageName: resolvedPackageName, startDate: start, endDate: effectiveEndDate,
        });
        emailOk = true;
        logger.info({ email: app.email }, "Approval email sent");
      } catch (err) {
        emailError = (err as Error).message;
        logger.warn({ err }, "Failed to send approval email");
      }
    } else if (!app.email) {
      logger.warn({ appId: req.params.id }, "Approval email skipped — no email on application");
    } else if (!isEmailConfigured()) {
      logger.warn("Approval email skipped — BREVO_API_KEY not configured");
    }

    // Awaited approval SMS via Arkesel — await so result is visible in response & logs
    let smsOk: boolean | undefined;
    let smsError: string | undefined;
    if (app.phone && isSmsConfigured()) {
      const smsText =
        `Welcome to Deffizzy Gym, ${app.name}! ` +
        `Member No: ${employeeNo}. ` +
        `Package: ${resolvedPackageName} valid ${start} to ${effectiveEndDate}. ` +
        `Payment: GHS ${Number(paymentAmount ?? 0).toLocaleString("en-GH", { minimumFractionDigits: 2 })} (${pmLabel}). ` +
        `Please visit the front desk to register your face for access. Welcome aboard!`;
      const smsResult = await sendSms(app.phone, smsText);
      smsOk = smsResult.ok;
      smsError = smsResult.error;
      if (!smsResult.ok) logger.warn({ arkeselError: smsResult.error }, "Approval SMS rejected by Arkesel");
      else logger.info({ messageId: smsResult.messageId }, "Approval SMS sent");
    } else if (!app.phone) {
      logger.warn("Approval SMS skipped — no phone on application");
    }

    // If applicant registered as Primary Payer, tag them as a group leader using their own member ID
    if (app.primaryPayerRole === "primary" && !groupId) {
      await db.update(membersTable)
        .set({ groupId: memberId, updatedAt: new Date() })
        .where(eq(membersTable.id, memberId));
    }

    const updatedApp = serialize((await db.select().from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1))[0]);
    const member = (await db.select().from(membersTable).where(eq(membersTable.id, memberId)).limit(1))[0];
    res.json({ success: true, application: updatedApp, member, autoLinkedPayerName, notifications: { smsOk, smsError, emailOk, emailError } });
  } catch (err) {
    const e = err as Error & { cause?: Error };
    const detail = e.cause?.message ?? e.message ?? "Internal server error";
    logger.error({ err, detail }, "Approval failed");
    res.status(500).json({ error: "Approval failed. Please try again." });
  }
});

/* ── DELETE /applications/:id (decline) ─────────────────────────────────── */
router.delete("/applications/:id", requireStaff, async (req: Request, res: Response) => {
  const rows = await db.select({ id: applicationsTable.id }).from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Not found" });
  await db.update(applicationsTable).set({ status: "declined", updatedAt: new Date() }).where(eq(applicationsTable.id, String(req.params.id)));
  res.json({ success: true });
});

export default router;
