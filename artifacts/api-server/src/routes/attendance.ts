import { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import {
  db, attendanceTable, membersTable, devicesTable,
  eq, desc, gte, and, sql,
} from "@workspace/db";
import emitter from "../lib/attendanceEmitter.js";
import { HikvisionClient } from "../lib/hikvision.js";
import { requireStaff, requireAdmin } from "../lib/security.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const LOCK_SETTINGS_FILE = path.join(DATA_DIR, "lock-settings.json");

interface LockSettings {
  enabled: boolean; restoreSecs: number; lockCmd: string; restoreCmd: string;
}

interface Member {
  employeeNo: string; name: string; endDate?: string; packageName?: string;
}

interface Device {
  id: string; name: string; host: string; port?: number;
  username: string; password: string; protocol?: "http" | "https";
}

type DBAttendance = typeof attendanceTable.$inferSelect;
type AttendancePayload = Pick<
  DBAttendance,
  | "id"
  | "timestamp"
  | "employeeNo"
  | "name"
  | "cardNo"
  | "credentialType"
  | "doorNo"
  | "deviceId"
  | "deviceName"
  | "direction"
  | "eventType"
  | "membershipStatus"
  | "membershipExpiry"
  | "memberPackage"
>;

function serializeRecord(row: AttendancePayload) {
  return {
    id: row.id,
    timestamp: row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
    employeeNo: row.employeeNo,
    name: row.name,
    cardNo: row.cardNo,
    credentialType: row.credentialType,
    doorNo: row.doorNo,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    direction: row.direction,
    eventType: row.eventType,
    membershipStatus: row.membershipStatus,
    membershipExpiry: row.membershipExpiry ?? null,
    memberPackage: row.memberPackage ?? null,
  };
}

function readLockSettings(): LockSettings {
  try { return JSON.parse(fs.readFileSync(LOCK_SETTINGS_FILE, "utf8")); }
  catch { return { enabled: false, restoreSecs: 5, lockCmd: "close", restoreCmd: "normal" }; }
}

function writeLockSettings(s: LockSettings): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCK_SETTINGS_FILE, JSON.stringify(s, null, 2));
}

async function readDevices(): Promise<Device[]> {
  const rows = await db.select().from(devicesTable);
  return rows.map((r) => ({
    id: r.id, name: r.name, host: r.host, port: r.port ?? 80,
    username: r.username, password: r.password,
    protocol: (r.protocol as "http" | "https") ?? "http",
  }));
}

async function lookupMember(employeeNo: string): Promise<Member | null> {
  const rows = await db.select({
    employeeNo: membersTable.employeeNo, name: membersTable.name,
    endDate: membersTable.endDate, packageName: membersTable.packageName,
  }).from(membersTable).where(eq(membersTable.employeeNo, employeeNo)).limit(1);
  return rows[0] ?? null;
}

function getMembershipStatus(member: Member | null): string {
  if (!member) return "not_found";
  if (!member.endDate) return "active";
  return new Date(member.endDate) >= new Date() ? "active" : "expired";
}

async function triggerAutoLock(record: ReturnType<typeof serializeRecord>): Promise<void> {
  const settings = readLockSettings();
  if (!settings.enabled) return;
  const devices = await readDevices();
  const device = devices.find((d) => d.id === record.deviceId) || devices[0];
  if (!device) return;

  const client = new HikvisionClient({
    host: device.host, port: device.port || 80,
    username: device.username, password: device.password,
    protocol: device.protocol || "http",
  });

  const doorNo = record.doorNo ?? 0;
  const lockCmd = settings.lockCmd || "close";
  const restoreCmd = settings.restoreCmd || "normal";
  const restoreSecs = Math.max(1, parseInt(String(settings.restoreSecs)) || 5);

  let lockResult: Record<string, unknown> | null = null;
  try { const r = await client.remoteControlDoor(doorNo, lockCmd); lockResult = r.data; }
  catch (err) { lockResult = { error: (err as Error).message }; }

  const denyEvent = { type: "deny", record, deviceId: device.id, deviceName: device.name, doorNo, lockCmd, lockResult, restoreSecs, timestamp: new Date().toISOString() };
  emitter.emit("deny", denyEvent);

  if (!lockResult?.error) {
    setTimeout(async () => {
      try {
        await client.remoteControlDoor(doorNo, restoreCmd);
        emitter.emit("deny", { ...denyEvent, type: "restore", lockCmd: restoreCmd, timestamp: new Date().toISOString() });
      } catch {}
    }, restoreSecs * 1000);
  }
}

