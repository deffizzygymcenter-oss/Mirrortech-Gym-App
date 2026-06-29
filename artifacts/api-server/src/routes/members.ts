import { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { uploadToCloudinary, isCloudinaryConfigured } from "../lib/cloudinary.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const FILE = path.join(DATA_DIR, "members.json");

interface RenewalEntry {
  date: string;
  oldEndDate: string;
  newEndDate: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
}

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  email: string;
  emergencyName: string;
  emergencyPhone: string;
  packageName: string;
  startDate: string;
  endDate: string;
  credentialType: string;
  paymentMethod: string;
  paymentAmount: number;
  paymentRef: string;
  paymentDate: string;
  createdAt: string;
  updatedAt?: string;
  cardNo?: string;
  hasFaceEnrolled?: boolean;
  lastSyncedAt?: string;
  photoUrl?: string;
  renewalHistory?: RenewalEntry[];
}

interface MemberWithStatus extends Member {
  computedStatus: "active" | "expired";
}

function makeId(): string {
  return crypto.randomUUID();
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readMembers(): Member[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, "[]");
      return [];
    }
    const raw = fs.readFileSync(FILE, "utf8").trim();
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeMembers(members: Member[]): void {
  ensureDataDir();
  fs.writeFileSync(FILE, JSON.stringify(members, null, 2));
}

function computeStatus(member: Member): "active" | "expired" {
  if (!member.endDate) return "active";
  return new Date(member.endDate) >= new Date() ? "active" : "expired";
}

export function checkSubscription(employeeNo: string): {
  found: boolean;
  status: string;
  member: MemberWithStatus | null;
} {
  const members = readMembers();
  const member = members.find((m) => m.employeeNo === employeeNo);
  if (!member) return { found: false, status: "not_found", member: null };
  const status = computeStatus(member);
  return { found: true, status, member: { ...member, computedStatus: status } };
}

const router: IRouter = Router();

router.get("/members/stats", (_req: Request, res: Response) => {
  const members = readMembers();
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  const withStatus = members.map((m) => ({
    ...m,
    computedStatus: computeStatus(m),
  }));
  res.json({
    total: members.length,
    active: withStatus.filter((m) => m.computedStatus === "active").length,
    expired: withStatus.filter((m) => m.computedStatus === "expired").length,
    newThisMonth: members.filter((m) => m.createdAt?.startsWith(thisMonth))
      .length,
  });
});

router.get("/members/expired", (_req: Request, res: Response) => {
  const members = readMembers()
    .map((m) => ({ ...m, computedStatus: computeStatus(m) }))
    .filter((m) => m.computedStatus === "expired");
  res.json({ members, total: members.length });
});

router.get("/members", (req: Request, res: Response) => {
  let members: MemberWithStatus[] = readMembers().map((m) => ({
    ...m,
    computedStatus: computeStatus(m),
  }));
  if (req.query.status === "expired")
    members = members.filter((m) => m.computedStatus === "expired");
  if (req.query.status === "active")
    members = members.filter((m) => m.computedStatus === "active");
  res.json({ members, total: members.length });
});

router.get("/members/:id", (req: Request, res: Response) => {
  const members = readMembers();
  const member = members.find(
    (m) => m.id === req.params.id || m.employeeNo === req.params.id,
  );
  if (!member) return void res.status(404).json({ error: "Not found" });
  res.json({ member: { ...member, computedStatus: computeStatus(member) } });
});

router.post("/members/import", (req: Request, res: Response) => {
  const existing = readMembers();
  const incoming: Partial<Member>[] = req.body.members || [];
  let added = 0;
  let skipped = 0;
  const existingNos = new Set(existing.map((m) => m.employeeNo));
  incoming.forEach((m) => {
    if (!m.employeeNo || existingNos.has(m.employeeNo)) {
      skipped++;
      return;
    }
    existing.push({
      id: makeId(),
      employeeNo: m.employeeNo,
      name: m.name || "",
      phone: m.phone || "",
      email: m.email || "",
      emergencyName: m.emergencyName || "",
      emergencyPhone: m.emergencyPhone || "",
      packageName: m.packageName || "",
      startDate: m.startDate || "",
      endDate: m.endDate || "",
      credentialType: m.credentialType || "none",
      paymentMethod: m.paymentMethod || "",
      paymentAmount: m.paymentAmount ?? 0,
      paymentRef: m.paymentRef || "",
      paymentDate: m.paymentDate || "",
      createdAt: new Date().toISOString(),
    });
    existingNos.add(m.employeeNo);
    added++;
  });
  writeMembers(existing);
  res.json({ success: true, added, skipped });
});

