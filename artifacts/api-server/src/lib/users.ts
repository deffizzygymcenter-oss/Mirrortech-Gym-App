import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { hashPassword } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USERS_FILE = path.join(__dirname, "../../data/users.json");

export type RoleName = "admin" | "manager" | "frontDesk" | "cashier" | "trainer";

export interface TabPerm {
  view: boolean;
  edit: boolean;
  manage: boolean;
}

export type TabPerms = Partial<Record<string, TabPerm>>;

export interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  name: string;
  role: RoleName;
  customPermissions: TabPerms;
  status: "active" | "inactive";
  createdAt: string;
  lastLogin: string | null;
}

const FULL: TabPerm = { view: true, edit: true, manage: true };
const EDIT: TabPerm = { view: true, edit: true, manage: false };
const VIEW: TabPerm = { view: true, edit: false, manage: false };

const ALL_TABS = [
  "dashboard","onboarding","qr-studio","packages","financials",
  "cash-audit","forecasting","expenses",
  "access","attendance","members",
  "cards","marketing","change-requests","team","logs","users",
];

const fullAll = (): TabPerms => Object.fromEntries(ALL_TABS.map((t) => [t, FULL]));

export const ROLE_PRESETS: Record<RoleName, { label: string; defaultPermissions: TabPerms }> = {
  admin: {
    label: "Administrator",
    defaultPermissions: fullAll(),
  },
  manager: {
    label: "Manager",
    defaultPermissions: {
      dashboard: FULL, onboarding: FULL, "qr-studio": FULL, packages: FULL,
      financials: FULL, "cash-audit": FULL, forecasting: FULL,
      access: FULL, attendance: FULL, members: FULL, cards: FULL,
      marketing: FULL, "change-requests": FULL, team: FULL, logs: VIEW,
      users: { view: false, edit: false, manage: false },
    },
  },
  frontDesk: {
    label: "Front Desk",
    defaultPermissions: {
      dashboard: VIEW, attendance: EDIT, members: EDIT,
      onboarding: FULL, "qr-studio": VIEW, cards: VIEW,
      expenses: EDIT,
    },
  },
  cashier: {
    label: "Cashier",
    defaultPermissions: {
      dashboard: VIEW, attendance: VIEW, members: VIEW,
      financials: VIEW, "cash-audit": FULL, packages: VIEW,
      expenses: EDIT,
    },
  },
  trainer: {
    label: "Trainer",
    defaultPermissions: {
      dashboard: VIEW, attendance: VIEW, members: VIEW,
    },
  },
};

export function getEffectivePermissions(user: StoredUser): TabPerms {
  const base = ROLE_PRESETS[user.role]?.defaultPermissions ?? {};
  const merged: TabPerms = { ...base };
  for (const [tab, perm] of Object.entries(user.customPermissions)) {
    merged[tab] = perm;
  }
  return merged;
}

function ensureDataDir() {
  const dir = path.dirname(USERS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function readUsers(): StoredUser[] {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8")) as StoredUser[];
  } catch {
    return [];
  }
}

function writeUsers(users: StoredUser[]): void {
  ensureDataDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

export function seedDefaultAdmin(): void {
  const users = readUsers();
  if (users.length > 0) return;
  const admin: StoredUser = {
    id: "user-admin-001",
    username: "admin",
    passwordHash: hashPassword("admin123"),
    name: "Administrator",
    role: "admin",
    customPermissions: {},
    status: "active",
    createdAt: new Date().toISOString(),
    lastLogin: null,
  };
  writeUsers([admin]);
}

export function findByUsername(username: string): StoredUser | null {
  return readUsers().find((u) => u.username === username) ?? null;
}

export function findById(id: string): StoredUser | null {
  return readUsers().find((u) => u.id === id) ?? null;
}

export function createUser(
  data: Omit<StoredUser, "id" | "createdAt" | "lastLogin">,
): StoredUser {
  const users = readUsers();
  if (users.find((u) => u.username === data.username)) {
    throw new Error("Username already exists");
  }
  const user: StoredUser = {
    ...data,
    id: `user-${Date.now()}`,
    createdAt: new Date().toISOString(),
    lastLogin: null,
  };
  writeUsers([...users, user]);
  return user;
}

export function updateUser(
  id: string,
  updates: Partial<Omit<StoredUser, "id" | "createdAt">>,
): StoredUser | null {
  const users = readUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx < 0) return null;
  users[idx] = { ...users[idx], ...updates };
  writeUsers(users);
  return users[idx];
}

export function deleteUser(id: string): boolean {
  const users = readUsers();
  const filtered = users.filter((u) => u.id !== id);
  if (filtered.length === users.length) return false;
  writeUsers(filtered);
  return true;
}

export function touchLastLogin(id: string): void {
  updateUser(id, { lastLogin: new Date().toISOString() });
}
