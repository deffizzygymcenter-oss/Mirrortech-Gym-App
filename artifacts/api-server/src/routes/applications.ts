import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db, applicationsTable, membersTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { sendSms, isSmsConfigured } from "../lib/sms.js";
import { sendApprovalEmail, isEmailConfigured } from "../lib/email.js";
import { uploadToCloudinary } from "../lib/cloudinary.js";
import { logger } from "../lib/logger.js";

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

function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  next();
}

const router: IRouter = Router();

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

  res.json({ success: true, application: serialize(row) });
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
  const rows = await db.select().from(applicationsTable);
  const apps = rows.map(serialize);
  const status = req.query.status as string | undefined;
  const filtered = status ? apps.filter((a) => a.status === status) : apps;
  res.json({ applications: filtered, total: filtered.length });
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
      paymentMethod, paymentAmount, paymentRef, registrationFeeCharged,
      primaryMemberId,  // optional: the existing member ID to link as primary payer
      packageName: overridePackageName, // optional: staff can override the applicant's chosen package
    } = req.body as Partial<Application> & { primaryMemberId?: string; packageName?: string };

    const resolvedPackageName = overridePackageName?.trim() || app.packagePreference;
    const employeeNo = reqEmployeeNo || generateMemberNo(max);
    const start = startDate || app.preferredStartDate || new Date().toISOString().slice(0, 10);
    const months = PACKAGE_MONTHS[resolvedPackageName] ?? 1;
    const endDate = reqEndDate || addMonths(start, months);

    // Resolve group linkage
    let groupId: string | null = null;
    let primaryPayerId: string | null = null;
    let autoLinkedPayerName: string | null = null;

    if (primaryMemberId) {
      // Staff explicitly picked the primary payer in the dialog
      groupId = primaryMemberId;
      primaryPayerId = primaryMemberId;
      await db.update(membersTable)
        .set({ groupId: primaryMemberId, updatedAt: new Date() })
        .where(eq(membersTable.id, primaryMemberId));
      const payerRow = await db.select({ name: membersTable.name }).from(membersTable)
        .where(eq(membersTable.id, primaryMemberId)).limit(1);
      autoLinkedPayerName = payerRow[0]?.name ?? null;
    } else if ((app.primaryPayerRole === "sub" || app.primaryPayerRole === "sub-member") && app.primaryPayerRef) {
      // Auto-resolve: look up primary payer by the phone the applicant entered at registration
      const payerRows = await db.select().from(membersTable)
        .where(eq(membersTable.phone, app.primaryPayerRef.trim()))
        .limit(1);
      if (payerRows.length) {
        groupId = payerRows[0].id;
        primaryPayerId = payerRows[0].id;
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
      packageName: resolvedPackageName, startDate: start, endDate,
      credentialType: credentialType || "qr",
      paymentMethod: paymentMethod || "cash", paymentAmount: String(paymentAmount ?? 0),
      registrationFeeCharged: registrationFeeCharged != null ? String(registrationFeeCharged) : undefined,
      paymentRef: paymentRef || "", paymentDate: new Date().toISOString().slice(0, 10),
      dateOfBirth: "",
      renewalHistory: [],
      groupId,
      primaryPayerId,
      ...(app.facePhotoUrl ? { photoUrl: app.facePhotoUrl, hasFaceEnrolled: false } : {}),
    });

    const approveAuth = req.headers.authorization!;
    const approveStaff = decodeToken(approveAuth.slice(7));

    await db.update(applicationsTable).set({
      status: "approved", updatedAt: new Date(),
      employeeNo, credentialType: credentialType || "qr",
      startDate: start, endDate,
      paymentMethod: paymentMethod || "cash",
      paymentAmount: String(paymentAmount ?? 0), paymentRef: paymentRef || "",
      registrationFeeCharged: registrationFeeCharged != null ? String(registrationFeeCharged) : undefined,
      ...(approveStaff?.name ? { approvedBy: approveStaff.name } : {}),
    }).where(eq(applicationsTable.id, String(req.params.id)));

    const pmLabel = (paymentMethod || "cash").charAt(0).toUpperCase() + (paymentMethod || "cash").slice(1);
    const welcomeText = `🎉 Welcome to Deffizzy Gym, ${app.name}!\n\nYour membership has been approved.\nMember No: ${employeeNo}\nPackage: ${resolvedPackageName}\nValid: ${start} → ${endDate}\nPayment: GH₵${paymentAmount ?? 0} (${pmLabel})\n\nPlease visit the front desk to collect your access credential.\n\nAttached are the Deffizzy Gym Rules & Regulations — please read them carefully.\n\n💪 Deffizzy Gym & Fitness Center`;

    const termsBuffer = readTermsImage();

    let emailOk: boolean | undefined;
    let emailError: string | undefined;
    if (app.email && isEmailConfigured()) {
      try {
        await sendApprovalEmail({
          name: app.name, email: app.email, employeeNo,
          packageName: resolvedPackageName, startDate: start, endDate,
          termsImageBuffer: termsBuffer,
        });
        emailOk = true;
      } catch (err) {
        emailError = (err as Error).message;
        logger.warn({ err }, "Failed to send approval email");
      }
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
        `Package: ${resolvedPackageName} valid ${start} to ${endDate}. ` +
        `Payment: GHS ${Number(paymentAmount ?? 0).toLocaleString("en-GH", { minimumFractionDigits: 2 })} (${pmLabel}). ` +
        `Visit the front desk to collect your access card. Welcome aboard!`;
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
    res.status(500).json({ error: detail });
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