function detectCredType(event: Record<string, unknown>): string {
  const vm = ((event.verifyMode as string) || "").toLowerCase();
  if (vm.includes("face") || event.faceID != null) return "face";
  if (vm.includes("finger") || vm.includes("fp")) return "fingerprint";
  if (event.cardNo) return "card";
  return "unknown";
}

function detectDirection(event: Record<string, unknown>): string {
  const s = ((event.inOutStatus as string) || "").toLowerCase();
  if (s === "entry" || s === "in" || s === "0" || s.includes("entry")) return "entry";
  if (s === "exit" || s === "out" || s === "1" || s.includes("exit")) return "exit";
  return "unknown";
}

async function buildRecord(event: Record<string, unknown>, device: Device | null) {
  // Hikvision ISAPI push events nest access-control fields under AccessControllerEvent.
  // Plain/manual POST events may have fields at the top level.
  const acs = ((event.AccessControllerEvent ?? event.CardHolderTrafficEvent ?? {}) as Record<string, unknown>);

  // employeeNoString is Hikvision's actual field name; fall back to employeeNo for manual posts
  const empNo = String(
    acs.employeeNoString ?? acs.employeeNo ??
    event.employeeNoString ?? event.employeeNo ?? ""
  );
  const member = empNo ? await lookupMember(empNo) : null;
  const membershipStatus = getMembershipStatus(member);

  // Timestamp: always use server time so that a misconfigured device clock
  // (e.g. stuck on a past year) never produces wrong dates in the log.
  // The device-reported dateTime is preserved in the deduplication key only.
  const timestamp = new Date();

  // Card number
  const cardNo = String(acs.cardNo ?? event.cardNo ?? "");

  // Name: prefer nested field, fall back to member name from DB
  const name = String(acs.name ?? event.name ?? "") || member?.name || "";

  // Credential type: Hikvision sends currentVerifyMode inside acs
  const credentialType = String(acs.currentVerifyMode ?? acs.cardType ?? event.credentialType ?? "") || detectCredType({ ...event, ...acs });

  // Door number
  const doorNo = Number(acs.doorNo ?? event.doorNo ?? 0);

  // Direction: Hikvision uses flapsDirection ("forward"=entry, "backward"=exit) or type
  const rawDir = String(acs.flapsDirection ?? acs.type ?? event.direction ?? "").toLowerCase();
  const direction =
    rawDir === "forward" || rawDir === "entry" || rawDir === "in" ? "entry" :
    rawDir === "backward" || rawDir === "exit" || rawDir === "out" ? "exit" :
    detectDirection({ ...event, ...acs });

  const eventType = String(event.eventType ?? acs.type ?? event.type ?? "");

  return {
    id: crypto.randomUUID(),
    timestamp,
    employeeNo: empNo,
    name,
    cardNo,
    credentialType,
    doorNo,
    deviceId: device?.id || String(event.deviceId ?? ""),
    deviceName: device?.name || String(acs.deviceName ?? event.deviceName ?? ""),
    direction,
    eventType,
    membershipStatus,
    membershipExpiry: member?.endDate || null,
    memberPackage: member?.packageName || null,
    raw: {},
  };
}

const seenEventKeys = new Set<string>();
setInterval(() => seenEventKeys.clear(), 3600000);

/**
 * Background poller: every `intervalMs` ms, fetch recent events from every
 * registered device and pipe them through logEvent → DB + SSE stream.
 * Deduplication is handled by seenEventKeys, so overlapping windows are safe.
 */
