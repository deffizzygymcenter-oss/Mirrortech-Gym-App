import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { db, applicationsTable, membersTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import { sendWhatsApp } from "../lib/whatsapp.js";

export interface Application {
  id: string; status: "pending" | "approved" | "declined";
  submittedAt: string; updatedAt?: string;
  name: string; phone: string; email: string;
  packagePreference: string; preferredStartDate: string;
  emergencyName: string; emergencyPhone: string;
  employeeNo?: string; credentialType?: string;
  startDate?: string; endDate?: string;
  paymentMethod?: string; paymentAmount?: number; paymentRef?: string;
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
    employeeNo: row.employeeNo ?? undefined, credentialType: row.credentialType ?? undefined,
    startDate: row.startDate ?? undefined, endDate: row.endDate ?? undefined,
    paymentMethod: row.paymentMethod ?? undefined,
    paymentAmount: row.paymentAmount != null ? Number(row.paymentAmount) : undefined,
    paymentRef: row.paymentRef ?? undefined,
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
  const { name, phone, email, packagePreference, preferredStartDate, emergencyName, emergencyPhone } =
    req.body as Partial<Application>;
  if (!name || !phone)
    return void res.status(400).json({ error: "name and phone are required" });
  const id = crypto.randomUUID();
  await db.insert(applicationsTable).values({
    id, name: name.trim(), phone: phone.trim(),
    email: (email ?? "").trim(), packagePreference: (packagePreference ?? "").trim(),
    preferredStartDate: (preferredStartDate ?? "").trim(),
    emergencyName: (emergencyName ?? "").trim(), emergencyPhone: (emergencyPhone ?? "").trim(),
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
  const appRows = await db.select().from(applicationsTable).where(eq(applicationsTable.id, String(req.params.id))).limit(1);
  if (!appRows.length) return void res.status(404).json({ error: "Application not found" });
  const app = serialize(appRows[0]);

  const memberRows = await db.select({ employeeNo: membersTable.employeeNo }).from(membersTable);
  const nums = memberRows.map((r) => parseInt(r.employeeNo.replace(/\D/g, ""), 10)).filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;

  const {
    employeeNo: reqEmployeeNo, credentialType, startDate, endDate: reqEndDate,
    paymentMethod, paymentAmount, paymentRef,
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
    paymentRef: paymentRef || "", paymentDate: new Date().toISOString().slice(0, 10),
    renewalHistory: [],
  });

  await db.update(applicationsTable).set({
    status: "approved", updatedAt: new Date(),
    employeeNo, credentialType: credentialType || "qr",
    startDate: start, endDate,
    paymentMethod: paymentMethod || "cash",
    paymentAmount: String(paymentAmount ?? 0), paymentRef: paymentRef || "",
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
