import { db, usersTable } from "@workspace/db";
import { eq } from "@workspace/db";
import { hashPassword, isFrontDeskRole } from "./auth.js";

export type { RoleName, TabPerms, TabPerm } from "@workspace/db";
import type { RoleName, TabPerms } from "@workspace/db";

/** API-layer user shape (timestamps as ISO strings, not Date objects) */
export interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  name: string;
  role: RoleName;
  customPermissions: TabPerms;
  status: "active" | "inactive";
  employeeNo: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  lastLogin: string | null;
}

const FULL = { view: true, edit: true, manage: true };
const EDIT = { view: true, edit: true, manage: false };
const VIEW = { view: true, edit: false, manage: false };

const ALL_TABS = [
  "dashboard","onboarding","qr-studio","packages","group-linker","financials",
  "cash-audit","forecasting","expenses",
  "access","attendance","members",
  "cards","marketing","change-requests","team","logs","users",
];

const fullAll = (): TabPerms => Object.fromEntries(ALL_TABS.map((t) => [t, FULL]));

export const ROLE_PRESETS: Record<RoleName, { label: string; defaultPermissions: TabPerms }> = {
  admin: { label: "Administrator", defaultPermissions: fullAll() },
  manager: {
    label: "Manager",
    defaultPermissions: {
      onboarding: FULL, "qr-studio": FULL, packages: FULL, "group-linker": FULL,
      financials: FULL, "cash-audit": FULL, forecasting: FULL,
      access: FULL, attendance: FULL, members: FULL, cards: FULL,
      marketing: FULL, "change-requests": FULL, team: FULL, logs: VIEW,
      users: { view: false, edit: false, manage: false },
    },
  },
  frontDesk: {
    label: "Front Desk",
    defaultPermissions: {
      onboarding: FULL,
      "qr-studio": FULL,
      expenses: FULL,
      access: FULL,
      members: VIEW,
      "group-linker": FULL,
      cards: FULL,
      marketing: FULL,
    },
  },
  cashier: {
    label: "Cashier",
    defaultPermissions: {
      attendance: VIEW, members: VIEW,
      financials: VIEW, "cash-audit": FULL, packages: VIEW, expenses: EDIT,
    },
  },
  trainer: {
    label: "Trainer",
    defaultPermissions: { attendance: VIEW, members: VIEW },
  },
};

export function getEffectivePermissions(user: StoredUser): TabPerms {
  // Front Desk receives only the operational tabs they need. Member
  // Management is deliberately view-only; the other listed tabs are editable.
  // Ignore older saved permission overrides so existing accounts converge on
  // this restricted preset as soon as they log in again.
  if (isFrontDeskRole(user.role)) return ROLE_PRESETS.frontDesk.defaultPermissions;
  const base = ROLE_PRESETS[user.role]?.defaultPermissions ?? {};
  return { ...base, ...user.customPermissions };
}

function serializeUser(row: typeof usersTable.$inferSelect): StoredUser {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.passwordHash,
    name: row.name,
    role: row.role,
    customPermissions: (row.customPermissions ?? {}) as TabPerms,
    status: row.status,
    employeeNo: row.employeeNo ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    lastLogin: row.lastLogin instanceof Date ? row.lastLogin.toISOString() : (row.lastLogin ?? null),
  };
}

export async function readUsers(): Promise<StoredUser[]> {
  const rows = await db.select().from(usersTable);
  return rows.map(serializeUser);
}

export async function seedDefaultAdmin(): Promise<void> {
  const existing = await db.select({ id: usersTable.id }).from(usersTable).limit(1);
  if (existing.length > 0) return;
  const initialPassword = process.env.INITIAL_ADMIN_PASSWORD;
  if (!initialPassword || initialPassword.length < 12) {
    throw new Error(
      "No users exist. Set INITIAL_ADMIN_PASSWORD to a unique password of at least 12 characters for first-time setup.",
    );
  }
  await db.insert(usersTable).values({
    id: "user-admin-001",
    username: process.env.INITIAL_ADMIN_USERNAME?.trim() || "admin",
    passwordHash: hashPassword(initialPassword),
    name: "Administrator",
    role: "admin",
    customPermissions: {},
    status: "active",
  });
}

export async function findByUsername(username: string): Promise<StoredUser | null> {
  const rows = await db.select().from(usersTable).where(eq(usersTable.username, username)).limit(1);
  return rows.length ? serializeUser(rows[0]) : null;
}

export async function findById(id: string): Promise<StoredUser | null> {
  const rows = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  return rows.length ? serializeUser(rows[0]) : null;
}

export async function createUser(
  data: Omit<StoredUser, "id" | "createdAt" | "lastLogin" | "employeeNo" | "phone" | "email">
    & { employeeNo?: string | null; phone?: string | null; email?: string | null },
): Promise<StoredUser> {
  const existing = await db.select({ id: usersTable.id }).from(usersTable)
    .where(eq(usersTable.username, data.username)).limit(1);
  if (existing.length) throw new Error("Username already exists");
  const id = `user-${Date.now()}`;
  await db.insert(usersTable).values({
    id,
    username: data.username,
    passwordHash: data.passwordHash,
    name: data.name,
    role: data.role,
    customPermissions: data.customPermissions ?? {},
    status: data.status,
    employeeNo: data.employeeNo ?? null,
    phone: data.phone ?? null,
    email: data.email ?? null,
  });
  const row = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  return serializeUser(row[0]);
}

export async function updateUser(
  id: string,
  updates: Partial<Omit<StoredUser, "id" | "createdAt">>,
): Promise<StoredUser | null> {
  const patch: Partial<typeof usersTable.$inferInsert> = {};
  if (updates.name !== undefined) patch.name = updates.name;
  if (updates.role !== undefined) patch.role = updates.role;
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.passwordHash !== undefined) patch.passwordHash = updates.passwordHash;
  if (updates.customPermissions !== undefined) patch.customPermissions = updates.customPermissions;
  if (updates.employeeNo !== undefined) patch.employeeNo = updates.employeeNo;
  if (updates.phone !== undefined) patch.phone = updates.phone;
  if (updates.email !== undefined) patch.email = updates.email;
  if (updates.lastLogin !== undefined) {
    patch.lastLogin = updates.lastLogin ? new Date(updates.lastLogin) : null;
  }
  if (!Object.keys(patch).length) return findById(id);
  await db.update(usersTable).set(patch).where(eq(usersTable.id, id));
  return findById(id);
}

export async function deleteUser(id: string): Promise<boolean> {
  const existing = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, id)).limit(1);
  if (!existing.length) return false;
  await db.delete(usersTable).where(eq(usersTable.id, id));
  return true;
}

export async function touchLastLogin(id: string): Promise<void> {
  await db.update(usersTable).set({ lastLogin: new Date() }).where(eq(usersTable.id, id));
}
