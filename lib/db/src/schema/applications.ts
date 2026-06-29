import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const applicationsTable = pgTable("applications", {
  id:                 text("id").primaryKey(),
  status:             text("status").$type<"pending" | "approved" | "declined">().notNull().default("pending"),
  submittedAt:        timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true }),
  name:               text("name").notNull(),
  phone:              text("phone").notNull().default(""),
  email:              text("email").notNull().default(""),
  packagePreference:  text("package_preference").notNull().default(""),
  preferredStartDate: text("preferred_start_date").notNull().default(""),
  emergencyName:      text("emergency_name").notNull().default(""),
  emergencyPhone:     text("emergency_phone").notNull().default(""),
  employeeNo:         text("employee_no"),
  credentialType:     text("credential_type"),
  startDate:          text("start_date"),
  endDate:            text("end_date"),
  paymentMethod:      text("payment_method"),
  paymentAmount:      numeric("payment_amount", { precision: 12, scale: 2 }),
  paymentRef:         text("payment_ref"),
});

export type Application = typeof applicationsTable.$inferSelect;
export type InsertApplication = typeof applicationsTable.$inferInsert;