export function startEventPoller(intervalMs = 30_000): ReturnType<typeof setInterval> {
  async function poll() {
    const devices = await readDevices().catch(() => [] as Device[]);
    if (!devices.length) return;

    const now = new Date();
    // Look back 2× the interval to survive any momentary delay
    const since = new Date(now.getTime() - intervalMs * 2);
    const start = since.toISOString().replace("Z", "+00:00");
    const end   = now.toISOString().replace("Z", "+00:00");

    for (const device of devices) {
      try {
        const client = new HikvisionClient(device);
        const result = await client.searchEvents({ startTime: start, endTime: end, pageSize: 100 });
        const ae = result.data?.AcsEvent as Record<string, unknown> | undefined;
        const events = (ae?.InfoList ?? ae?.AcsEventInfo ?? []) as Record<string, unknown>[];
        for (const ev of events) {
          await logEvent(ev, device).catch(() => ({ status: "error" as const, message: "unknown" }));
        }
      } catch {
        // device offline or unreachable — skip silently
      }
    }
  }

  // Run immediately, then on interval
  poll().catch(() => {});
  return setInterval(() => poll().catch(() => {}), intervalMs);
}

type LogResult = { status: "inserted"; record: ReturnType<typeof serializeRecord> }
  | { status: "duplicate" }
  | { status: "not_found"; employeeNo: string }
  | { status: "error"; message: string };

export async function logEvent(event: Record<string, unknown>, device: Device | null): Promise<LogResult> {
  const acs2 = ((event.AccessControllerEvent ?? event.CardHolderTrafficEvent ?? {}) as Record<string, unknown>);
  const empNo2 = String(acs2.employeeNoString ?? acs2.employeeNo ?? event.employeeNoString ?? event.employeeNo ?? "");
  const doorNo2 = Number(acs2.doorNo ?? event.doorNo ?? 0);
  const ts2 = String(event.dateTime ?? acs2.time ?? event.time ?? event.timestamp ?? "");
  const key = `${ts2}|${empNo2}|${doorNo2}`;
  if (seenEventKeys.has(key)) return { status: "duplicate" };
  seenEventKeys.add(key);

  const record = await buildRecord(event, device);

  // Only log events for registered members — ignore unknown / unregistered entries
  if (record.membershipStatus === "not_found") return { status: "not_found", employeeNo: empNo2 };

  // Only log entry events — exits are not tracked
  if (record.direction === "exit") return { status: "duplicate" };

  await db.insert(attendanceTable).values(record);
  const serialized = serializeRecord({ ...record, timestamp: record.timestamp });
  emitter.emit("record", serialized);

  if (serialized.membershipStatus === "expired") {
    triggerAutoLock(serialized).catch(() => {});
  }
  return { status: "inserted", record: serialized };
}

const router: IRouter = Router();
router.use((req, res, next) => {
  const isAttendancePath =
    req.path === "/attendance" || req.path.startsWith("/attendance/");
  if (!isAttendancePath) {
    next();
    return;
  }

  if (
    req.path === "/attendance/stream" ||
    req.path === "/attendance/stats" ||
    /^\/attendance\/member\/[^/]+$/.test(req.path)
  ) {
    requireStaff(req, res, next);
    return;
  }
  requireAdmin(req, res, next);
});

