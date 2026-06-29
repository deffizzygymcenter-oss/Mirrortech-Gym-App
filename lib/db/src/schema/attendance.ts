import { pgTable, text, integer, timestamp, jsonb } from "drizzle-orm/pg-core";

export const attendanceTable = pgTable("attendance", {
  id:               text("id").primaryKey(),
  timestamp:        timestamp("timestamp", { withTimezone: true }).notNull().defaultNow(),
  employeeNo:       text("employee_no").notNull(),
  name:             text("name").notNull().default(""),
  cardNo:           text("card_no").notNull().default(""),
  credentialType:   text("credential_type").notNull().default(""),
  doorNo:           integer("door_no").notNull().default(0),
  deviceId:         text("device_id").notNull().default(""),
  deviceName:       text("device_name").notNull().default(""),
  direction:        text("direction").notNull().default(""),
  eventType:        text("event_type").notNull().default(""),
  membershipStatus: text("membership_status").notNull().default(""),
  membershipExpiry: text("membership_expiry"),
  memberPackage:    text("member_package"),
  raw:              jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
});

export type AttendanceRecord = typeof attendanceTable.$inferSelect;
export type InsertAttendance = typeof attendanceTable.$inferInsert;
