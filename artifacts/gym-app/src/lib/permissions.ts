export type TabKey =
  | "dashboard" | "onboarding" | "qr-studio" | "packages" | "group-linker"
  | "financials" | "cash-audit" | "forecasting" | "expenses" | "paystack-pos"
  | "access" | "attendance" | "members" | "cards" | "fingerprints"
  | "marketing" | "change-requests" | "team" | "logs" | "users";

export interface TabPerm {
  view: boolean;
  edit: boolean;
  manage: boolean;
}

export type UserPermissions = Partial<Record<TabKey, TabPerm>>;

export type RoleName = "admin" | "manager" | "frontDesk" | "cashier" | "trainer";

export interface AuthUser {
  userId: string;
  username: string;
  name: string;
  role: RoleName;
  permissions: UserPermissions;
}

export function isLocalSyncRole(role: string | undefined): boolean {
  const normalized = (role ?? "").replace(/[\s_-]/g, "").toLowerCase();
  return normalized === "frontdesk" || normalized === "cashier";
}

export function isFrontDeskRole(role: string | undefined): boolean {
  return (role ?? "").replace(/[\s_-]/g, "").toLowerCase() === "frontdesk";
}

export const ROLE_LABELS: Record<RoleName, string> = {
  admin: "Administrator",
  manager: "Manager",
  frontDesk: "Front Desk",
  cashier: "Cashier",
  trainer: "Trainer",
};

export const ROLE_COLORS: Record<RoleName, string> = {
  admin: "text-primary",        /* amber — admin is the top tier, not an error */
  manager: "text-purple-400",
  frontDesk: "text-blue-400",
  cashier: "text-green-400",
  trainer: "text-yellow-400",
};

export const ROLE_BADGE_COLORS: Record<RoleName, string> = {
  admin: "bg-primary/10 text-primary border-primary/20",
  manager: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  frontDesk: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  cashier: "bg-green-500/10 text-green-400 border-green-500/20",
  trainer: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
};

export const ALL_TABS: TabKey[] = [
  "dashboard","onboarding","qr-studio","packages","group-linker","financials",
  "cash-audit","forecasting","expenses","paystack-pos",
  "access","attendance","members",
  "cards","fingerprints","marketing","change-requests","team","logs","users",
];

export const TAB_LABELS: Record<TabKey, string> = {
  dashboard: "Dashboard Overview",
  onboarding: "Onboarding",
  "qr-studio": "QR Studio",
  packages: "Package Studio",
  "group-linker": "Group Linker",
  financials: "Financials & Ledger",
  "cash-audit": "Cash Audit",
  forecasting: "Revenue Forecasting",
  expenses: "Expenses",
  "paystack-pos": "Quick Sale (Paystack)",
  access: "Access Control",
  attendance: "Attendance",
  members: "Member Management",
  cards: "Face ID & Fingerprint",
  fingerprints: "Fingerprint",
  marketing: "Marketing / Reminders",
  "change-requests": "Change Requests",
  team: "Team / RBAC",
  logs: "System Logs",
  users: "User Management",
};

export function canView(permissions: UserPermissions, tab: TabKey): boolean {
  // paystack-pos is accessible to anyone with financials view access
  if (tab === "paystack-pos") {
    return (permissions["paystack-pos"]?.view ?? permissions["financials"]?.view) === true;
  }
  if (tab === "fingerprints") {
    return permissions["cards"]?.view === true;
  }
  return permissions[tab]?.view === true;
}

export function canEdit(permissions: UserPermissions, tab: TabKey): boolean {
  if (tab === "fingerprints") {
    return permissions["cards"]?.edit === true;
  }
  return permissions[tab]?.edit === true;
}

export function canManage(permissions: UserPermissions, tab: TabKey): boolean {
  if (tab === "fingerprints") {
    return permissions["cards"]?.manage === true;
  }
  return permissions[tab]?.manage === true;
}

export function visibleTabs(permissions: UserPermissions): TabKey[] {
  return ALL_TABS.filter((t) => permissions[t]?.view === true);
}