router.get("/attendance/stats", async (_req: Request, res: Response) => {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const dayStart = new Date(`${today}T00:00:00.000Z`);
  const [todayRows, totalRows] = await Promise.all([
    db.select({
      id: attendanceTable.id,
      timestamp: attendanceTable.timestamp,
      employeeNo: attendanceTable.employeeNo,
      name: attendanceTable.name,
      cardNo: attendanceTable.cardNo,
      credentialType: attendanceTable.credentialType,
      doorNo: attendanceTable.doorNo,
      deviceId: attendanceTable.deviceId,
      deviceName: attendanceTable.deviceName,
      direction: attendanceTable.direction,
      eventType: attendanceTable.eventType,
      membershipStatus: attendanceTable.membershipStatus,
      membershipExpiry: attendanceTable.membershipExpiry,
      memberPackage: attendanceTable.memberPackage,
    }).from(attendanceTable)
      .where(gte(attendanceTable.timestamp, dayStart))
      .orderBy(desc(attendanceTable.timestamp)),
    db.select({ count: sql<number>`count(*)` }).from(attendanceTable),
  ]);
  const todayRecs = todayRows.map(serializeRecord);
  const uniqueMembers = new Set(todayRecs.map((r) => r.employeeNo).filter(Boolean)).size;
  const credCounts: Record<string, number> = {};
  todayRecs.forEach((r) => { credCounts[r.credentialType] = (credCounts[r.credentialType] || 0) + 1; });
  const topCred = Object.entries(credCounts).sort((a, b) => b[1] - a[1])[0];
  const byHour: Record<number, number> = {};
  for (let h = 0; h < 24; h++) byHour[h] = 0;
  todayRecs.forEach((r) => { const h = new Date(r.timestamp).getHours(); byHour[h] = (byHour[h] || 0) + 1; });
  const expiredToday = todayRecs.filter((r) => r.membershipStatus === "expired");
  const expiredUnique = new Set(expiredToday.map((r) => r.employeeNo)).size;
  res.json({
    checkInsToday: todayRecs.length, uniqueMembersToday: uniqueMembers,
    lastEntry: todayRecs[0] || null, topCredential: topCred ? topCred[0] : "none",
    credBreakdown: credCounts, byHour, totalAllTime: Number(totalRows[0]?.count ?? 0),
    expiredAlertsToday: expiredToday.length, expiredUniqueMembersToday: expiredUnique,
    recentExpired: expiredToday.slice(0, 5),
  });
});

router.get("/attendance/lock-settings", (_req: Request, res: Response) => {
  res.json(readLockSettings());
});

router.post("/attendance/lock-settings", (req: Request, res: Response) => {
  const current = readLockSettings();
  const updated: LockSettings = {
    enabled: typeof req.body.enabled === "boolean" ? req.body.enabled : current.enabled,
    restoreSecs: req.body.restoreSecs !== undefined ? Math.max(1, parseInt(String(req.body.restoreSecs)) || 5) : current.restoreSecs,
    lockCmd: req.body.lockCmd || current.lockCmd || "close",
    restoreCmd: req.body.restoreCmd || current.restoreCmd || "normal",
  };
  writeLockSettings(updated);
  res.json({ success: true, settings: updated });
});

router.get("/attendance/export", async (req: Request, res: Response) => {
  const { startDate, endDate, employeeNo } = req.query as Record<string, string>;
  const filters = [
    employeeNo ? eq(attendanceTable.employeeNo, employeeNo) : undefined,
    startDate ? gte(attendanceTable.timestamp, new Date(startDate)) : undefined,
    endDate ? sql`${attendanceTable.timestamp} <= ${new Date(endDate)}` : undefined,
  ].filter((filter): filter is NonNullable<typeof filter> => Boolean(filter));
  const baseQuery = db.select({
    id: attendanceTable.id,
    timestamp: attendanceTable.timestamp,
    employeeNo: attendanceTable.employeeNo,
    name: attendanceTable.name,
    cardNo: attendanceTable.cardNo,
    credentialType: attendanceTable.credentialType,
    doorNo: attendanceTable.doorNo,
    deviceId: attendanceTable.deviceId,
    deviceName: attendanceTable.deviceName,
    direction: attendanceTable.direction,
    eventType: attendanceTable.eventType,
    membershipStatus: attendanceTable.membershipStatus,
    membershipExpiry: attendanceTable.membershipExpiry,
    memberPackage: attendanceTable.memberPackage,
  }).from(attendanceTable).orderBy(desc(attendanceTable.timestamp));
  const rows = filters.length ? await baseQuery.where(and(...filters)) : await baseQuery;
  const records = rows.map(serializeRecord);
  const header = "timestamp,employeeNo,name,credentialType,direction,doorNo,deviceName,cardNo,eventType\n";
  const rows2 = records.map((r) =>
    `${r.timestamp},${r.employeeNo},"${(r.name||"").replace(/"/g,"")}",${r.credentialType},${r.direction},${r.doorNo},"${(r.deviceName||"").replace(/"/g,"")}",${r.cardNo},${r.eventType}`
  ).join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="attendance.csv"');
  res.send(header + rows2);
});

