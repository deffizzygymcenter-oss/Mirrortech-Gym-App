import { pgTable, text, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";

/**
 * Tracks every Paystack transaction: one-time item sales and membership
 * subscription charges. The `reference` column is the Paystack transaction
 * reference — used for idempotency on webhook replays.
 */
export const paystackOrdersTable = pgTable("paystack_orders", {
  id:               text("id").primaryKey(),
  reference:        text("reference").notNull().unique(),
  type:             text("type").$type<"one_time" | "subscription">().notNull().default("one_time"),
  memberId:         text("member_id"),           // nullable — day-pass / merch sale may have no member
  customerEmail:    text("customer_email").notNull().default(""),
  customerPhone:    text("customer_phone").notNull().default(""),
  amount:           numeric("amount", { precision: 12, scale: 2 }).notNull().default("0"),
  currency:         text("currency").notNull().default("GHS"),
  channel:          text("channel"),             // card | mobile_money | bank | ussd
  metadata:         jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  status:           text("status").$type<"pending" | "processing" | "success" | "failed">().notNull().default("pending"),
  paystackEventId:  text("paystack_event_id"),   // idempotency: prevents double-processing webhook retries
  smsSent:          text("sms_sent").$type<"yes" | "no" | "skip">().notNull().default("no"),
  createdAt:        timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true }),
});

export type PaystackOrder = typeof paystackOrdersTable.$inferSelect;
export type InsertPaystackOrder = typeof paystackOrdersTable.$inferInsert;
