import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { decodeToken } from "../lib/auth.js";
import { sendWhatsApp } from "../lib/whatsapp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const APPS_FILE = path.join(DATA_DIR, "applications.json");
const MEMBERS_FILE = path.join(DATA_DIR, "members.json");

export interface Application {
  id: string;
  status: "pending" | "approved" | "declined";
  submittedAt: string;
  updatedAt?: string;
  // Step 1
  name: string;
  phone: string;
  email: string;
  // Step 2
  packagePreference: string;
  preferredStartDate: string;
  // Step 3
  emergencyName: string;
  emergencyPhone: string;
  // Approval fields (set on approve)
  employeeNo?: string;
  credentialType?: string;
  startDate?: string;
  endDate?: string;
  paymentMethod?: string;
  paymentAmount?: number;
  paymentRef?: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readApps(): Application[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(APPS_FILE)) { fs.writeFileSync(APPS_FILE, "[]"); return []; }
    const raw = fs.readFileSync(APPS_FILE, "utf8").trim();
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function writeApps(apps: Application[]): void {
  ensureDataDir();
  fs.writeFileSync(APPS_FILE, JSON.stringify(apps, null, 2));
}

function readMembers(): Array<Record<string, unknown>> {
  try {
    if (!fs.existsSync(MEMBERS_FILE)) return [];
    const raw = fs.readFileSync(MEMBERS_FILE, "utf8").trim();
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function writeMembers(members: Array<Record<string, unknown>>): void {
  ensureDataDir();
  fs.writeFileSync(MEMBERS_FILE, JSON.stringify(members, null, 2));
}

function generateMemberNo(existing: Array<Record<string, unknown>>): string {
  const nums = existing
    .map((m) => parseInt(String(m.employeeNo ?? "").replace(/\D/g, ""), 10))
    .filter(Boolean);
  const max = nums.length ? Math.max(...nums) : 0;
  return `MBR${String(max + 1).padStart(4, "0")}`;
}

const PACKAGE_MONTHS: Record<string, number> = {
  "Monthly Basic": 1,
  "Monthly Premium": 1,
  "Quarterly": 3,
  "Annual": 12,
};

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/* ── Auth middleware (any authenticated staff) ───────────────────────────────── */
function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const payload = decodeToken(auth.slice(7));
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }
  next();
}

const router: IRouter = Router();

/* ── POST /applications  (public — no auth required) ────────────────────────── */
router.post("/applications", (req: Request, res: Response) => {
  const { name, phone, email, packagePreference, preferredStartDate, emergencyName, emergencyPhone } = req.body as Partial<Application>;

  if (!name || !phone) {
    return void res.status(400).json({ error: "name and phone are required" });
  }

  const apps = readApps();
  const app: Application = {
    id: crypto.randomUUID(),
    status: "pending",
    submittedAt: new Date().toISOString(),
    name: name.trim(),
    phone: phone.trim(),
    email: (email ?? "").trim(),
    packagePreference: (packagePreference ?? "").trim(),
    preferredStartDate: (preferredStartDate ?? "").trim(),
    emergencyName: (emergencyName ?? "").trim(),
    emergencyPhone: (emergencyPhone ?? "").trim(),
  };
  apps.push(app);
  writeApps(apps);
  res.json({ success: true, application: app });
});

/* ── GET /applications/next-member-no  (staff only) ─────────────────────────── */
router.get("/applications/next-member-no", requireStaff, (_req: Request, res: Response) => {
  const members = readMembers();
  res.json({ employeeNo: generateMemberNo(members) });
});

/* ── GET /applications  (staff only via dashboard) ──────────────────────────── */
router.get("/applications", requireStaff, (req: Request, res: Response) => {
  const apps = readApps();
  const status = req.query.status as string | undefined;
  const filtered = status ? apps.filter((a) => a.status === status) : apps;
  res.json({ applications: filtered, total: filtered.length });
});

/* ── POST /applications/:id/approve ─────────────────────────────────────────── */
router.post("/applications/:id/approve", requireStaff, (req: Request, res: Response) => {
  const apps = readApps();
  const idx = apps.findIndex((a) => a.id === req.params.id);
  if (idx === -1) return void res.status(404).json({ error: "Application not found" });

  const app = apps[idx];
  const members = readMembers();

  const {
    employeeNo: reqEmployeeNo,
    credentialType,
    startDate,
    endDate: reqEndDate,
    paymentMethod,
    paymentAmount,
    paymentRef,
  } = req.body as Partial<Application>;

  const employeeNo = reqEmployeeNo || generateMemberNo(members);
  const start = startDate || app.preferredStartDate || new Date().toISOString().slice(0, 10);
  const months = PACKAGE_MONTHS[app.packagePreference] ?? 1;
  const endDate = reqEndDate || addMonths(start, months);

  const member: Record<string, unknown> = {
    id: crypto.randomUUID(),
    employeeNo,
    name: app.name,
    phone: app.phone,
    email: app.email,
    emergencyName: app.emergencyName,
    emergencyPhone: app.emergencyPhone,
    packageName: app.packagePreference,
    startDate: start,
    endDate,
    credentialType: credentialType || "qr",
    paymentMethod: paymentMethod || "cash",
    paymentAmount: paymentAmount ?? 0,
    paymentRef: paymentRef || "",
    paymentDate: new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
  };

  members.push(member);
  writeMembers(members);

  apps[idx] = {
    ...app,
    status: "approved",
    updatedAt: new Date().toISOString(),
    employeeNo,
    credentialType: credentialType || "qr",
    startDate: start,
    endDate,
    paymentMethod: paymentMethod || "cash",
    paymentAmount: paymentAmount ?? 0,
    paymentRef: paymentRef || "",
  };
  writeApps(apps);

  /* Fire-and-forget WhatsApp notification — never blocks the response */
  if (app.phone) {
    const pmLabel = (paymentMethod || "cash").charAt(0).toUpperCase() + (paymentMethod || "cash").slice(1);
    const msg =
      `🎉 Welcome to iSHIELD Gym, ${app.name}!\n\n` +
      `Your membership has been approved.\n` +
      `Member No: ${employeeNo}\n` +
      `Package: ${app.packagePreference}\n` +
      `Valid: ${start} → ${endDate}\n` +
      `Payment: GH₵${paymentAmount ?? 0} (${pmLabel})\n\n` +
      `Please visit the front desk to collect your access credential.\n\n` +
      `💪 iSHIELD Gym & Fitness Center`;
    sendWhatsApp(app.phone, msg).catch(() => { /* ignore — not configured */ });
  }

  res.json({ success: true, application: apps[idx], member });
});

/* ── DELETE /applications/:id  (decline/dismiss) ────────────────────────────── */
router.delete("/applications/:id", requireStaff, (req: Request, res: Response) => {
  const apps = readApps();
  const idx = apps.findIndex((a) => a.id === req.params.id);
  if (idx === -1) return void res.status(404).json({ error: "Not found" });
  apps[idx] = { ...apps[idx], status: "declined", updatedAt: new Date().toISOString() };
  writeApps(apps);
  res.json({ success: true });
});

export default router;