router.get("/attendance/stream", async (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

  try {
    const last10 = (await db.select({
      id: attendanceTable.id,
      timestamp: attendanceTable.timestamp,
      employeeNo: attendanceTable.employeeNo,
      name: attendanceTable.name,
      cardNo: attendanceTable.cardNo,
      credentialType: attendanceTable.credentialType,
      doorNo: attendanceTable.doorNo,
      deviceId: attendanceTable.deviceId,
      deviceName: attendanceTable.deviceName,
      direction: attendanceTable.direction,
      eventType: attendanceTable.eventType,
      membershipStatus: attendanceTable.membershipStatus,
      membershipExpiry: attendanceTable.membershipExpiry,
      memberPackage: attendanceTable.memberPackage,
    }).from(attendanceTable).orderBy(desc(attendanceTable.timestamp)).limit(10))
      .map(serializeRecord).reverse();
    last10.forEach((r) => res.write(`data: ${JSON.stringify({ type: "record", record: r })}\n\n`));
  } catch {}

  const onRecord = (record: unknown) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify({ type: "record", record })}\n\n`); };
  const onDeny = (ev: unknown) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`); };
  const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(`data: ${JSON.stringify({ type: "heartbeat", ts: new Date().toISOString() })}\n\n`); }, 15000);

  emitter.on("record", onRecord);
  emitter.on("deny", onDeny);
  req.on("close", () => { emitter.off("record", onRecord); emitter.off("deny", onDeny); clearInterval(heartbeat); res.end(); });
});

router.get("/attendance/member/:empNo", async (req: Request, res: Response) => {
  const rows = await db.select({
    id: attendanceTable.id,
    timestamp: attendanceTable.timestamp,
    employeeNo: attendanceTable.employeeNo,
    name: attendanceTable.name,
    cardNo: attendanceTable.cardNo,
    credentialType: attendanceTable.credentialType,
    doorNo: attendanceTable.doorNo,
    deviceId: attendanceTable.deviceId,
    deviceName: attendanceTable.deviceName,
    direction: attendanceTable.direction,
    eventType: attendanceTable.eventType,
    membershipStatus: attendanceTable.membershipStatus,
    membershipExpiry: attendanceTable.membershipExpiry,
    memberPackage: attendanceTable.memberPackage,
  }).from(attendanceTable)
    .where(eq(attendanceTable.employeeNo, String(req.params.empNo)))
    .orderBy(desc(attendanceTable.timestamp)).limit(200);
  const records = rows.map(serializeRecord);
  res.json({ records, total: records.length });
});

/**
 * Pull-sync historical events from ALL registered devices into the attendance
 * table. Each device is queried up to `yearsBack` years back (default 1).
 * Deduplication via seenEventKeys keeps re-running safe.
 */
