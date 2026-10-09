import { Router, type IRouter, type Request, type Response } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  HikvisionClient,
  isHikvisionResponseSuccessful,
  type FacePictureReadback,
  type HikvisionResponse,
} from "../lib/hikvision.js";
import { selectMemberFacePhoto } from "../lib/member-face-photo-source.js";
import {
  JOHN_LOCAL_FACE_EMPLOYEE_NO,
  JOHN_LOCAL_FACE_TERMINAL_HOST,
  JohnLocalFacePushError,
  pushJohnProfileFaceOnly,
  selectJohnLocalFaceTarget,
} from "../lib/john-local-face-push.js";
import { uploadToCloudinary, isCloudinaryConfigured } from "../lib/cloudinary.js";
import { decodeToken, isLocalSyncRole, type TokenPayload } from "../lib/auth.js";
import { requireStaff, requireAdmin as requireAdminGuard, validateNetworkUrl } from "../lib/security.js";
import { isInRouteNamespace } from "../lib/route-namespace.js";
import {
  db,
  membersTable,
  devicesTable,
  attendanceTable,
  localSyncHistoryTable,
  type LocalSyncFailure,
  and,
  desc,
  eq,
  sql,
} from "@workspace/db";

/**
 * Per-device mutex: prevents concurrent ISAPI calls to the same device.
 * DS-K1T terminals have a very small connection pool; simultaneous requests
 * (e.g. status poll + alerts poll arriving at the same time) can crash the
 * device. Any call that wants the device lock must go through withDeviceLock().
 */
const deviceLocks = new Map<string, Promise<void>>();

async function withDeviceLock<T>(deviceId: string, fn: () => Promise<T>): Promise<T> {
  const prev = deviceLocks.get(deviceId) ?? Promise.resolve();
  let releaseLock!: () => void;
  const next = new Promise<void>((resolve) => { releaseLock = resolve; });
  const queued = prev.then(() => next);
  deviceLocks.set(deviceId, queued);
  await prev;
  try {
    return await fn();
  } finally {
    releaseLock();
    // Clean up the map entry once nothing is waiting
    if (deviceLocks.get(deviceId) === queued) deviceLocks.delete(deviceId);
  }
}

import multer from "multer";

const FACES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../data/faces",
);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

async function readAllMembers(): Promise<Record<string, unknown>[]> {
  try {
    const rows = await db.select().from(membersTable);
    return rows.map((r) => ({
      ...r,
      paymentAmount: Number(r.paymentAmount ?? 0),
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : (r.updatedAt ?? null),
    })) as unknown as Record<string, unknown>[];
  } catch { return []; }
}

async function patchMember(employeeNo: string, fields: Record<string, unknown>): Promise<void> {
  try {
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (k === "paymentAmount") patch[k] = String(v);
      else if (k === "updatedAt" || k === "lastSyncedAt") patch[k] = v;
      else patch[k] = v;
    }
    await db.update(membersTable).set(patch).where(eq(membersTable.employeeNo, employeeNo));
  } catch { /* non-fatal */ }
}

interface Device {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
  protocol: "http" | "https";
  location: string;
  localIp?: string | null;
  localPort?: number | null;
  addedAt: string;
}

async function loadDevices(): Promise<Device[]> {
  try {
    const rows = await db.select().from(devicesTable);
    return rows.map((r) => ({
      id: r.id, name: r.name, host: r.host,
      port: r.port ?? 80, username: r.username, password: r.password,
      protocol: (r.protocol as "http" | "https") ?? "http",
      location: r.location ?? "Main Entrance",
      localIp: r.localIp ?? undefined,
      localPort: r.localPort ?? undefined,
      addedAt: r.addedAt instanceof Date ? r.addedAt.toISOString() : String(r.addedAt ?? new Date().toISOString()),
    }));
  } catch { return []; }
}

async function saveDevice(device: Device): Promise<void> {
  await db.insert(devicesTable).values({
    id: device.id, name: device.name, host: device.host, port: device.port,
    username: device.username, password: device.password,
    protocol: device.protocol, location: device.location,
    localIp: device.localIp,
    localPort: device.localPort,
  }).onConflictDoUpdate({ target: devicesTable.id, set: {
    name: device.name, host: device.host, port: device.port,
    username: device.username, password: device.password,
    protocol: device.protocol, location: device.location,
    localIp: device.localIp,
    localPort: device.localPort,
  }});
}

async function deleteDevice(id: string): Promise<void> {
  await db.delete(devicesTable).where(eq(devicesTable.id, id));
}

export function runtimeDevice(device: Device): Device {
  if (process.env.HIKVISION_LOCAL_MODE !== "true") return device;

  const localIp = device.localIp?.trim();
  if (!localIp) {
    throw new Error("This device has no local LAN IP configured");
  }

  return {
    ...device,
    host: localIp,
    port: Number(process.env.HIKVISION_LOCAL_PORT) || device.localPort || device.port || 80,
    protocol: "http",
  };
}

async function getClient(deviceId: string | string[]): Promise<{ client: HikvisionClient; device: Device }> {
  const devices = await loadDevices();
  const id = Array.isArray(deviceId) ? deviceId[0] : deviceId;
  const device = devices.find((d) => d.id === id);
  if (!device) throw new Error("Device not found");
  const target = runtimeDevice(device);
  await validateNetworkUrl(`${target.protocol}://${target.host}:${target.port}`);
  return { client: new HikvisionClient(target), device: target };
}

function requireLocalSyncUser(req: Request, res: Response): TokenPayload | null {
  if (process.env.LOCAL_SYNC_ONLY !== "true") {
    res.status(404).json({ error: "Local sync mode is not enabled" });
    return null;
  }

  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Local sync login required" });
    return null;
  }

  const payload = decodeToken(auth.slice(7));
  if (!payload || !isLocalSyncRole(payload.role)) {
    res.status(403).json({ error: "Only cashier and front desk accounts can use local sync" });
    return null;
  }

  return payload;
}

function requireStaffUser(req: Request, res: Response): TokenPayload | null {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Staff login required" });
    return null;
  }

  const payload = decodeToken(auth.slice(7));
  if (!payload) {
    res.status(403).json({ error: "Staff access required" });
    return null;
  }
  const role = payload.role.toLowerCase().replace(/[\s_-]/g, "");
  if (role !== "admin" && role !== "manager" && !isLocalSyncRole(role)) {
    res.status(403).json({ error: "Staff access required" });
    return null;
  }
  return payload;
}

function requireAdmin(req: Request, res: Response): boolean {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Admin login required" });
    return false;
  }
  const payload = decodeToken(auth.slice(7));
  if (!payload || payload.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

// Extract a human-readable error message from a non-200 Hikvision ISAPI
// response so real device rejections (e.g. "employeeNoNotExist",
// "notSupport", "SubpicAnalysisModelingError" for an undetectable face) are
// surfaced to the caller instead of silently reported as a generic failure.
function describeHikError(res: { status: number; data: Record<string, unknown> }): string {
  const d = res.data || {};
  const errorMsg = (d.errorMsg as string) || (d.subStatusCode as string) || (d.statusString as string);
  if (String(errorMsg ?? "").toLowerCase().replaceAll(" ", "").includes("notsupport")) {
    return "This terminal firmware does not support fingerprint template upload. Update the terminal firmware or enroll the fingerprint directly on the terminal.";
  }
  return errorMsg ? `HTTP ${res.status}: ${errorMsg}` : `HTTP ${res.status}`;
}

const MAX_FINGERPRINT_TEMPLATE_BYTES = 16 * 1024;

export function validateFingerprintTemplate(templateBase64: unknown): { valid: true; value: string } | { valid: false; error: string } {
  if (typeof templateBase64 !== "string" || templateBase64.length === 0) {
    return { valid: false, error: "templateBase64 is required" };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(templateBase64) || templateBase64.length % 4 !== 0) {
    return { valid: false, error: "Fingerprint template must be valid base64" };
  }
  const bytes = Buffer.from(templateBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_FINGERPRINT_TEMPLATE_BYTES) {
    return { valid: false, error: `Fingerprint template must be between 1 and ${MAX_FINGERPRINT_TEMPLATE_BYTES} bytes` };
  }
  if (bytes.toString("base64") !== templateBase64) {
    return { valid: false, error: "Fingerprint template must use canonical base64 encoding" };
  }
  return { valid: true, value: templateBase64 };
}

function paramStr(p: string | string[]): string {
  return Array.isArray(p) ? p[0] : p;
}

const JOHN_TERMINAL_FACE_EMPLOYEE_NO = "MBR15769";
const JOHN_TERMINAL_FACE_DEVICE_IP = "192.168.0.118";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return values.map(asRecord).filter((item): item is Record<string, unknown> => !!item);
}

function responseText(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  return String(value).slice(0, 200);
}

