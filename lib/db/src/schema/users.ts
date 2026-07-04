import { pgTable, text, timestamp, jsonb } from "drizzle-orm/pg-core";

export interface TabPerm { view: boolean; edit: boolean; manage: boolean; }
export type TabPerms = Partial<Record<string, TabPerm>>;
export type RoleName = "admin" | "manager" | "frontDesk" | "cashier" | "trainer";

export const usersTable = pgTable("users", {
  id:                text("id").primaryKey(),
  username:          text("username").notNull().unique(),
  passwordHash:      text("password_hash").notNull(),
  name:              text("name").notNull(),
  role:              text("role").$type<RoleName>().notNull().default("frontDesk"),
  customPermissions: jsonb("custom_permissions").$type<TabPerms>().notNull().default({}),
  status:            text("status").$type<"active" | "inactive">().notNull().default("active"),
  employeeNo:        text("employee_no"),
  phone:             text("phone"),
  email:             text("email"),
  createdAt:         timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLogin:         timestamp("last_login", { withTimezone: true }),
});

export type StoredUser = typeof usersTable.$inferSelect;
export type InsertUser = typeof usersTable.$inferInsert;