router.post("/attendance/sync-devices", async (req: Request, res: Response) => {
  const devices = await readDevices().catch(() => [] as Device[]);
  if (!devices.length) {
    res.json({ inserted: 0, skipped: 0, devices: 0, message: "No devices registered" });
    return;
  }

  const yearsBack = Math.max(1, Number((req.body as Record<string, unknown>)?.years ?? 1));
  const now = new Date();
  const since = new Date(now.getTime() - yearsBack * 365.25 * 24 * 3600 * 1000);
  const startTime = since.toISOString().replace("Z", "+00:00");
  const endTime   = now.toISOString().replace("Z", "+00:00");

  let totalInserted = 0;
  const deviceResults: Array<{
    id: string; name: string; rawFromDevice: number;
    inserted: number; notFound: number; duplicate: number; pages: number;
    notFoundEmployeeNos: string[]; error?: string;
  }> = [];

  for (const device of devices) {
    let devInserted = 0, devNotFound = 0, devDuplicate = 0, devRaw = 0, devPages = 0;
    const notFoundNos: string[] = [];
    try {
      const client = new HikvisionClient(device);
      let page = 1;
      while (page <= 200) {
        const hikRes = await client.searchEvents({ startTime, endTime, page, pageSize: 100 });
        const ae = hikRes.data?.AcsEvent as Record<string, unknown> | undefined;

        if (hikRes.status && hikRes.status >= 400) {
          throw new Error(`Device HTTP ${hikRes.status}: ${JSON.stringify(hikRes.data ?? {}).slice(0, 200)}`);
        }

        const infoList = (ae?.InfoList ?? ae?.AcsEventInfo ?? []) as Record<string, unknown>[];
        devPages++;
        devRaw += infoList.length;
        if (!infoList.length) break;

        for (const ev of infoList) {
          const result = await logEvent(ev, device).catch((e) => ({ status: "error" as const, message: String(e) }));
          if (result.status === "inserted") { devInserted++; totalInserted++; }
          else if (result.status === "not_found") {
            devNotFound++;
            if (result.employeeNo && !notFoundNos.includes(result.employeeNo)) notFoundNos.push(result.employeeNo);
          }
          else if (result.status === "duplicate") devDuplicate++;
        }

        const totalMatches = Number(ae?.totalMatches ?? 0);
        if (infoList.length < 100 || (totalMatches > 0 && devRaw >= totalMatches)) break;
        page++;
      }
      deviceResults.push({ id: device.id, name: device.name, rawFromDevice: devRaw, inserted: devInserted, notFound: devNotFound, duplicate: devDuplicate, pages: devPages, notFoundEmployeeNos: notFoundNos });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      deviceResults.push({ id: device.id, name: device.name, rawFromDevice: devRaw, inserted: devInserted, notFound: devNotFound, duplicate: devDuplicate, pages: devPages, notFoundEmployeeNos: notFoundNos, error: msg });
    }
  }

  res.json({ inserted: totalInserted, devices: devices.length, detail: deviceResults });
});

router.get("/attendance", async (req: Request, res: Response) => {
  const { employeeNo, credType, deviceId, startDate, endDate, limit } = req.query as Record<string, string>;
  const filters = [
    employeeNo ? eq(attendanceTable.employeeNo, employeeNo) : undefined,
    credType && credType !== "all" ? eq(attendanceTable.credentialType, credType) : undefined,
    deviceId ? eq(attendanceTable.deviceId, deviceId) : undefined,
    startDate ? gte(attendanceTable.timestamp, new Date(startDate)) : undefined,
    endDate ? sql`${attendanceTable.timestamp} <= ${new Date(endDate)}` : undefined,
  ].filter((filter): filter is NonNullable<typeof filter> => Boolean(filter));
  const baseQuery = db.select({
    id: attendanceTable.id,
    timestamp: attendanceTable.timestamp,
    employeeNo: attendanceTable.employeeNo,
    name: attendanceTable.name,
    cardNo: attendanceTable.cardNo,
    credentialType: attendanceTable.credentialType,
    doorNo: attendanceTable.doorNo,
    deviceId: attendanceTable.deviceId,
    deviceName: attendanceTable.deviceName,
    direction: attendanceTable.direction,
    eventType: attendanceTable.eventType,
    membershipStatus: attendanceTable.membershipStatus,
    membershipExpiry: attendanceTable.membershipExpiry,
    memberPackage: attendanceTable.memberPackage,
  }).from(attendanceTable).orderBy(desc(attendanceTable.timestamp));
  const parsedLimit = Number.parseInt(limit || "100", 10);
  const safeLimit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 500) : 100;
  const query = filters.length ? baseQuery.where(and(...filters)) : baseQuery;
  const rows = await query.limit(safeLimit);
  const records = rows.map(serializeRecord);
  res.json({ records, total: records.length });
});

router.post("/attendance", async (req: Request, res: Response) => {
  const record = await buildRecord(req.body, null);
  await db.insert(attendanceTable).values(record);
  const serialized = serializeRecord({ ...record });
  emitter.emit("record", serialized);
  res.json({ success: true, record: serialized });
});

router.delete("/attendance/all", async (_req: Request, res: Response) => {
  await db.delete(attendanceTable);
  res.json({ success: true });
});

router.delete("/attendance/:id", async (req: Request, res: Response) => {
  const rows = await db.select({ id: attendanceTable.id }).from(attendanceTable).where(eq(attendanceTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.json({ success: false });
  await db.delete(attendanceTable).where(eq(attendanceTable.id, String(req.params.id)));
  res.json({ success: true });
});

export default router;