function summarizeExactFaceSearch(
  employeeNo: string,
  result: HikvisionResponse,
) {
  const data = result.data ?? {};
  const search = asRecord(data.FaceDataSearch);
  const records = asRecordArray(
    data.FaceDataRecord
      ?? data.FaceInfo
      ?? data.FaceData
      ?? search?.FaceDataRecord
      ?? search?.FaceInfo
      ?? search?.FaceData,
  );
  const exactMatches = records
    .filter((record) =>
      String(record.FPID ?? record.fpid ?? record.employeeNo ?? "") === employeeNo,
    )
    .map((record) => ({
      FPID: employeeNo,
      ...(responseText(record.name ?? record.Name)
        ? { name: responseText(record.name ?? record.Name) }
        : {}),
      ...(responseText(record.FDID ?? record.fdid)
        ? { FDID: responseText(record.FDID ?? record.fdid) }
        : {}),
    }));
  const rawTotal = search?.totalMatches ?? data.totalMatches;
  const parsedTotal = typeof rawTotal === "number"
    ? rawTotal
    : typeof rawTotal === "string" && /^\d+$/.test(rawTotal)
      ? Number(rawTotal)
      : undefined;

  return {
    httpStatus: result.status,
    ...(responseText(data.statusString) ? { statusString: responseText(data.statusString) } : {}),
    ...(responseText(data.subStatusCode) ? { subStatusCode: responseText(data.subStatusCode) } : {}),
    ...(responseText(data.errorMsg) ? { errorMsg: responseText(data.errorMsg) } : {}),
    ...(parsedTotal !== undefined ? { totalMatches: parsedTotal } : {}),
    exactMatches,
  };
}

function formatFaceReadbackDiagnostic(
  imageRead: FacePictureReadback,
  faceLookup?: ReturnType<typeof summarizeExactFaceSearch>,
  searchError?: string,
): string {
  const imageDetails = [
    imageRead.reason,
    imageRead.status !== undefined ? `HTTP ${imageRead.status}` : undefined,
    imageRead.contentType ? `content type ${imageRead.contentType}` : undefined,
    imageRead.byteLength !== undefined ? `${imageRead.byteLength} bytes` : undefined,
  ].filter(Boolean).join("; ");
  const lookupDetails = searchError
    ? `Face-library lookup failed: ${searchError}`
    : faceLookup
      ? [
          `face-library lookup HTTP ${faceLookup.httpStatus}`,
          `${faceLookup.exactMatches.length} exact FPID match(es)`,
          faceLookup.exactMatches
            .map((match) => match.name ? `terminal record name "${match.name}"` : undefined)
            .filter(Boolean)
            .join(", ") || undefined,
          faceLookup.errorMsg ?? faceLookup.subStatusCode ?? faceLookup.statusString,
        ].filter(Boolean).join("; ")
      : "Face-library lookup did not run";

  return [
    "The terminal did not return a readable face image.",
    `Image endpoint: ${imageDetails}.`,
    `${lookupDetails}.`,
    "The FPID lookup reports record metadata only; it cannot identify the face in the stored photo. No face data was changed.",
  ].join(" ");
}

/**
 * Fetch a remote image (e.g. a Cloudinary photoUrl) and return it as a base64
 * string, so it can be pushed as a face template even when no local disk
 * cache or request-body photo is available.
 */
async function fetchPhotoAsBase64(url: string): Promise<string | undefined> {
  try {
    const safeUrl = await validateNetworkUrl(url, [
      "res.cloudinary.com",
      "cloudinary.com",
      ...(process.env.PHOTO_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
    ]);
    const res = await fetch(safeUrl, { redirect: "error" });
    if (!res.ok) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString("base64");
  } catch {
    return undefined;
  }
}

const SCRIPT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../scripts/discover-hikvision.mjs",
);

/**
 * One-time startup migration: if data/devices.json has entries that are NOT
 * yet in the Neon devicesTable, import them now.  This handles the transition
 * from the old JSON-file storage to the current Neon-backed storage without
 * requiring manual re-registration.
 */
export async function migrateDevicesFromJson(): Promise<void> {
  const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../data");
  const jsonPath = path.join(DATA_DIR, "devices.json");
  if (!fs.existsSync(jsonPath)) return;
  let legacy: Device[] = [];
  try {
    const raw = fs.readFileSync(jsonPath, "utf8").trim();
    if (!raw || raw === "[]") return;
    legacy = JSON.parse(raw) as Device[];
    if (!Array.isArray(legacy) || !legacy.length) return;
  } catch { return; }

  const existing = await loadDevices().catch(() => [] as Device[]);
  const existingIds = new Set(existing.map((d) => d.id));

  let imported = 0;
  for (const d of legacy) {
    if (!d.id || !d.host || !d.username || !d.password) continue;
    if (existingIds.has(d.id)) continue;
    try {
      await saveDevice({
        id: d.id,
        name: d.name || "Hikvision Device",
        host: d.host,
        port: d.port ?? 80,
        username: d.username,
        password: d.password,
        protocol: d.protocol ?? "http",
        location: d.location ?? "Main Entrance",
        localIp: d.localIp,
        localPort: d.localPort,
        addedAt: d.addedAt ?? new Date().toISOString(),
      });
      imported++;
    } catch { /* skip invalid entries */ }
  }

  if (imported > 0) {
    console.log(`[hikvision] Migrated ${imported} device(s) from data/devices.json → Neon DB`);
    // Blank the JSON so future boots skip it cleanly
    fs.writeFileSync(jsonPath, "[]");
  }
}

const router: IRouter = Router();
router.use((req, res, next) => {
  const localSyncPath = isInRouteNamespace(req.path, "/local-sync");
  const hikvisionPath = ["/hik", "/hikvision"].some((namespace) =>
    isInRouteNamespace(req.path, namespace),
  );
  if (!localSyncPath && !hikvisionPath && req.path !== "/discover-script") {
    next();
    return;
  }

  if (localSyncPath) {
    if (process.env.LOCAL_SYNC_ONLY !== "true") {
      res.status(404).json({ error: "Local sync mode is not enabled" });
      return;
    }
    if (!requireLocalSyncUser(req, res)) return;
    next();
    return;
  }
  if (
      /^\/api\/hik\/members\/[^/]+\/(?:sync-status|fingerprint-to-devices)$/.test(req.originalUrl.split("?")[0])) {
    next();
    return;
  }
  if (req.path.startsWith("/hik/devices")) {
    requireAdminGuard(req, res, next);
    return;
  }
  requireStaff(req, res, next);
});

/* ── Discovery script download ─────────────────────────────────────────────── */
function serveDiscoveryScript(_req: Request, res: Response): void {
  try {
    if (!fs.existsSync(SCRIPT_PATH)) {
      res.status(404).json({ error: "Discovery script not found" });
      return;
    }
    res.setHeader("Content-Type", "application/javascript");
    res.setHeader("Content-Disposition", 'attachment; filename="discover-hikvision.mjs"');
    res.send(fs.readFileSync(SCRIPT_PATH, "utf8"));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}

router.get("/hik/discover-script", serveDiscoveryScript);
router.get("/discover-script", serveDiscoveryScript);

router.get("/hik/devices", async (_req: Request, res: Response) => {
  const devices = (await loadDevices()).map((d) => ({ ...d, password: "***" }));
  res.json({ devices });
});

router.post("/hik/devices", async (req: Request, res: Response) => {
  const { name, host, port, username, password, protocol, location } = req.body;
  if (!host || !username || !password) {
    return void res
      .status(400)
      .json({ error: "host, username, and password are required" });
  }
  const normalizedHost = String(host).trim().toLowerCase();
  try {
    await validateNetworkUrl(`${protocol === "https" ? "https" : "http"}://${normalizedHost}:${Number(port) || 80}`);
  } catch {
    return void res.status(400).json({ error: "Device host is not an allowed network destination" });
  }
  const device: Device = {
    id: `dev_${Date.now()}`,
    name: name || `Device @ ${host}`,
    host,
    port: parseInt(port) || 80,
    username,
    password,
    protocol: protocol || "http",
    location: location || "Main Entrance",
    ...(req.body.localIp ? { localIp: String(req.body.localIp) } : {}),
      ...(req.body.localPort ? { localPort: Number(req.body.localPort) } : {}),
    addedAt: new Date().toISOString(),
  };
  await saveDevice(device);
  res.json({ success: true, device: { ...device, password: "***" } });
});

router.put("/hik/devices/:id", async (req: Request, res: Response): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const id = paramStr(req.params.id);
  const devices = await loadDevices();
  const existing = devices.find((device) => device.id === id);
  if (!existing) {
    res.status(404).json({ error: "Device not found" });
    return;
  }

  const host = req.body?.host == null ? existing.host : String(req.body.host).trim();
  const port = req.body?.port == null || req.body.port === "" ? existing.port : Number(req.body.port);
  const protocol = req.body?.protocol == null ? existing.protocol : String(req.body.protocol).toLowerCase();
  const username = req.body?.username == null || String(req.body.username).trim() === ""
    ? existing.username
    : String(req.body.username).trim();
  const password = req.body?.password == null || String(req.body.password) === ""
    ? existing.password
    : String(req.body.password);

  if (!host) {
    res.status(400).json({ error: "host is required" });
    return;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    res.status(400).json({ error: "port must be an integer between 1 and 65535" });
    return;
  }
  if (protocol !== "http" && protocol !== "https") {
    res.status(400).json({ error: "protocol must be http or https" });
    return;
  }
  try {
    await validateNetworkUrl(`${protocol}://${host}:${port}`);
  } catch {
    res.status(400).json({ error: "Device host is not an allowed network destination" });
    return;
  }

  const updated: Device = {
    ...existing,
    host,
    port,
    protocol,
    username,
    password,
  };
  await saveDevice(updated);
  res.json({
    success: true,
    device: {
      id: updated.id,
      name: updated.name,
      host: updated.host,
      port: updated.port,
      username: updated.username,
      protocol: updated.protocol,
      location: updated.location,
      localIp: updated.localIp,
      localPort: updated.localPort,
      addedAt: updated.addedAt,
    },
  });
});

