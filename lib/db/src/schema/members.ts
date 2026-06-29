import { pgTable, text, numeric, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";

export interface RenewalEntry {
  date: string;
  oldEndDate: string;
  newEndDate: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
}

export const membersTable = pgTable("members", {
  id:              text("id").primaryKey(),
  employeeNo:      text("employee_no").notNull().unique(),
  name:            text("name").notNull().default(""),
  phone:           text("phone").notNull().default(""),
  email:           text("email").notNull().default(""),
  emergencyName:   text("emergency_name").notNull().default(""),
  emergencyPhone:  text("emergency_phone").notNull().default(""),
  packageName:     text("package_name").notNull().default(""),
  startDate:       text("start_date").notNull().default(""),
  endDate:         text("end_date").notNull().default(""),
  credentialType:  text("credential_type").notNull().default("qr"),
  paymentMethod:   text("payment_method").notNull().default(""),
  paymentAmount:   numeric("payment_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  paymentRef:      text("payment_ref").notNull().default(""),
  paymentDate:     text("payment_date").notNull().default(""),
  cardNo:          text("card_no"),
  hasFaceEnrolled: boolean("has_face_enrolled").notNull().default(false),
  lastSyncedAt:    text("last_synced_at"),
  photoUrl:        text("photo_url"),
  renewalHistory:  jsonb("renewal_history").$type<RenewalEntry[]>().notNull().default([]),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true }),
});

export type Member = typeof membersTable.$inferSelect;
export type InsertMember = typeof membersTable.$inferInsert;
