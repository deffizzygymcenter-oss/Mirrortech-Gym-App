import { pgTable, text, boolean, timestamp } from "drizzle-orm/pg-core";

export const staffAlertsTable = pgTable("staff_alerts", {
  id:           text("id").primaryKey(),
  type:         text("type").$type<"duplicate_subscription">().notNull().default("duplicate_subscription"),
  memberId:     text("member_id").notNull(),
  memberName:   text("member_name").notNull(),
  memberEmail:  text("member_email").notNull().default(""),
  existingCode: text("existing_code").notNull(),
  duplicateCode: text("duplicate_code").notNull(),
  dismissed:    boolean("dismissed").notNull().default(false),
  dismissedBy:  text("dismissed_by"),
  dismissedAt:  timestamp("dismissed_at", { withTimezone: true }),
  createdAt:    timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StaffAlert = typeof staffAlertsTable.$inferSelect;
export type InsertStaffAlert = typeof staffAlertsTable.$inferInsert;