router.put("/hik/devices/:id/local-network", async (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const id = paramStr(req.params.id);
  const devices = await loadDevices();
  const existing = devices.find((device) => device.id === id);
  if (!existing) {
    res.status(404).json({ error: "Device not found" });
    return;
  }

  const rawIp = req.body?.localIp;
  const rawPort = req.body?.localPort;
  const localIp = rawIp == null || String(rawIp).trim() === "" ? null : String(rawIp).trim();
  const localPort = rawPort == null || rawPort === "" ? null : Number(rawPort);

  if (localPort !== null && (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535)) {
    res.status(400).json({ error: "localPort must be an integer between 1 and 65535" });
    return;
  }

  const updated: Device = {
    ...existing,
    localIp,
    localPort,
  };
  await saveDevice(updated);
  res.json({
    success: true,
    device: {
      id: updated.id,
      name: updated.name,
      host: updated.host,
      port: updated.port,
      username: updated.username,
      protocol: updated.protocol,
      location: updated.location,
      localIp: updated.localIp,
      localPort: updated.localPort,
      addedAt: updated.addedAt,
    },
  });
});

router.delete("/hik/devices/:id", async (req: Request, res: Response) => {
  const devices = await loadDevices();
  const exists = devices.find((d) => d.id === paramStr(req.params.id));
  if (!exists)
    return void res.status(404).json({ error: "Device not found" });
  await deleteDevice(paramStr(req.params.id));
  res.json({ success: true });
});

