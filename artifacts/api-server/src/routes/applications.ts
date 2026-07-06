import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { db, applicationsTable, membersTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { sendWhatsApp, sendWhatsAppDocument } from "../lib/whatsapp.js";
import { sendTermsAcceptedEmail } from "../lib/email.js";
import { uploadToCloudinary, uploadRawToCloudinary } from "../lib/cloudinary.js";
import { generateTermsPdf } from "../lib/terms-pdf.js";
import { logger } from "../lib/logger.js";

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
    termsSignatureName,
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
      const uploaded = await uploadToCloudinary(facePhoto, `applications/${id}`, "ishield-gym/applications");
      if (uploaded) facePhotoUrl = uploaded.url;
    } catch (err) {
      req.log.warn({ err }, "Failed to upload application face photo");
    }
  }

  const pdfData = {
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
    termsAcceptedAt: termsAcceptedAt.toLocaleString("en-GH", { dateStyle: "long", timeStyle: "short" }),
  };

  let pdfBuffer: Buffer | null = null;
  let termsPdfUrl: string | undefined;
  try {
    pdfBuffer = await generateTermsPdf(pdfData);
    const uploaded = await uploadRawToCloudinary(pdfBuffer, `terms-${id}`);
    if (uploaded) termsPdfUrl = uploaded.url;
  } catch (err) {
    req.log.warn({ err }, "Failed to generate/upload terms PDF");
  }

  await db.insert(applicationsTable).values({
    id, name: pdfData.name, phone: pdfData.phone,
    email: pdfData.email, packagePreference: pdfData.packagePreference,
    preferredStartDate: (preferredStartDate ?? "").trim(),
    emergencyName: pdfData.emergencyName, emergencyPhone: pdfData.emergencyPhone,
    emergencyRelationship: pdfData.emergencyRelationship,
    medicalConditions: pdfData.medicalConditions, currentMedication: pdfData.currentMedication,
    allergies: pdfData.allergies, bloodPressureHistory: pdfData.bloodPressureHistory,
    heartCondition: pdfData.heartCondition, doctorName: pdfData.doctorName, doctorPhone: pdfData.doctorPhone,
    fitnessGoals: pdfData.fitnessGoals, preferredWorkoutTime: pdfData.preferredWorkoutTime,
    facePhotoUrl, termsAcceptedAt, termsSignatureName: pdfData.termsSignatureName, termsPdfUrl,
  });
  const row = (await db.select().from(applicationsTable).where(eq(applicationsTable.id, id)).limit(1))[0];

  if (pdfBuffer && pdfData.email) {
    sendTermsAcceptedEmail({ name: pdfData.name, email: pdfData.email, pdfBuffer })
      .catch((err) => logger.warn({ err }, "Failed to email terms PDF"));
  }
  if (termsPdfUrl && pdfData.phone) {
    sendWhatsAppDocument(
      pdfData.phone,
      `🎉 Thanks for registering with iSHIELD Gym, ${pdfData.name}! Attached is a copy of the Terms & Conditions you agreed to. Our front desk will be in touch shortly.`,
      termsPdfUrl,
      "iSHIELD-Gym-Terms-and-Conditions.pdf"
    ).catch((err) => logger.warn({ err }, "Failed to WhatsApp terms PDF"));
  }

  res.json({ success: true, application: serialize(row), termsPdfUrl });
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
  const appRows = await db.select().from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1);
  if (!appRows.length) return void res.status(404).json({ error: "Application not found" });
  const app = serialize(appRows[0]);

  const memberRows = await db.select({ employeeNo: membersTable.employeeNo }).from(membersTable);
  const nums = memberRows.map((r) => parseInt(r.employeeNo.replace(/\D/g, ""), 10)).filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;

  const {
    employeeNo: reqEmployeeNo, credentialType, startDate, endDate: reqEndDate,
    paymentMethod, paymentAmount, paymentRef, registrationFeeCharged,
  } = req.body as Partial<Application>;

  const employeeNo = reqEmployeeNo || generateMemberNo(max);
  const start = startDate || app.preferredStartDate || new Date().toISOString().slice(0, 10);
  const months = PACKAGE_MONTHS[app.packagePreference] ?? 1;
  const endDate = reqEndDate || addMonths(start, months);

  const memberId = crypto.randomUUID();
  await db.insert(membersTable).values({
    id: memberId, employeeNo, name: app.name, phone: app.phone, email: app.email,
    emergencyName: app.emergencyName, emergencyPhone: app.emergencyPhone,
    packageName: app.packagePreference, startDate: start, endDate,
    credentialType: credentialType || "qr",
    paymentMethod: paymentMethod || "cash", paymentAmount: String(paymentAmount ?? 0),
    registrationFeeCharged: registrationFeeCharged != null ? String(registrationFeeCharged) : undefined,
    paymentRef: paymentRef || "", paymentDate: new Date().toISOString().slice(0, 10),
    renewalHistory: [],
    // Carry over the face photo captured during QR self-registration so it's
    // available for Hikvision face enrollment on the next device sync.
    ...(app.facePhotoUrl ? { photoUrl: app.facePhotoUrl, hasFaceEnrolled: false } : {}),
  });

  await db.update(applicationsTable).set({
    status: "approved", updatedAt: new Date(),
    employeeNo, credentialType: credentialType || "qr",
    startDate: start, endDate,
    paymentMethod: paymentMethod || "cash",
    paymentAmount: String(paymentAmount ?? 0), paymentRef: paymentRef || "",
    registrationFeeCharged: registrationFeeCharged != null ? String(registrationFeeCharged) : undefined,
  }).where(eq(applicationsTable.id, String(req.params.id)));

  if (app.phone) {
    const pmLabel = (paymentMethod || "cash").charAt(0).toUpperCase() + (paymentMethod || "cash").slice(1);
    sendWhatsApp(app.phone,
      `🎉 Welcome to iSHIELD Gym, ${app.name}!\n\nYour membership has been approved.\nMember No: ${employeeNo}\nPackage: ${app.packagePreference}\nValid: ${start} → ${endDate}\nPayment: GH₵${paymentAmount ?? 0} (${pmLabel})\n\nPlease visit the front desk to collect your access credential.\n\n💪 iSHIELD Gym & Fitness Center`
    ).catch(() => {});
  }

  const updatedApp = serialize((await db.select().from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1))[0]);
  const member = (await db.select().from(membersTable).where(eq(membersTable.id, memberId)).limit(1))[0];
  res.json({ success: true, application: updatedApp, member });
});

/* ── DELETE /applications/:id (decline) ─────────────────────────────────── */
router.delete("/applications/:id", requireStaff, async (req: Request, res: Response) => {
  const rows = await db.select({ id: applicationsTable.id }).from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Not found" });
  await db.update(applicationsTable).set({ status: "declined", updatedAt: new Date() }).where(eq(applicationsTable.id, String(req.params.id)));
  res.json({ success: true });
});

export default router;
