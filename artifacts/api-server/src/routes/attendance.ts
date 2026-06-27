import { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import emitter from "../lib/attendanceEmitter.js";
import { HikvisionClient } from "../lib/hikvision.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const FILE = path.join(DATA_DIR, "attendance.json");
const MEMBERS_FILE = path.join(DATA_DIR, "members.json");
const DEVICES_FILE = path.join(DATA_DIR, "devices.json");
const LOCK_SETTINGS_FILE = path.join(DATA_DIR, "lock-settings.json");

interface AttendanceRecord {
  id: string;
  timestamp: string;
  employeeNo: string;
  name: string;
  cardNo: string;
  credentialType: string;
  doorNo: number;
  deviceId: string;
  deviceName: string;
  direction: string;
  eventType: string;
  membershipStatus: string;
  membershipExpiry: string | null;
  memberPackage: string | null;
  raw: Record<string, unknown>;
}

interface Device {
  id: string;
  name: string;
  host: string;
  port?: number;
  username: string;
  password: string;
  protocol?: "http" | "https";
}

interface LockSettings {
  enabled: boolean;
  restoreSecs: number;
  lockCmd: string;
  restoreCmd: string;
}

interface Member {
  employeeNo: string;
  name: string;
  endDate?: string;
  packageName?: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readDevices(): Device[] {
  try {
    return JSON.parse(fs.readFileSync(DEVICES_FILE, "utf8"));
  } catch {
    return [];
  }
}

function readLockSettings(): LockSettings {
  try {
    return JSON.parse(fs.readFileSync(LOCK_SETTINGS_FILE, "utf8"));
  } catch {
    return {
      enabled: false,
      restoreSecs: 5,
      lockCmd: "close",
      restoreCmd: "normal",
    };
  }
}

function writeLockSettings(s: LockSettings): void {
  ensureDataDir();
  fs.writeFileSync(LOCK_SETTINGS_FILE, JSON.stringify(s, null, 2));
}

async function triggerAutoLock(record: AttendanceRecord): Promise<void> {
  const settings = readLockSettings();
  if (!settings.enabled) return;

  const devices = readDevices();
  const device =
    devices.find((d) => d.id === record.deviceId) || devices[0];
  if (!device) return;

  const client = new HikvisionClient({
    host: device.host,
    port: device.port || 80,
    username: device.username,
    password: device.password,
    protocol: device.protocol || "http",
  });

  const doorNo = record.doorNo ?? 0;
  const lockCmd = settings.lockCmd || "close";
  const restoreCmd = settings.restoreCmd || "normal";
  const restoreSecs = Math.max(1, parseInt(String(settings.restoreSecs)) || 5);

  let lockResult: Record<string, unknown> | null = null;
  try {
    const r = await client.remoteControlDoor(doorNo, lockCmd);
    lockResult = r.data;
  } catch (err) {
    lockResult = { error: (err as Error).message };
  }

  const denyEvent = {
    type: "deny",
    record,
    deviceId: device.id,
    deviceName: device.name,
    doorNo,
    lockCmd,
    lockResult,
    restoreSecs,
    timestamp: new Date().toISOString(),
  };
  emitter.emit("deny", denyEvent);

  if (!lockResult?.error) {
    setTimeout(async () => {
      try {
        await client.remoteControlDoor(doorNo, restoreCmd);
        emitter.emit("deny", {
          ...denyEvent,
          type: "restore",
          lockCmd: restoreCmd,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    }, restoreSecs * 1000);
  }
}

function lookupMember(employeeNo: string): Member | null {
  try {
    if (!fs.existsSync(MEMBERS_FILE)) return null;
    const members: Member[] = JSON.parse(
      fs.readFileSync(MEMBERS_FILE, "utf8"),
    );
    return members.find((m) => m.employeeNo === employeeNo) || null;
  } catch {
    return null;
  }
}

function getMembershipStatus(member: Member | null): string {
  if (!member) return "not_found";
  if (!member.endDate) return "active";
  return new Date(member.endDate) >= new Date() ? "active" : "expired";
}

const seenEventKeys = new Set<string>();
setInterval(() => seenEventKeys.clear(), 3600000);

function readRecords(): AttendanceRecord[] {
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

function writeRecords(records: AttendanceRecord[]): void {
  ensureDataDir();
  fs.writeFileSync(FILE, JSON.stringify(records, null, 2));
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
  if (
    s === "entry" ||
    s === "in" ||
    s === "0" ||
    s.includes("entry")
  )
    return "entry";
  if (
    s === "exit" ||
    s === "out" ||
    s === "1" ||
    s.includes("exit")
  )
    return "exit";
  return "unknown";
}

function buildRecord(
  event: Record<string, unknown>,
  device: Device | null,
): AttendanceRecord {
  const empNo = (event.employeeNo as string) || "";
  const member = empNo ? lookupMember(empNo) : null;
  const membershipStatus = getMembershipStatus(member);
  return {
    id: crypto.randomUUID(),
    timestamp:
      (event.time as string) ||
      (event.timestamp as string) ||
      new Date().toISOString(),
    employeeNo: empNo,
    name: (event.name as string) || member?.name || "",
    cardNo: (event.cardNo as string) || "",
    credentialType:
      (event.credentialType as string) || detectCredType(event),
    doorNo: (event.doorNo as number) ?? 0,
    deviceId: device?.id || (event.deviceId as string) || "",
    deviceName: device?.name || (event.deviceName as string) || "",
    direction:
      (event.direction as string) || detectDirection(event),
    eventType:
      (event.type as string) || (event.eventType as string) || "",
    membershipStatus,
    membershipExpiry: member?.endDate || null,
    memberPackage: member?.packageName || null,
    raw: {},
  };
}

export function logEvent(
  event: Record<string, unknown>,
  device: Device | null,
): AttendanceRecord | null {
  const key = `${event.time || event.timestamp}|${event.employeeNo}|${event.doorNo}`;
  if (seenEventKeys.has(key)) return null;
  seenEventKeys.add(key);

  const records = readRecords();
  const record = buildRecord(event, device);
  records.push(record);
  writeRecords(records);
  emitter.emit("record", record);

  if (record.membershipStatus === "expired") {
    triggerAutoLock(record).catch(() => {});
  }

  return record;
}

const router: IRouter = Router();

router.get("/attendance/stats", (_req: Request, res: Response) => {
  const records = readRecords();
  const today = new Date().toISOString().slice(0, 10);
  const todayRecs = records.filter((r) => r.timestamp.startsWith(today));
  const uniqueMembers = new Set(
    todayRecs.map((r) => r.employeeNo).filter(Boolean),
  ).size;
  const credCounts: Record<string, number> = {};
  todayRecs.forEach((r) => {
    credCounts[r.credentialType] = (credCounts[r.credentialType] || 0) + 1;
  });
  const topCred = Object.entries(credCounts).sort((a, b) => b[1] - a[1])[0];
  const sorted = [...todayRecs].sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp),
  );
  const byHour: Record<number, number> = {};
  for (let h = 0; h < 24; h++) byHour[h] = 0;
  todayRecs.forEach((r) => {
    const h = new Date(r.timestamp).getHours();
    byHour[h] = (byHour[h] || 0) + 1;
  });
  const expiredToday = todayRecs.filter(
    (r) => r.membershipStatus === "expired",
  );
  const expiredUnique = new Set(expiredToday.map((r) => r.employeeNo)).size;
  const recentExpired = expiredToday
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 5);
  res.json({
    checkInsToday: todayRecs.length,
    uniqueMembersToday: uniqueMembers,
    lastEntry: sorted[0] || null,
    topCredential: topCred ? topCred[0] : "none",
    credBreakdown: credCounts,
    byHour,
    totalAllTime: records.length,
    expiredAlertsToday: expiredToday.length,
    expiredUniqueMembersToday: expiredUnique,
    recentExpired,
  });
});

router.get("/attendance/lock-settings", (_req: Request, res: Response) => {
  res.json(readLockSettings());
});

router.post("/attendance/lock-settings", (req: Request, res: Response) => {
  const current = readLockSettings();
  const updated: LockSettings = {
    enabled:
      typeof req.body.enabled === "boolean"
        ? req.body.enabled
        : current.enabled,
    restoreSecs:
      req.body.restoreSecs !== undefined
        ? Math.max(1, parseInt(String(req.body.restoreSecs)) || 5)
        : current.restoreSecs,
    lockCmd: req.body.lockCmd || current.lockCmd || "close",
    restoreCmd: req.body.restoreCmd || current.restoreCmd || "normal",
  };
  writeLockSettings(updated);
  res.json({ success: true, settings: updated });
});

router.get("/attendance/export", (req: Request, res: Response) => {
  let records = readRecords();
  const { startDate, endDate, employeeNo } = req.query as Record<
    string,
    string
  >;
  if (employeeNo)
    records = records.filter((r) => r.employeeNo === employeeNo);
  if (startDate)
    records = records.filter(
      (r) => r.timestamp >= new Date(startDate).toISOString(),
    );
  if (endDate)
    records = records.filter(
      (r) => r.timestamp <= new Date(endDate).toISOString(),
    );
  records = records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const header =
    "timestamp,employeeNo,name,credentialType,direction,doorNo,deviceName,cardNo,eventType\n";
  const rows = records
    .map(
      (r) =>
        `${r.timestamp},${r.employeeNo},"${(r.name || "").replace(/"/g, "")}",${r.credentialType},${r.direction},${r.doorNo},"${(r.deviceName || "").replace(/"/g, "")}",${r.cardNo},${r.eventType}`,
    )
    .join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="attendance.csv"',
  );
  res.send(header + rows);
});

router.get("/attendance/stream", (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

  const last10 = readRecords()
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 10)
    .reverse();
  last10.forEach((r) =>
    res.write(
      `data: ${JSON.stringify({ type: "record", record: r })}\n\n`,
    ),
  );

  const onRecord = (record: AttendanceRecord): void => {
    if (!res.writableEnded)
      res.write(
        `data: ${JSON.stringify({ type: "record", record })}\n\n`,
      );
  };

  const onDeny = (ev: unknown): void => {
    if (!res.writableEnded)
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  const heartbeat = setInterval(() => {
    if (!res.writableEnded)
      res.write(
        `data: ${JSON.stringify({ type: "heartbeat", ts: new Date().toISOString() })}\n\n`,
      );
  }, 15000);

  emitter.on("record", onRecord);
  emitter.on("deny", onDeny);
  req.on("close", () => {
    emitter.off("record", onRecord);
    emitter.off("deny", onDeny);
    clearInterval(heartbeat);
    res.end();
  });
});

router.get("/attendance/member/:empNo", (req: Request, res: Response) => {
  const records = readRecords()
    .filter((r) => r.employeeNo === req.params.empNo)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 200);
  res.json({ records, total: records.length });
});

router.get("/attendance", (req: Request, res: Response) => {
  let records = readRecords();
  const { employeeNo, credType, deviceId, startDate, endDate, limit } =
    req.query as Record<string, string>;
  if (employeeNo)
    records = records.filter((r) => r.employeeNo === employeeNo);
  if (credType && credType !== "all")
    records = records.filter((r) => r.credentialType === credType);
  if (deviceId) records = records.filter((r) => r.deviceId === deviceId);
  if (startDate)
    records = records.filter(
      (r) => r.timestamp >= new Date(startDate).toISOString(),
    );
  if (endDate)
    records = records.filter(
      (r) => r.timestamp <= new Date(endDate).toISOString(),
    );
  records = records
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, parseInt(limit || "100"));
  res.json({ records, total: records.length });
});

router.post("/attendance", (req: Request, res: Response) => {
  const records = readRecords();
  const record = buildRecord(req.body, null);
  records.push(record);
  writeRecords(records);
  emitter.emit("record", record);
  res.json({ success: true, record });
});

router.delete("/attendance/all", (_req: Request, res: Response) => {
  writeRecords([]);
  res.json({ success: true });
});

router.delete("/attendance/:id", (req: Request, res: Response) => {
  let records = readRecords();
  const before = records.length;
  records = records.filter((r) => r.id !== req.params.id);
  writeRecords(records);
  res.json({ success: records.length < before });
});

export default router;
