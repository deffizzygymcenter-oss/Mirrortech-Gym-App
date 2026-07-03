/**
 * One-time migration script for the gym PC ("Mirror").
 *
 * Reads the existing JSON data files under artifacts/api-server/data/
 * (members.json, attendance.json, devices.json) and inserts their rows
 * into the Postgres database pointed to by DATABASE_URL.
 *
 * Run this ONCE on the gym PC, after:
 *   1. `git pull` to get the latest code
 *   2. `pnpm install` to install new dependencies
 *   3. Setting DATABASE_URL in the gym PC's .env (same Neon connection
 *      string used by the Replit workspace)
 *   4. `pnpm --filter @workspace/db run push` to create the schema
 *
 * Usage (from workspace root, on the gym PC):
 *   pnpm --filter @workspace/scripts run migrate-gym-pc
 *
 * This script is safe to re-run: it skips rows whose id/employeeNo already
 * exists in the database instead of erroring or duplicating data.
 */
import fs from "fs";
import path from "path";
import {
  db,
  membersTable,
  attendanceTable,
  devicesTable,
  eq,
} from "@workspace/db";

function findWorkspaceRoot(startDir: string): string {
  let dir = startDir;
  while (true) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

const DATA_DIR = path.join(
  findWorkspaceRoot(process.cwd()),
  "artifacts/api-server/data",
);

function readJsonFile<T>(filename: string): T[] {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) {
    console.log(`  (no ${filename} found, skipping)`);
    return [];
  }
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  try {
    return JSON.parse(raw) as T[];
  } catch (err) {
    console.error(`  Failed to parse ${filename}:`, err);
    return [];
  }
}

interface OldMember {
  id: string;
  employeeNo: string;
  name?: string;
  phone?: string;
  email?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  packageName?: string;
  startDate?: string;
  endDate?: string;
  credentialType?: string;
  paymentMethod?: string;
  paymentAmount?: number;
  paymentRef?: string;
  paymentDate?: string;
  cardNo?: string;
  hasFaceEnrolled?: boolean;
  lastSyncedAt?: string;
  photoUrl?: string;
  renewalHistory?: unknown[];
}

interface OldAttendance {
  id: string;
  timestamp: string;
  employeeNo: string;
  name?: string;
  cardNo?: string;
  credentialType?: string;
  doorNo?: number;
  deviceId?: string;
  deviceName?: string;
  direction?: string;
  eventType?: string;
  membershipStatus?: string;
  membershipExpiry?: string | null;
  memberPackage?: string | null;
  raw?: Record<string, unknown>;
}

interface OldDevice {
  id: string;
  name: string;
  host: string;
  port?: number;
  username: string;
  password: string;
  protocol?: "http" | "https";
  location?: string;
  localIp?: string;
  addedAt?: string;
}

async function migrateMembers(): Promise<void> {
  const members = readJsonFile<OldMember>("members.json");
  console.log(`Found ${members.length} member(s) in members.json`);
  let inserted = 0;
  let skipped = 0;
  for (const m of members) {
    const existing = await db
      .select({ id: membersTable.id })
      .from(membersTable)
      .where(eq(membersTable.id, m.id))
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }
    await db.insert(membersTable).values({
      id: m.id,
      employeeNo: m.employeeNo,
      name: m.name ?? "",
      phone: m.phone ?? "",
      email: m.email ?? "",
      emergencyName: m.emergencyName ?? "",
      emergencyPhone: m.emergencyPhone ?? "",
      packageName: m.packageName ?? "",
      startDate: m.startDate ?? "",
      endDate: m.endDate ?? "",
      credentialType: m.credentialType ?? "qr",
      paymentMethod: m.paymentMethod ?? "",
      paymentAmount: String(m.paymentAmount ?? 0),
      paymentRef: m.paymentRef ?? "",
      paymentDate: m.paymentDate ?? "",
      cardNo: m.cardNo ?? null,
      hasFaceEnrolled: m.hasFaceEnrolled ?? false,
      lastSyncedAt: m.lastSyncedAt ?? null,
      photoUrl: m.photoUrl ?? null,
      renewalHistory: (m.renewalHistory as never) ?? [],
    });
    inserted++;
  }
  console.log(`Members: inserted ${inserted}, skipped ${skipped} (already present)`);
}

async function migrateAttendance(): Promise<void> {
  const records = readJsonFile<OldAttendance>("attendance.json");
  console.log(`Found ${records.length} attendance record(s) in attendance.json`);
  let inserted = 0;
  let skipped = 0;
  for (const r of records) {
    const existing = await db
      .select({ id: attendanceTable.id })
      .from(attendanceTable)
      .where(eq(attendanceTable.id, r.id))
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }
    await db.insert(attendanceTable).values({
      id: r.id,
      timestamp: new Date(r.timestamp),
      employeeNo: r.employeeNo,
      name: r.name ?? "",
      cardNo: r.cardNo ?? "",
      credentialType: r.credentialType ?? "",
      doorNo: r.doorNo ?? 0,
      deviceId: r.deviceId ?? "",
      deviceName: r.deviceName ?? "",
      direction: r.direction ?? "",
      eventType: r.eventType ?? "",
      membershipStatus: r.membershipStatus ?? "",
      membershipExpiry: r.membershipExpiry ?? null,
      memberPackage: r.memberPackage ?? null,
      raw: r.raw ?? {},
    });
    inserted++;
  }
  console.log(`Attendance: inserted ${inserted}, skipped ${skipped} (already present)`);
}

async function migrateDevices(): Promise<void> {
  const devices = readJsonFile<OldDevice>("devices.json");
  console.log(`Found ${devices.length} device(s) in devices.json`);
  let inserted = 0;
  let skipped = 0;
  for (const d of devices) {
    const existing = await db
      .select({ id: devicesTable.id })
      .from(devicesTable)
      .where(eq(devicesTable.id, d.id))
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }
    await db.insert(devicesTable).values({
      id: d.id,
      name: d.name,
      host: d.host,
      port: d.port ?? 80,
      username: d.username,
      password: d.password,
      protocol: d.protocol ?? "http",
      location: d.location ?? "",
      localIp: d.localIp ?? null,
      addedAt: d.addedAt ? new Date(d.addedAt) : new Date(),
    });
    inserted++;
  }
  console.log(`Devices: inserted ${inserted}, skipped ${skipped} (already present)`);
}

async function main() {
  console.log("=== Gym PC JSON -> Postgres migration ===");
  console.log(`Reading JSON files from: ${DATA_DIR}`);
  console.log("");
  await migrateMembers();
  await migrateAttendance();
  await migrateDevices();
  console.log("");
  console.log("Done. Note: lock-settings.json is left as-is (it is not stored in the database).");
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