router.post("/members/:id/renew", (req: Request, res: Response) => {
  const members = readMembers();
  const idx = members.findIndex(
    (m) => m.id === req.params.id || m.employeeNo === req.params.id,
  );
  if (idx === -1) return void res.status(404).json({ error: "Not found" });

  const { packageName, startDate, endDate, paymentAmount, paymentMethod, paymentRef } = req.body;
  if (!packageName || !startDate || !endDate) {
    return void res.status(400).json({ error: "packageName, startDate, endDate are required" });
  }

  const entry: RenewalEntry = {
    date: new Date().toISOString(),
    oldEndDate: members[idx].endDate || "",
    newEndDate: endDate,
    packageName,
    paymentAmount: paymentAmount ?? 0,
    paymentMethod: paymentMethod ?? "",
    paymentRef: paymentRef ?? "",
  };

  members[idx].packageName = packageName;
  members[idx].startDate = startDate;
  members[idx].endDate = endDate;
  members[idx].paymentAmount = paymentAmount ?? 0;
  members[idx].paymentMethod = paymentMethod ?? "";
  members[idx].paymentRef = paymentRef ?? "";
  members[idx].paymentDate = new Date().toISOString().slice(0, 10);
  members[idx].updatedAt = new Date().toISOString();
  if (!members[idx].renewalHistory) members[idx].renewalHistory = [];
  members[idx].renewalHistory!.push(entry);

  writeMembers(members);

  // Fire-and-forget Hikvision sync — best effort, does not affect response
  const hikPort = process.env.PORT ?? "8080";
  fetch(`http://localhost:${hikPort}/api/hik/members/${encodeURIComponent(members[idx].id)}/sync-to-devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  }).catch(() => {});

  res.json({
    success: true,
    member: { ...members[idx], computedStatus: computeStatus(members[idx]) },
  });
});

router.post("/members", async (req: Request, res: Response) => {
  const members = readMembers();
  const {
    employeeNo, name, phone, email,
    emergencyName, emergencyPhone,
    packageName, startDate, endDate,
    credentialType, paymentMethod, paymentAmount, paymentRef, paymentDate,
    photoBase64,
  } = req.body as Record<string, string | number | undefined>;
  if (!employeeNo)
    return void res.status(400).json({ error: "employeeNo is required" });

  // Upload photo to Cloudinary if provided
  let photoUrl: string | undefined;
  if (photoBase64 && isCloudinaryConfigured()) {
    try {
      const result = await uploadToCloudinary(
        String(photoBase64),
        `member_${String(employeeNo)}`,
        "ishield-gym/members"
      );
      if (result) photoUrl = result.url;
    } catch (err) {
      // Non-fatal: log and continue — member is still saved
      console.error("Cloudinary upload failed during member registration:", err);
    }
  }

  const idx = members.findIndex((m) => m.employeeNo === employeeNo);
  if (idx !== -1) {
    const allowed: Partial<Member> = {
      name: name as string, phone: phone as string, email: email as string,
      emergencyName: emergencyName as string, emergencyPhone: emergencyPhone as string,
      packageName: packageName as string, startDate: startDate as string, endDate: endDate as string,
      credentialType: credentialType as string, paymentMethod: paymentMethod as string,
      paymentAmount: paymentAmount as number, paymentRef: paymentRef as string,
      paymentDate: paymentDate as string,
      ...(photoUrl ? { photoUrl, hasFaceEnrolled: true } : {}),
    };
    (Object.entries(allowed) as [keyof Member, unknown][]).forEach(([k, v]) => {
      if (v !== undefined)
        (members[idx] as unknown as Record<string, unknown>)[k] = v;
    });
    members[idx].updatedAt = new Date().toISOString();
    writeMembers(members);
    return void res.json({
      success: true,
      created: false,
      cloudinaryUploaded: !!photoUrl,
      member: { ...members[idx], computedStatus: computeStatus(members[idx]) },
    });
  }

  const member: Member = {
    id: makeId(),
    employeeNo: String(employeeNo),
    name: String(name || ""),
    phone: String(phone || ""),
    email: String(email || ""),
    emergencyName: String(emergencyName || ""),
    emergencyPhone: String(emergencyPhone || ""),
    packageName: String(packageName || ""),
    startDate: String(startDate || ""),
    endDate: String(endDate || ""),
    credentialType: String(credentialType || "qr"),
    paymentMethod: String(paymentMethod || ""),
    paymentAmount: Number(paymentAmount || 0),
    paymentRef: String(paymentRef || ""),
    paymentDate: String(paymentDate || new Date().toISOString().slice(0, 10)),
    createdAt: new Date().toISOString(),
    ...(photoUrl ? { photoUrl, hasFaceEnrolled: true } : {}),
  };
  members.push(member);
  writeMembers(members);
  res.json({
    success: true,
    created: true,
    cloudinaryUploaded: !!photoUrl,
    member: { ...member, computedStatus: computeStatus(member) },
  });
});

router.put("/members/:id", (req: Request, res: Response) => {
  const members = readMembers();
  const idx = members.findIndex(
    (m) => m.id === req.params.id || m.employeeNo === req.params.id,
  );
  if (idx === -1) return void res.status(404).json({ error: "Not found" });
  const allowed: (keyof Member)[] = [
    "name", "phone", "email",
    "emergencyName", "emergencyPhone",
    "packageName", "startDate", "endDate",
    "credentialType", "paymentMethod", "paymentAmount", "paymentRef", "paymentDate",
    "employeeNo",
  ];
  allowed.forEach((k) => {
    if (req.body[k] !== undefined)
      (members[idx] as unknown as Record<string, unknown>)[k] = req.body[k];
  });
  members[idx].updatedAt = new Date().toISOString();
  writeMembers(members);
  res.json({
    success: true,
    member: { ...members[idx], computedStatus: computeStatus(members[idx]) },
  });
});

router.delete("/members/:id", (req: Request, res: Response) => {
  let members = readMembers();
  const before = members.length;
  members = members.filter(
    (m) => m.id !== req.params.id && m.employeeNo !== req.params.id,
  );
  writeMembers(members);
  res.json({ success: members.length < before });
});

/* ── POST /members/register — multipart face photo upload → Cloudinary ─────── */
const registerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
}).single("photo");

router.post("/members/register", (req: Request, res: Response) => {
  (registerUpload as any)(req, res, async (err: unknown) => {
    if (err) return void res.status(400).json({ error: "File upload error", detail: String(err) });

    const {
      employeeNo, name, phone, email,
      emergencyName, emergencyPhone,
      packageName, startDate, endDate,
      credentialType, paymentMethod, paymentAmount, paymentRef, paymentDate,
    } = req.body as Record<string, string>;

    if (!employeeNo) return void res.status(400).json({ error: "employeeNo is required" });

    // Upload face photo to Cloudinary 'gym_face_id' folder (600×600 crop)
    let photoUrl: string | undefined;
    const file = (req as any).file as { buffer: Buffer; mimetype: string } | undefined;
    if (file) {
      if (!isCloudinaryConfigured()) {
        return void res.status(500).json({
          error: "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.",
        });
      }
      try {
        const uploadResult = await new Promise<{ secure_url: string }>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: "gym_face_id",
              public_id: `member_${employeeNo}`,
              overwrite: true,
              resource_type: "image",
              transformation: [
                { width: 600, height: 600, crop: "limit" },
                { quality: "auto:good" },
                { fetch_format: "auto" },
              ],
            },
            (error, result) => {
              if (error || !result) return reject(error ?? new Error("Cloudinary upload failed"));
              resolve(result as { secure_url: string });
            }
          );
          stream.end(file.buffer);
        });
        photoUrl = uploadResult.secure_url;
      } catch (uploadErr) {
        return void res.status(500).json({ error: "Photo upload failed", detail: String(uploadErr) });
      }
    }

    // Upsert member record
    const members = readMembers();
    const idx = members.findIndex((m) => m.employeeNo === employeeNo);
    if (idx !== -1) {
      const patch: Partial<Member> = {
        name, phone, email, emergencyName, emergencyPhone,
        packageName, startDate, endDate, credentialType,
        paymentMethod, paymentAmount: Number(paymentAmount) || 0,
        paymentRef, paymentDate,
        updatedAt: new Date().toISOString(),
        ...(photoUrl ? { photoUrl, hasFaceEnrolled: false } : {}),
      };
      (Object.entries(patch) as [keyof Member, unknown][]).forEach(([k, v]) => {
        if (v !== undefined) (members[idx] as unknown as Record<string, unknown>)[k] = v;
      });
      writeMembers(members);
      return void res.json({
        success: true,
        created: false,
        cloudinaryUploaded: !!photoUrl,
        photoUrl,
        member: { ...members[idx], computedStatus: computeStatus(members[idx]) },
      });
    }

    const member: Member = {
      id: makeId(),
      employeeNo,
      name: name || "",
      phone: phone || "",
      email: email || "",
      emergencyName: emergencyName || "",
      emergencyPhone: emergencyPhone || "",
      packageName: packageName || "",
      startDate: startDate || "",
      endDate: endDate || "",
      credentialType: credentialType || "qr",
      paymentMethod: paymentMethod || "",
      paymentAmount: Number(paymentAmount) || 0,
      paymentRef: paymentRef || "",
      paymentDate: paymentDate || new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
      ...(photoUrl ? { photoUrl, hasFaceEnrolled: false } : {}),
    };
    members.push(member);
    writeMembers(members);
    res.json({
      success: true,
      created: true,
      cloudinaryUploaded: !!photoUrl,
      photoUrl,
      member: { ...member, computedStatus: computeStatus(member) },
    });
  });
});

export default router;