router.get("/hik/devices/:id/status", async (req: Request, res: Response) => {
  const id = paramStr(req.params.id);
  try {
    await withDeviceLock(id, async () => {
      const { client, device } = await getClient(id);
      const info = await client.getDeviceInfo();
      const online = info.status === 200;
      const di = info.data?.DeviceInfo as Record<string, unknown> | undefined;
      res.json({
        online,
        deviceName: (di?.deviceName as string) || device.name,
        model: (di?.model as string) || "Unknown",
        firmware: (di?.firmwareVersion as string) || "Unknown",
        serialNo: (di?.serialNumber as string) || "Unknown",
        location: device.location,
      });
    });
  } catch (err) {
    res.json({ online: false, error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/cards", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const page = parseInt((req.query.page as string) || "1");
    const pageSize = parseInt((req.query.pageSize as string) || "20");
    const result = await client.searchCards(
      page,
      pageSize,
      (req.query.employeeNo as string) || "",
    );
    const search = result.data?.CardInfoSearch as Record<string, unknown> | undefined;
    const cards = (search?.CardInfo as unknown[]) || [];
    const total = (search?.totalMatches as number) || 0;
    res.json({ cards, total, page, pageSize });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/cards/export", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const cards = await client.getAllCards();
    if (req.query.format === "csv") {
      const header = "employeeNo,cardNo,cardType,startDate,endDate\n";
      const rows = (cards as Record<string, unknown>[])
        .map(
          (c) =>
            `${c.employeeNo},${c.cardNo},${c.cardType || "normalCard"},${c.startDate || ""},${c.endDate || ""}`,
        )
        .join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="hikvision_cards.csv"',
      );
      return void res.send(header + rows);
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="hikvision_cards.json"',
    );
    res.json({ cards, exportedAt: new Date().toISOString(), total: cards.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/cards", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { employeeNo, cardNo, cardType, startDate, endDate } = req.body;
    if (!employeeNo || !cardNo) {
      return void res
        .status(400)
        .json({ error: "employeeNo and cardNo are required" });
    }
    const result = await client.addCard({
      employeeNo,
      cardNo,
      cardType: cardType || "normalCard",
      leaderCard: "0",
      startDate:
        startDate || new Date().toISOString().split("T")[0],
      endDate:
        endDate ||
        new Date(Date.now() + 31536000000).toISOString().split("T")[0],
    });
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/cards/import", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { cards } = req.body;
    if (!Array.isArray(cards) || !cards.length) {
      return void res
        .status(400)
        .json({ error: "cards array is required" });
    }
    const results = { success: 0, failed: 0, errors: [] as unknown[] };
    for (const card of cards) {
      try {
        const r = await client.addCard({
          employeeNo: card.employeeNo,
          cardNo: card.cardNo,
          cardType: card.cardType || "normalCard",
          leaderCard: "0",
          startDate:
            card.startDate || new Date().toISOString().split("T")[0],
          endDate:
            card.endDate ||
            new Date(Date.now() + 31536000000).toISOString().split("T")[0],
        });
        if (r.status === 200) results.success++;
        else {
          results.failed++;
          results.errors.push({ card: card.cardNo, error: r.raw });
        }
      } catch (e) {
        results.failed++;
        results.errors.push({ card: card.cardNo, error: (e as Error).message });
      }
    }
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Debug: return raw user + face records from device (first 3 only) ───── */
router.get("/hik/devices/:id/debug-users", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    // Single small page — avoids paginating all 450 members through ngrok
    const res1 = await client.searchUsers(1, 3);
    const search = res1.data?.UserInfoSearch as Record<string, unknown> | undefined;
    const sampleUsers = (search?.UserInfo ?? []) as unknown[];
    const totalMatches = search?.totalMatches ?? 0;

    // Quick face search for first employee only (if any)
    let facesSample: unknown = null;
    const firstUser = sampleUsers[0] as Record<string, unknown> | undefined;
    if (firstUser?.employeeNo) {
      try {
        const faceRes = await client.searchFaces(String(firstUser.employeeNo), "1");
        facesSample = faceRes.data;
      } catch { /* ignore */ }
    }

    res.json({ totalMatches, sampleUsers, facesSample });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/import-members", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));

    const [users, cards] = await Promise.all([
      client.getAllUsers() as Promise<Record<string, unknown>[]>,
      client.getAllCards() as Promise<Record<string, unknown>[]>,
    ]);

    const cardsByEmployeeNo = new Map<string, Record<string, unknown>>();
    for (const card of cards) {
      const no = String(card.employeeNo ?? "");
      if (no && !cardsByEmployeeNo.has(no)) cardsByEmployeeNo.set(no, card);
    }

    // Users list is the source of truth for who exists on the device;
    // fall back to card records for anyone with a card but no UserInfo entry.
    const byEmployeeNo = new Map<string, Record<string, unknown>>();
    for (const user of users) {
      const no = String(user.employeeNo ?? "");
      if (no) byEmployeeNo.set(no, user);
    }
    for (const [no, card] of cardsByEmployeeNo) {
      if (!byEmployeeNo.has(no)) byEmployeeNo.set(no, card);
    }

    const existingRows = await db
      .select({ employeeNo: membersTable.employeeNo })
      .from(membersTable);
    const existing = new Set(existingRows.map((r) => r.employeeNo));

    const results: {
      imported: number;
      skipped: number;
      failed: number;
      importedMembers: { employeeNo: string; name: string }[];
      errors: { employeeNo: string; error: string }[];
    } = { imported: 0, skipped: 0, failed: 0, importedMembers: [], errors: [] };

    // Log the first raw user record so we can inspect the device's date format
    const firstEntry = [...byEmployeeNo.entries()][0];
    if (firstEntry) {
      console.log("[import-members] RAW DEVICE RECORD SAMPLE:", JSON.stringify(firstEntry[1], null, 2));
    }

    for (const [employeeNo, record] of byEmployeeNo) {
      if (!employeeNo || existing.has(employeeNo)) {
        results.skipped++;
        continue;
      }
      const card = cardsByEmployeeNo.get(employeeNo);
      const name = String(record.name ?? "") || `Member ${employeeNo}`;

      // Do NOT import dates from the device — device dates were previously
      // corrupted by the app writing today→today+1yr as defaults during sync.
      // Membership dates must be set manually in the app after import.
      const startDate = "";
      const endDate   = "";

      try {
        await db.insert(membersTable).values({
          id: crypto.randomUUID(),
          employeeNo,
          name,
          cardNo: card?.cardNo ? String(card.cardNo) : null,
          credentialType: "card",
          hasFaceEnrolled: false,
          startDate: startDate || "",
          endDate: endDate || "",
        });
        existing.add(employeeNo);
        results.imported++;
        results.importedMembers.push({ employeeNo, name });
      } catch (e) {
        results.failed++;
        // Expose the real PostgreSQL error, not just the Drizzle wrapper
        const cause = (e as { cause?: { message?: string } })?.cause?.message;
        results.errors.push({ employeeNo, error: cause ?? (e as Error).message });
      }
    }

    res.json(results);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete("/hik/devices/:id/cards/:cardNo", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.deleteCard(paramStr(req.params.cardNo));
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/door/:doorNo/unlock", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.unlockDoor(
      parseInt(paramStr(req.params.doorNo)),
    );
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/door/:doorNo/lock", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.lockDoor(
      parseInt(paramStr(req.params.doorNo)),
    );
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/lockdown", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.lockdownAll();
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post("/hik/devices/:id/normalmode", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.normalMode(1);
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/debug-search", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const userRes = await client.searchUsers(1, 5);
    const cardRes = await client.searchCards(1, 5);
    res.json({ userRaw: userRes.raw, userStatus: userRes.status, cardRaw: cardRes.raw, cardStatus: cardRes.status });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/** Raw event search debug — returns the full device response so we can see
 *  what field names / structure the firmware actually uses. */
router.get("/hik/devices/:id/debug-events", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const now = new Date();
    const hoursBack = parseInt((req.query.hours as string) || "72", 10);
    const start = new Date(now.getTime() - hoursBack * 3600_000).toISOString().replace("Z", "+00:00");
    const end = now.toISOString().replace("Z", "+00:00");
    const result = await client.searchEvents({ startTime: start, endTime: end, pageSize: 10 });
    res.json({
      httpStatus: result.status,
      raw: result.raw,          // full unparsed body from device
      parsed: result.data,      // JSON-parsed (may be empty if device returns XML)
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/events", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.searchEvents({
      startTime: req.query.startTime as string,
      endTime: req.query.endTime as string,
      page: parseInt((req.query.page as string) || "1"),
      pageSize: parseInt((req.query.pageSize as string) || "50"),
    });
    const ae = result.data?.AcsEvent as Record<string, unknown> | undefined;
    const events = (ae?.InfoList as unknown[]) || [];
    const total = (ae?.totalMatches as number) || 0;
    res.json({ events, total });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/events/alerts", async (req: Request, res: Response) => {
  const id = paramStr(req.params.id);
  try {
    await withDeviceLock(id, async () => {
      const { client } = await getClient(id);
      const now = new Date();
      const hoursBack = parseInt((req.query.hours as string) || "4", 10);
      const start = new Date(now.getTime() - hoursBack * 3600000).toISOString().replace("Z", "+00:00");
      const end = now.toISOString().replace("Z", "+00:00");
      const result = await client.searchEvents({ startTime: start, endTime: end, pageSize: 100 });
      const ae = result.data?.AcsEvent as Record<string, unknown> | undefined;
      const raw = (ae?.InfoList as Record<string, unknown>[]) || [];
      const ALARM_MAJOR = 5;
      const ALARM_KEYWORDS = /force|forced|held|overtime|alarm|tamper|intrusion|lockout/i;
      const alerts = raw
        .filter((e) => {
          const major = Number(e.major ?? e.majorEventType) || 0;
          const name = String(e.eventName ?? e.eventType ?? "");
          return major === ALARM_MAJOR || ALARM_KEYWORDS.test(name);
        })
        .slice(0, 20)
        .map((e) => ({
          eventId: String(e.searchID ?? e.eventId ?? `${Date.now()}-${Math.random()}`),
          major: Number(e.major ?? e.majorEventType) || 0,
          minor: Number(e.minor ?? e.minorEventType) || 0,
          time: String(e.time ?? e.Time ?? new Date().toISOString()),
          name: String(e.eventName ?? e.eventType ?? "Alert"),
          doorNo: Number(e.doorNo ?? 1),
          employeeNo: String(e.employeeNoString ?? e.employeeNo ?? ""),
        }));
      res.json({ alerts, deviceOnline: true });
    });
  } catch (err) {
    const msg = (err as Error).message || "";
    res.json({ alerts: [], deviceOnline: false, error: msg });
  }
});

router.get("/hik/devices/:id/fingerprints", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.searchFingerprints(
      (req.query.employeeNo as string) || "",
    );
    const records =
      (result.data?.FingerPrintInfo as unknown[]) || [];
    res.json({ records, total: records.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete("/hik/devices/:id/fingerprints/:employeeNo", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fingerIDsParam = req.query.fingerIDs as string | undefined;
    let result;
    if (fingerIDsParam) {
      const fingerIDs = fingerIDsParam.split(",").map(Number);
      result = await client.deleteFingerprint(
        paramStr(req.params.employeeNo),
        fingerIDs,
      );
    } else {
      result = await client.deleteAllFingerprints(paramStr(req.params.employeeNo));
    }
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/faces", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.query.fdid as string) || "1";
    const result = await client.searchFaces(
      (req.query.employeeNo as string) || "",
      fdid,
    );
    const records =
      (result.data?.FaceDataRecord as unknown[]) ||
      (result.data?.FaceInfo as unknown[]) ||
      [];
    res.json({
      records: Array.isArray(records) ? records : [records],
      total: Array.isArray(records) ? records.length : 1,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete("/hik/devices/:id/faces/:employeeNo", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.query.fdid as string) || "1";
    const result = await client.deleteFace(paramStr(req.params.employeeNo), fdid);
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/faces/libraries", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.getFaceLibraries();
    res.json({ data: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/fingerprints/capabilities", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.getBiometricCapabilities();
    res.json({
      supported: result.status === 200,
      data: result.data,
      raw: result.raw,
    });
  } catch (err) {
    res.json({ supported: false, error: (err as Error).message });
  }
});

/* ── User provisioning ─────────────────────────────────────────────────────── */

router.post("/hik/devices/:id/users", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { employeeNo, name, startDate, endDate } = req.body;
    if (!employeeNo || !name) {
      return void res.status(400).json({ error: "employeeNo and name are required" });
    }
    const result = await client.createUser({ employeeNo, name, startDate, endDate });
    res.json({ success: result.status === 200, result: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Face photo upload — supports JSON body OR multipart/form-data ─────────── */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const multerSingle = upload.single("photo") as any;

router.post("/hik/devices/:id/faces", async (req: Request, res: Response, next) => {
  if (req.is("multipart/form-data")) {
    multerSingle(req, res, next);
  } else {
    next();
  }
}, async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.body?.fdid as string | undefined) || "1";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const multerFile = (req as any).file as { buffer: Buffer } | undefined;
    let employeeNo: string;
    let photoBase64: string;

    if (multerFile) {
      employeeNo = (req.body?.employeeNo as string | undefined) || "";
      photoBase64 = multerFile.buffer.toString("base64");
    } else {
      ({ employeeNo, photoBase64 } = req.body as { employeeNo: string; photoBase64: string });
    }

    if (!employeeNo || !photoBase64) {
      return void res.status(400).json({ error: "employeeNo and photo (base64 or file) are required" });
    }
    const members = await readAllMembers();
    const member = members.find((m) => m.employeeNo === employeeNo) as
      | Record<string, string>
      | undefined;
    const result = await client.uploadFaceBase64(employeeNo, photoBase64, fdid, member?.name);
    res.json({ success: result.status === 200, result: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get(
  "/hik/members/:memberId/devices/:deviceId/face-photo",
  async (req: Request, res: Response): Promise<void> => {
    if (!requireLocalSyncUser(req, res)) return;

    try {
      const memberId = paramStr(req.params.memberId);
      const deviceId = paramStr(req.params.deviceId);
      const members = await readAllMembers();
      const member = members.find(
        (candidate) => candidate.id === memberId || candidate.employeeNo === memberId,
      );

      if (!member) {
        res.status(404).json({ error: "Member not found" });
        return;
      }

      const employeeNo = member.employeeNo;
      if (typeof employeeNo !== "string" || !employeeNo.trim()) {
        res.status(404).json({ error: "Member has no employee number for terminal face lookup" });
        return;
      }
      if (employeeNo !== JOHN_TERMINAL_FACE_EMPLOYEE_NO) {
        res.status(403).json({ error: "This read-only terminal diagnostic is restricted to John Soretire (MBR15769)" });
        return;
      }

      const { client, device } = await getClient(deviceId);
      if (device.host !== JOHN_TERMINAL_FACE_DEVICE_IP) {
        res.status(403).json({
          error: `This read-only diagnostic is restricted to the local terminal at ${JOHN_TERMINAL_FACE_DEVICE_IP}`,
        });
        return;
      }

      const diagnostic = await withDeviceLock(device.id, async () => {
        const imageRead = await client.readFacePictureDiagnostic(employeeNo);
        if (imageRead.photo) return { imageRead, faceLookup: undefined, searchError: undefined };

        try {
          const faceSearch = await client.searchFaces(employeeNo, "1");
          return {
            imageRead,
            faceLookup: summarizeExactFaceSearch(employeeNo, faceSearch),
            searchError: undefined,
          };
        } catch (error) {
          return {
            imageRead,
            faceLookup: undefined,
            searchError: error instanceof Error ? error.message : String(error),
          };
        }
      });

      if (!diagnostic.imageRead.photo) {
        const faceLookup = diagnostic.faceLookup;
        res.status(502).json({
          error: formatFaceReadbackDiagnostic(
            diagnostic.imageRead,
            faceLookup,
            diagnostic.searchError,
          ),
          diagnostic: {
            employeeNo,
            terminalIp: device.host,
            imageRead: {
              ...(diagnostic.imageRead.status !== undefined
                ? { httpStatus: diagnostic.imageRead.status }
                : {}),
              ...(diagnostic.imageRead.contentType
                ? { contentType: diagnostic.imageRead.contentType }
                : {}),
              ...(diagnostic.imageRead.byteLength !== undefined
                ? { byteLength: diagnostic.imageRead.byteLength }
                : {}),
              reason: diagnostic.imageRead.reason,
            },
            ...(faceLookup ? { faceLookup } : {}),
            ...(diagnostic.searchError ? { searchError: diagnostic.searchError } : {}),
          },
        });
        return;
      }

      res
        .status(200)
        .set("Content-Type", "image/jpeg")
        .set("Cache-Control", "no-store")
        .set("X-Content-Type-Options", "nosniff")
        .send(diagnostic.imageRead.photo);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  },
);

/* ── Bulk member sync to all devices ──────────────────────────────────────── */

router.post("/hik/members/:memberId/sync-to-devices", async (req: Request, res: Response) => {
  const devices = await loadDevices();
  if (!devices.length) {
    return void res.status(502).json({
      results: [],
      success: false,
      error: "No Hikvision devices configured — add a device in Access Control first",
    });
  }
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) {
    return void res.status(404).json({ error: "Member not found" });
  }

  const { photoBase64: bodyPhoto, cardType, facePhotoSource } = req.body as {
    photoBase64?: string;
    cardType?: string;
    facePhotoSource?: string;
  };
  if (facePhotoSource !== undefined && facePhotoSource !== "member-profile") {
    res.status(400).json({ error: "Unsupported face photo source" });
    return;
  }
  // Use card from request body OR from stored member credential
  const cardNo: string | undefined = (req.body as { cardNo?: string }).cardNo ?? (member.cardNo as string | undefined);

  // Use face photo from request body, OR persisted face file on disk,
  // OR the member's Cloudinary photo (captured during onboarding, QR
  // registration, or Face ID enrollment).
  const faceFilePath = path.join(FACES_DIR, `${member.employeeNo}.jpg`);
  const preferMemberProfile = facePhotoSource === "member-profile";
  let cachedPhoto: string | undefined;
  let profilePhoto: string | undefined;
  if (preferMemberProfile) {
    if (typeof member.photoUrl !== "string" || !member.photoUrl.trim()) {
      res.status(422).json({
        error: "The approved member has no profile photo; no terminal changes were made.",
      });
      return;
    }
    profilePhoto = await fetchPhotoAsBase64(member.photoUrl);
    if (!profilePhoto) {
      res.status(502).json({
        error: "Could not load the approved member profile photo; no terminal changes were made.",
      });
      return;
    }
  } else {
    if (!bodyPhoto && fs.existsSync(faceFilePath)) {
      cachedPhoto = fs.readFileSync(faceFilePath).toString("base64");
    }
    if (!bodyPhoto && !cachedPhoto && member.photoUrl) {
      profilePhoto = await fetchPhotoAsBase64(member.photoUrl);
    }
  }
  const selectedPhoto = selectMemberFacePhoto({
    requestPhoto: bodyPhoto,
    cachedPhoto,
    profilePhoto,
    ...(preferMemberProfile ? { preferredSource: "member-profile" as const } : {}),
  });
  const photoBase64 = selectedPhoto?.photoBase64;

  const results: { deviceId: string; deviceName: string; userPush: boolean; cardPush?: boolean; facePush?: boolean; error?: string }[] = [];

  for (const device of devices) {
    const r: (typeof results)[0] = { deviceId: device.id, deviceName: device.name, userPush: false };
    try {
      const client = new HikvisionClient(runtimeDevice(device));

      // 1. Create user record on device
      const userRes = await client.createUser({
        employeeNo: member.employeeNo,
        name: member.name,
        startDate: member.startDate,
        endDate: member.endDate,
      });
      r.userPush = userRes.status === 200;
      if (!r.userPush) r.error = describeHikError(userRes);

      // 2. Push RFID card if available
      if (cardNo) {
        const cardRes = await client.addCard({
          employeeNo: member.employeeNo,
          cardNo,
          cardType: cardType || "normalCard",
          leaderCard: "0",
          startDate: member.startDate || new Date().toISOString().slice(0, 10),
          endDate: member.endDate || new Date(Date.now() + 31536000000).toISOString().slice(0, 10),
        });
        r.cardPush = cardRes.status === 200;
        if (!r.cardPush) r.error = describeHikError(cardRes);
      }

      // 3. Push face photo if provided (requires the user to already exist
      // on the device — createUser above must have succeeded first).
      // A short settle delay after the user/card writes avoids a real
      // DS-K1T-series quirk where an immediate face upload right after a
      // user/card write can get rejected with an empty 503 response.
      if (photoBase64 && r.userPush) {
        await new Promise((res) => setTimeout(res, 800));
        const faceRes = await client.uploadFaceBase64(member.employeeNo, photoBase64, "1", member.name);
        r.facePush = isHikvisionResponseSuccessful(faceRes);
        if (!r.facePush) {
          const body = faceRes.data?.ResponseStatus;
          const status = body && typeof body === "object"
            ? body as Record<string, unknown>
            : faceRes.data;
          const detail = status?.errorMsg ?? status?.subStatusCode ?? status?.statusString;
          r.error = faceRes.status >= 200 && faceRes.status < 300 && detail
            ? `Face upload was not accepted: ${String(detail)}`
            : describeHikError(faceRes);
        }
      }
    } catch (err) {
      r.error = (err as Error).message;
    }
    results.push(r);
  }

  // Persist credential metadata back to member record and save face file to disk
  const anySynced = results.some((r) => r.userPush);
  if (anySynced) {
    const patch: Record<string, unknown> = { lastSyncedAt: new Date().toISOString() };
    if (cardNo) patch.cardNo = cardNo;
    const anyFaceSynced = results.some((r) => r.facePush);
    if (photoBase64 && anyFaceSynced) {
      // Save face photo to disk for future re-sync without re-upload
      // Strip data URL prefix (data:image/jpeg;base64,...) before writing raw bytes
      try {
        const pureB64 = photoBase64.includes(",") ? photoBase64.split(",")[1] : photoBase64;
        fs.mkdirSync(FACES_DIR, { recursive: true });
        fs.writeFileSync(faceFilePath, Buffer.from(pureB64, "base64"));
      } catch { /* non-fatal */ }
      patch.hasFaceEnrolled = true;

      // Also upload to Cloudinary for permanent cloud storage of face photo,
      // unless we already sourced the photo from the member's existing
      // Cloudinary photoUrl (no need to re-upload the same image).
      if (bodyPhoto && isCloudinaryConfigured()) {
        try {
          const cloudResult = await uploadToCloudinary(
            bodyPhoto,
            `member_${member.employeeNo}`,
            "deffizzy-gym/members"
          );
          if (cloudResult) patch.photoUrl = cloudResult.url;
        } catch { /* non-fatal — disk copy is the fallback */ }
      }
    }
    await patchMember(member.employeeNo, patch);
  }

  // Determine whether the credentials the caller actually asked to sync made
  // it onto at least one device. A device being unreachable/erroring should
  // NEVER be reported to the client as a success — that silently hides
  // failures (e.g. member "enrolled" in the UI but nothing on the physical
  // device, and hasFaceEnrolled never actually gets set).
  const anyUserSynced = results.some((r) => r.userPush);
  const faceRequested = !!photoBase64;
  const cardRequested = !!cardNo;
  const faceOk = !faceRequested || results.some((r) => r.facePush);
  const cardOk = !cardRequested || results.some((r) => r.cardPush);
  const success = anyUserSynced && faceOk && cardOk;

  let error: string | undefined;
  if (!success) {
    const deviceErrors = results
      .filter((r) => r.error)
      .map((r) => `${r.deviceName}: ${r.error}`)
      .join("; ");
    if (!anyUserSynced) {
      error = deviceErrors
        ? `Could not reach any device (${deviceErrors})`
        : "Could not reach any configured device";
    } else if (faceRequested && !faceOk) {
      error = deviceErrors
        ? `Face photo was not accepted by any device (${deviceErrors})`
        : "Face photo was not accepted by any device";
    } else if (cardRequested && !cardOk) {
      error = deviceErrors
        ? `Card was not accepted by any device (${deviceErrors})`
        : "Card was not accepted by any device";
    }
  }

  res.status(success ? 200 : 502).json({
    results,
    synced: results.filter((r) => r.userPush).length,
    total: devices.length,
    success,
    ...(error ? { error } : {}),
  });
});

/* ── Member sync status across all devices ────────────────────────────────── */

router.get("/hik/members/:memberId/sync-status", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;
  const devices = await loadDevices();
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) return void res.status(404).json({ error: "Member not found" });

  const statuses: { deviceId: string; deviceName: string; online: boolean; hasCard: boolean; hasFace: boolean; hasFingerprint: boolean; error?: string }[] = [];

  for (const device of devices) {
    const s: (typeof statuses)[0] = { deviceId: device.id, deviceName: device.name, online: false, hasCard: false, hasFace: false, hasFingerprint: false };
    try {
      const client = new HikvisionClient(runtimeDevice(device));
      s.online = await client.ping();
      if (s.online) {
        const [cards, faces, fingerprints] = await Promise.allSettled([
          client.searchCards(1, 5, member.employeeNo),
          client.searchFaces(member.employeeNo),
          client.searchFingerprints(member.employeeNo),
        ]);
        if (cards.status === "fulfilled") {
          const cs = cards.value.data?.CardInfoSearch as Record<string, unknown> | undefined;
          s.hasCard = ((cs?.totalMatches as number) || 0) > 0;
        }
        if (faces.status === "fulfilled") {
          const fd = faces.value.data as Record<string, unknown> | undefined;
          // Hikvision face response shapes vary by firmware — check all known paths
          const fr = (fd?.FaceDataRecord ?? fd?.FaceInfo ?? fd?.FaceData) as unknown[] | undefined;
          const totalMatches = (fd?.FaceDataSearch as Record<string, unknown> | undefined)?.totalMatches;
          s.hasFace =
            (Array.isArray(fr) && fr.length > 0) ||
            (typeof totalMatches === "number" && totalMatches > 0);
        }
        if (fingerprints.status === "fulfilled" && fingerprints.value.status === 200) {
          const fp = fingerprints.value.data;
          const records = fp.FingerPrintInfo as unknown[] | undefined;
          const search = fp.FingerPrintSearch as Record<string, unknown> | undefined;
          s.hasFingerprint =
            (Array.isArray(records) && records.length > 0) ||
            (typeof search?.totalMatches === "number" && search.totalMatches > 0);
        }
      }
    } catch (err) {
      s.error = (err as Error).message;
    }
    statuses.push(s);
  }

  res.json({ statuses, employeeNo: member.employeeNo, memberName: member.name });
});

/* ── Bulk sync all active members to a single device ────────────────────────── */

type BulkSyncRow = {
  employeeNo: string;
  name: string;
  pushed: boolean;
  cardPushed?: boolean;
  facePushed?: boolean;
  error?: string;
};

type BulkSyncSummary = {
  deviceId: string;
  deviceName: string;
  results: BulkSyncRow[];
  pushed: number;
  failed: number;
  total: number;
};

function localSyncFailures(results: BulkSyncRow[]): LocalSyncFailure[] {
  return results
    .filter((row) => !row.pushed || row.cardPushed === false || row.facePushed === false)
    .map((row) => ({
      employeeNo: row.employeeNo,
      name: row.name,
      userPushed: row.pushed,
      ...(row.cardPushed !== undefined ? { cardPushed: row.cardPushed } : {}),
      ...(row.facePushed !== undefined ? { facePushed: row.facePushed } : {}),
      error: row.error || (!row.pushed ? "Member push failed" : "One or more member credentials failed"),
    }));
}

async function recordLocalSyncHistory(input: {
  operator: TokenPayload;
  deviceId: string;
  deviceName: string;
  startedAt: Date;
  completedAt: Date;
  result?: BulkSyncSummary;
  error?: string;
}): Promise<void> {
  const results = input.result?.results ?? [];
  const failures = localSyncFailures(results);
  const status = input.error
    ? "failed"
    : failures.length === 0
      ? "success"
      : input.result?.pushed
        ? "partial"
        : "failed";

  await db.insert(localSyncHistoryTable).values({
    id: crypto.randomUUID(),
    operatorUserId: input.operator.userId,
    operatorUsername: input.operator.username,
    operatorName: input.operator.name,
    operatorRole: input.operator.role,
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    status,
    total: input.result?.total ?? 0,
    pushed: input.result?.pushed ?? 0,
    failed: input.result?.failed ?? 0,
    cardsPushed: results.filter((row) => row.cardPushed === true).length,
    facesPushed: results.filter((row) => row.facePushed === true).length,
    failures,
    error: input.error ?? null,
  });
}

async function pushActiveMembersToDevice(deviceId: string): Promise<BulkSyncSummary> {
  return withDeviceLock(deviceId, async () => {
    const { client, device } = await getClient(deviceId);
    const allMembers = await readAllMembers() as Array<Record<string, string>>;
    const now = new Date();
    const activeMembers = allMembers.filter((m) => {
      if (!m.endDate) return true;
      return new Date(m.endDate) >= now;
    });

    const results: BulkSyncRow[] = [];

    for (const member of activeMembers) {
      const r: BulkSyncRow = { employeeNo: member.employeeNo, name: member.name, pushed: false };
      try {
        const userRes = await client.createUser({
          employeeNo: member.employeeNo,
          name: member.name,
          startDate: member.startDate,
          endDate: member.endDate,
        });
        r.pushed = userRes.status === 200;
        if (!r.pushed) r.error = describeHikError(userRes);

        if (member.cardNo) {
          const cardRes = await client.addCard({
            employeeNo: member.employeeNo,
            cardNo: member.cardNo,
            cardType: "normalCard",
            leaderCard: "0",
            startDate: member.startDate || now.toISOString().slice(0, 10),
            endDate: member.endDate || new Date(now.getTime() + 31536000000).toISOString().slice(0, 10),
          });
          r.cardPushed = cardRes.status === 200;
          if (!r.cardPushed) r.error = describeHikError(cardRes);
        }

        const faceFilePath = path.join(FACES_DIR, `${member.employeeNo}.jpg`);
        let photoB64: string | undefined;
        if (fs.existsSync(faceFilePath)) {
          photoB64 = fs.readFileSync(faceFilePath).toString("base64");
        } else if (member.photoUrl) {
          photoB64 = await fetchPhotoAsBase64(member.photoUrl);
        }
        // Face upload requires the user to already exist on the device. A short
        // settle delay avoids the DS-K1T empty-503 race after user/card writes.
        if (photoB64 && r.pushed) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          const faceRes = await client.uploadFaceBase64(member.employeeNo, photoB64, "1", member.name);
          r.facePushed = faceRes.status === 200;
          if (!r.facePushed) r.error = describeHikError(faceRes);
          if (r.facePushed) {
            try {
              const pureB64 = photoB64.includes(",") ? photoB64.split(",")[1] : photoB64;
              fs.mkdirSync(FACES_DIR, { recursive: true });
              fs.writeFileSync(faceFilePath, Buffer.from(pureB64, "base64"));
            } catch { /* non-fatal */ }
            await patchMember(member.employeeNo, { hasFaceEnrolled: true });
          }
        }

        if (r.pushed) {
          await patchMember(member.employeeNo, { lastSyncedAt: new Date().toISOString() });
        }
      } catch (err) {
        r.error = (err as Error).message;
      }
      results.push(r);
    }

    return {
      deviceId: device.id,
      deviceName: device.name,
      results,
      pushed: results.filter((r) => r.pushed).length,
      failed: results.filter((r) => !r.pushed || r.cardPushed === false || r.facePushed === false).length,
      total: results.length,
    };
  });
}

router.post("/hik/devices/:id/bulk-sync", async (req: Request, res: Response) => {
  try {
    res.json(await pushActiveMembersToDevice(paramStr(req.params.id)));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Restricted LAN-only sync for the front-desk workstation ──────────────── */

router.get("/hik/local-sync-history", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;

  const requestedLimit = Number(req.query.limit);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(Math.floor(requestedLimit), 100)
    : 25;
  const from = typeof req.query.from === "string" ? req.query.from : "";
  const to = typeof req.query.to === "string" ? req.query.to : "";
  const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
  const operator = typeof req.query.operator === "string" ? req.query.operator.trim() : "";
  const status = typeof req.query.status === "string" &&
    ["success", "partial", "failed"].includes(req.query.status)
    ? req.query.status
    : "";
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : "";
  const filters = [];

  if (from) {
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    if (!Number.isNaN(fromDate.getTime())) filters.push(sql`${localSyncHistoryTable.startedAt} >= ${fromDate}`);
  }
  if (to) {
    const toDate = new Date(`${to}T00:00:00.000Z`);
    if (!Number.isNaN(toDate.getTime())) {
      toDate.setUTCDate(toDate.getUTCDate() + 1);
      filters.push(sql`${localSyncHistoryTable.startedAt} < ${toDate}`);
    }
  }
  if (deviceId) filters.push(eq(localSyncHistoryTable.deviceId, deviceId));
  if (operator) {
    const pattern = `%${operator.replace(/[%_]/g, "\\$&")}%`;
    filters.push(sql`(
      ${localSyncHistoryTable.operatorName} ILIKE ${pattern} ESCAPE '\\'
      OR ${localSyncHistoryTable.operatorUsername} ILIKE ${pattern} ESCAPE '\\'
    )`);
  }
  if (status) filters.push(eq(localSyncHistoryTable.status, status as "success" | "partial" | "failed"));
  if (cursor) {
    const separator = cursor.lastIndexOf("|");
    const cursorDate = separator === -1 ? cursor : cursor.slice(0, separator);
    const cursorId = separator === -1 ? "" : cursor.slice(separator + 1);
    const parsedCursorDate = new Date(cursorDate);
    if (!Number.isNaN(parsedCursorDate.getTime())) {
      filters.push(cursorId
        ? sql`(
            ${localSyncHistoryTable.startedAt} < ${parsedCursorDate}
            OR (
              ${localSyncHistoryTable.startedAt} = ${parsedCursorDate}
              AND ${localSyncHistoryTable.id} < ${cursorId}
            )
          )`
        : sql`${localSyncHistoryTable.startedAt} < ${parsedCursorDate}`);
    }
  }

  try {
    const rows = await db
      .select()
      .from(localSyncHistoryTable)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(localSyncHistoryTable.startedAt), desc(localSyncHistoryTable.id))
      .limit(limit);

    res.json({
      history: rows.map((row) => ({
        id: row.id,
        operator: {
          userId: row.operatorUserId,
          username: row.operatorUsername,
          name: row.operatorName,
          role: row.operatorRole,
        },
        deviceId: row.deviceId,
        deviceName: row.deviceName,
        startedAt: row.startedAt.toISOString(),
        completedAt: row.completedAt.toISOString(),
        status: row.status,
        total: row.total,
        pushed: row.pushed,
        failed: row.failed,
        cardsPushed: row.cardsPushed,
        facesPushed: row.facesPushed,
        failures: row.failures,
        error: row.error,
      })),
      nextCursor: rows.length === limit
        ? `${rows[rows.length - 1].startedAt.toISOString()}|${rows[rows.length - 1].id}`
        : null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/local-sync/devices", async (req: Request, res: Response) => {
  if (!requireLocalSyncUser(req, res)) return;
  const devices = await loadDevices();
  res.json({
    devices: devices.map((device) => ({
      id: device.id,
      name: "Local terminal",
      ready: Boolean(device.localIp),
    })),
  });
});

router.get("/local-sync/devices/:id/status", async (req: Request, res: Response) => {
  if (!requireLocalSyncUser(req, res)) return;
  const id = paramStr(req.params.id);
  try {
    await withDeviceLock(id, async () => {
      const { client, device } = await getClient(id);
      const info = await client.getDeviceInfo();
      const di = info.data?.DeviceInfo as Record<string, unknown> | undefined;
      res.json({
        online: info.status === 200,
        deviceName: (di?.deviceName as string) || device.name,
        model: (di?.model as string) || "Unknown",
        error: info.status === 200 ? undefined : describeHikError(info),
      });
    });
  } catch (err) {
    res.json({ online: false, error: (err as Error).message });
  }
});

router.post("/local-sync/devices/:id/push-members", async (req: Request, res: Response) => {
  const operator = requireLocalSyncUser(req, res);
  if (!operator) return;
  const startedAt = new Date();
  const deviceId = paramStr(req.params.id);
  let result: BulkSyncSummary;
  try {
    result = await pushActiveMembersToDevice(deviceId);
  } catch (err) {
    const message = (err as Error).message;
    await recordLocalSyncHistory({
      operator,
      deviceId,
      deviceName: "Unknown terminal",
      startedAt,
      completedAt: new Date(),
      error: message,
    }).catch((historyErr) => {
      console.error("[hikvision] Could not record failed local sync", historyErr);
    });
    res.status(500).json({ error: message });
    return;
  }

  try {
    await recordLocalSyncHistory({
      operator,
      deviceId: result.deviceId,
      deviceName: result.deviceName,
      startedAt,
      completedAt: new Date(),
      result,
    });
  } catch (historyErr) {
    console.error("[hikvision] Could not record local sync", historyErr);
    res.status(500).json({
      error: "Sync completed, but its audit record could not be saved",
      result,
    });
    return;
  }

  res.status(result.failed ? 502 : 200).json(result);
});

router.post("/local-sync/john-face/push", async (req: Request, res: Response): Promise<void> => {
  if (!requireLocalSyncUser(req, res)) return;
  if (process.env.HIKVISION_LOCAL_MODE !== "true") {
    res.status(409).json({ error: "John’s face can only be pushed from the configured staff-PC local terminal." });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => key !== "expectedProfilePhotoUrl") ||
    typeof body.expectedProfilePhotoUrl !== "string"
  ) {
    res.status(400).json({ error: "The saved profile photo reference is required." });
    return;
  }

  try {
    const [member] = await db
      .select()
      .from(membersTable)
      .where(eq(membersTable.employeeNo, JOHN_LOCAL_FACE_EMPLOYEE_NO))
      .limit(1);
    if (!member) {
      res.status(404).json({ error: "John (MBR15769) was not found; no terminal changes were made." });
      return;
    }

    if (
      typeof member.photoUrl !== "string" ||
      !member.photoUrl.trim() ||
      body.expectedProfilePhotoUrl !== member.photoUrl
    ) {
      res.status(409).json({
        error: "John’s saved profile photo is missing or has changed. Refresh Face ID and review the photo before pushing.",
      });
      return;
    }

    const localDevices = (await loadDevices()).flatMap((device) => {
      try {
        return [runtimeDevice(device)];
      } catch {
        return [];
      }
    });
    const device = selectJohnLocalFaceTarget(localDevices);
    if (device.host !== JOHN_LOCAL_FACE_TERMINAL_HOST || device.protocol !== "http") {
      res.status(409).json({ error: "The selected device is not the approved local terminal." });
      return;
    }
    await validateNetworkUrl(`${device.protocol}://${device.host}:${device.port}`);

    const result = await pushJohnProfileFaceOnly({
      employeeNo: member.employeeNo,
      memberName: member.name,
      profilePhotoUrl: member.photoUrl,
      terminal: device,
      loadProfilePhoto: fetchPhotoAsBase64,
      uploadFace: (employeeNo, photoBase64, memberName) =>
        withDeviceLock(device.id, () =>
          new HikvisionClient(device).uploadFaceBase64(employeeNo, photoBase64, "1", memberName),
        ),
    });

    if (!isHikvisionResponseSuccessful(result)) {
      res.status(502).json({
        success: false,
        error: `The terminal did not accept John’s face photo: ${describeHikError(result)}`,
      });
      return;
    }

    res.json({
      success: true,
      employeeNo: JOHN_LOCAL_FACE_EMPLOYEE_NO,
      deviceName: device.name,
      terminalHost: JOHN_LOCAL_FACE_TERMINAL_HOST,
      operation: "face-only",
    });
  } catch (error) {
    const status = error instanceof JohnLocalFacePushError ? error.statusCode : 500;
    res.status(status).json({ success: false, error: (error as Error).message });
  }
});

/* ── Push fingerprint template to all devices ────────────────────────────────── */

router.post("/hik/members/:memberId/fingerprint-to-devices", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;
  const devices = await loadDevices();
  if (!devices.length) {
    return void res.json({ results: [], message: "No devices configured" });
  }
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) return void res.status(404).json({ error: "Member not found" });

  const { templateBase64, fingerNo, fingerType } = req.body as {
    templateBase64: string;
    fingerNo?: number;
    fingerType?: string;
  };
  const template = validateFingerprintTemplate(templateBase64);
  if (!template.valid) return void res.status(400).json({ error: template.error });
  if (fingerNo !== undefined && (!Number.isInteger(fingerNo) || fingerNo < 1 || fingerNo > 10)) {
    return void res.status(400).json({ error: "fingerNo must be an integer from 1 to 10" });
  }
  if (fingerType !== undefined && fingerType !== "normalFP") {
    return void res.status(400).json({ error: "Unsupported fingerprint type" });
  }

  const results: { deviceId: string; deviceName: string; pushed: boolean; error?: string }[] = [];
  for (const device of devices) {
    const r: (typeof results)[0] = { deviceId: device.id, deviceName: device.name, pushed: false };
    try {
      await withDeviceLock(device.id, async () => {
        const client = new HikvisionClient(runtimeDevice(device));

        // DS-K1T terminals reject fingerprints for an employee number that
        // has not first been created on the device. Upsert the member here so
        // staff can enroll a fingerprint directly from the fingerprint screen,
        // even when the member has never been synced before.
        let userRes: Awaited<ReturnType<typeof client.createUser>> | undefined;
        let userSetupError: string | undefined;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
          try {
            userRes = await client.createUser({
              employeeNo: member.employeeNo,
              name: member.name,
              startDate: member.startDate,
              endDate: member.endDate,
            });
            if (userRes.status === 200) break;
            userSetupError = describeHikError(userRes);
            if (![401, 502, 503, 504].includes(userRes.status)) break;
          } catch (error) {
            userSetupError = error instanceof Error ? error.message : "Terminal connection failed";
          }
        }
        if (userRes?.status !== 200) {
          r.error = `Member setup failed: ${userSetupError || "Terminal did not accept the member"}`;
          return;
        }

        // The device may acknowledge the user write before its biometric
        // store can reference it. Give it a moment, then retry only the
        // transient responses observed on DS-K1T terminals.
        await new Promise((resolve) => setTimeout(resolve, 500));
        let fpRes: Awaited<ReturnType<typeof client.addFingerprint>> | undefined;
        let fingerprintError: string | undefined;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
          try {
            fpRes = await client.addFingerprint({
              employeeNo: member.employeeNo,
              fingerData: template.value,
              fingerType: fingerType || "normalFP",
              fingerID: fingerNo ?? 1,
            });
            if (fpRes.status === 200) break;
            fingerprintError = describeHikError(fpRes);
            if (![401, 502, 503, 504].includes(fpRes.status)) break;
          } catch (error) {
            fingerprintError = error instanceof Error ? error.message : "Terminal connection failed";
          }
        }

        r.pushed = fpRes?.status === 200;
        if (!r.pushed) r.error = fingerprintError || "Fingerprint was not accepted by the terminal";
      });
    } catch (err) {
      r.error = (err as Error).message;
    }
    results.push(r);
  }

  if (results.some((r) => r.pushed)) {
    await patchMember(member.employeeNo, {
      hasFingerprintEnrolled: true,
      lastSyncedAt: new Date().toISOString(),
    });
  }

  const pushed = results.filter((r) => r.pushed).length;
  const error = pushed === devices.length
    ? undefined
    : results
      .filter((result) => !result.pushed)
      .map((result) => `${result.deviceName}: ${result.error || "Fingerprint was not accepted"}`)
      .join("; ");
  res.status(pushed === devices.length ? 200 : 502).json({
    results,
    pushed,
    total: devices.length,
    ...(error ? { error } : {}),
  });
});

/* ── Trigger fingerprint capture on device ──────────────────────────────────── */

router.post("/hik/devices/:id/fingerprints/capture", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { employeeNo, fingerNo } = req.body as { employeeNo: string; fingerNo?: number };
    if (!employeeNo) {
      return void res.status(400).json({ error: "employeeNo is required" });
    }
    // Hikvision ISAPI: trigger device to enter fingerprint capture mode for this user
    const result = await client._request(
      "PUT",
      "/ISAPI/AccessControl/CaptureFingerPrint?format=json",
      { CaptureFingerPrint: { employeeNo, fingerNo: fingerNo ?? 0 } },
    );
    res.json({
      triggered: result.status === 200,
      message: result.status === 200
        ? "Device is now in fingerprint capture mode. Ask member to place finger on the terminal sensor."
        : "Device did not acknowledge — check that member is provisioned on this device first.",
      result: result.data,
      raw: result.raw,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /hikvision/sync-data — members with Cloudinary photos pending Hikvision sync ── */
router.get("/hikvision/sync-data", async (_req: Request, res: Response) => {
  const rows = await db.select({
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    startDate: membersTable.startDate,
    endDate: membersTable.endDate,
    photoUrl: membersTable.photoUrl,
    hasFaceEnrolled: membersTable.hasFaceEnrolled,
  }).from(membersTable);

  const pending = rows
    .filter((m) => m.photoUrl && !m.hasFaceEnrolled)
    .map((m) => ({
      employeeNo: m.employeeNo,
      name: m.name,
      startDate: m.startDate,
      endDate: m.endDate,
      photoUrl: m.photoUrl as string,
    }));

  res.json({ members: pending, total: pending.length });
});

/* ── POST /hikvision/mark-synced — called by hikvision_sync.py after successful device push ── */
router.post("/hikvision/mark-synced", async (req: Request, res: Response) => {
  const { employeeNo } = req.body as { employeeNo?: string };
  if (!employeeNo) return void res.status(400).json({ error: "employeeNo is required" });

  const rows = await db.select({ id: membersTable.id }).from(membersTable)
    .where(eq(membersTable.employeeNo, employeeNo)).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Member not found" });

  await db.update(membersTable).set({
    hasFaceEnrolled: true,
    lastSyncedAt: new Date().toISOString(),
    updatedAt: new Date(),
  }).where(eq(membersTable.employeeNo, employeeNo));

  res.json({ success: true, employeeNo, hasFaceEnrolled: true });
});

/* ── Reset all device members to Long-Term (no fake expiry dates) ────────── */
router.post("/hik/devices/:id/reset-validity", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const users = await client.getAllUsers() as Record<string, unknown>[];
    let fixed = 0, failed = 0;
    for (const u of users) {
      const empNo = String(u.employeeNo ?? "");
      if (!empNo) continue;
      // Look up matching app member for real dates
      const [appMember] = await db
        .select({ startDate: membersTable.startDate, endDate: membersTable.endDate })
        .from(membersTable)
        .where(eq(membersTable.employeeNo, empNo))
        .limit(1);
      const startDate = appMember?.startDate || undefined;
      const endDate   = appMember?.endDate   || undefined;
      try {
        await client.assignDoorPermission(empNo, { startDate, endDate });
        fixed++;
      } catch { failed++; }
    }
    res.json({ fixed, failed, total: users.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Sync face photos from device → Cloudinary ───────────────────────────── */
router.post("/hik/devices/:id/sync-faces", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const allMembers = await readAllMembers() as Array<Record<string, string>>;
    // Only process members that don't already have a Cloudinary photo URL
    const needsFace = allMembers.filter((m) => !m.photoUrl);

    let synced = 0, failed = 0, skipped = 0;
    for (const member of needsFace) {
      const buf = await client.downloadFacePicture(member.employeeNo);
      if (!buf) { skipped++; continue; }
      try {
        if (isCloudinaryConfigured()) {
          const b64 = buf.toString("base64");
          const result = await uploadToCloudinary(b64, `face_${member.employeeNo}`, "deffizzy-gym/faces");
          if (result) {
            await patchMember(member.employeeNo, { photoUrl: result.url, hasFaceEnrolled: true });
            synced++;
          } else { failed++; }
        } else {
          // No Cloudinary — cache to disk so future syncs can push it back
          fs.mkdirSync(FACES_DIR, { recursive: true });
          fs.writeFileSync(path.join(FACES_DIR, `${member.employeeNo}.jpg`), buf);
          await patchMember(member.employeeNo, { hasFaceEnrolled: true });
          synced++;
        }
      } catch { failed++; }
    }
    res.json({ synced, failed, skipped, total: needsFace.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Pull historical access events from device → attendance DB ───────────── */
router.post("/hik/devices/:id/pull-history", async (req: Request, res: Response) => {
  try {
    const { client, device } = await getClient(paramStr(req.params.id));
    const now = new Date();
    const yearsBack = Number((req.body as Record<string, unknown>)?.years ?? 1);
    const oneYearAgo = new Date(now.getTime() - yearsBack * 365 * 24 * 60 * 60 * 1000);
    const startTime = oneYearAgo.toISOString().replace("Z", "+00:00");
    const endTime   = now.toISOString().replace("Z", "+00:00");

    let inserted = 0, skipped = 0, page = 1;
    const MAX_PAGES = 200; // cap at 20,000 events

    while (page <= MAX_PAGES) {
      const hikRes = await client.searchEvents({ startTime, endTime, page, pageSize: 100 });
      const acsEvent = hikRes.data?.AcsEvent as Record<string, unknown> | undefined;
      // DS-K1T returns InfoList; some firmware uses AcsEventInfo
      const infoList = (acsEvent?.InfoList ?? acsEvent?.AcsEventInfo ?? []) as Record<string, unknown>[];
      if (!infoList.length) break;

      for (const ev of infoList) {
        const acs = ((ev.AccessControllerEvent ?? ev.CardHolderTrafficEvent ?? {}) as Record<string, unknown>);
        const empNo = String(acs.employeeNoString ?? acs.employeeNo ?? ev.employeeNoString ?? ev.employeeNo ?? "");
        if (!empNo) { skipped++; continue; }

        const ts = String(ev.dateTime ?? acs.time ?? ev.time ?? "");
        const timestamp = ts ? new Date(ts) : null;
        if (!timestamp || isNaN(timestamp.getTime())) { skipped++; continue; }

        const rawDir = String(acs.flapsDirection ?? acs.type ?? "").toLowerCase();
        const direction =
          rawDir === "forward" || rawDir === "entry" || rawDir === "in" ? "entry" :
          rawDir === "backward" || rawDir === "exit" || rawDir === "out" ? "exit" : "unknown";

        try {
          await db.insert(attendanceTable).values({
            id: crypto.randomUUID(),
            timestamp,
            employeeNo: empNo,
            name: String(acs.name ?? ev.name ?? ""),
            cardNo: String(acs.cardNo ?? ev.cardNo ?? ""),
            credentialType: String(acs.currentVerifyMode ?? acs.cardType ?? ""),
            doorNo: Number(acs.doorNo ?? ev.doorNo ?? 0),
            deviceId: device.id,
            deviceName: device.name,
            direction,
            eventType: String(ev.eventType ?? ev.major ?? ""),
            membershipStatus: "synced",
            raw: ev as Record<string, unknown>,
          });
          inserted++;
        } catch { skipped++; }
      }

      const totalMatches = Number(acsEvent?.totalMatches ?? 0);
      if (infoList.length < 100 || (totalMatches > 0 && inserted + skipped >= totalMatches)) break;
      page++;
    }

    res.json({ inserted, skipped, pages: page });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
