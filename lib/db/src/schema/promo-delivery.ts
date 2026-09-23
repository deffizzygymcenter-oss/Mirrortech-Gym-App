import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export type PromoRunStatus = "running" | "completed" | "partial" | "failed";
export type PromoDeliveryStatus = "pending" | "sending" | "sent" | "partial" | "failed" | "skipped";

export const promoRunsTable = pgTable("promo_runs", {
  id:          text("id").primaryKey(),
  runKey:      text("run_key").notNull().unique(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  audience:    text("audience").notNull(),
  channels:    jsonb("channels").$type<string[]>().notNull().default([]),
  subject:     text("subject").notNull(),
  message:     text("message").notNull(),
  status:      text("status").$type<PromoRunStatus>().notNull().default("running"),
  sent:        integer("sent").notNull().default(0),
  failed:      integer("failed").notNull().default(0),
  skipped:     integer("skipped").notNull().default(0),
  createdAt:   timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => ({
  completedAtIdx: index("promo_runs_completed_at_idx").on(table.completedAt),
}));

export const promoDeliveriesTable = pgTable("promo_deliveries", {
  id:          text("id").primaryKey(),
  runId:       text("run_id").notNull(),
  memberId:    text("member_id").notNull(),
  status:      text("status").$type<PromoDeliveryStatus>().notNull().default("pending"),
  emailSent:   boolean("email_sent").notNull().default(false),
  smsSent:     boolean("sms_sent").notNull().default(false),
  attempts:    integer("attempts").notNull().default(0),
  lastError:   text("last_error"),
  leaseUntil:  timestamp("lease_until", { withTimezone: true }),
  sentAt:      timestamp("sent_at", { withTimezone: true }),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  runMemberUnique: uniqueIndex("promo_deliveries_run_member_idx").on(table.runId, table.memberId),
}));

export type PromoRun = typeof promoRunsTable.$inferSelect;
export type InsertPromoRun = typeof promoRunsTable.$inferInsert;
export type PromoDelivery = typeof promoDeliveriesTable.$inferSelect;
export type InsertPromoDelivery = typeof promoDeliveriesTable.$inferInsert;