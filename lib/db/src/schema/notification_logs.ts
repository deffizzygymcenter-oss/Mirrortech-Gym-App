import { pgTable, text, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";

export const notificationLogsTable = pgTable("notification_logs", {
  id:               text("id").primaryKey(),
  memberId:         text("member_id").notNull(),
  memberName:       text("member_name").notNull(),
  channels:         jsonb("channels").$type<string[]>().notNull().default([]),
  sentAt:           timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  status:           text("status").$type<"ok" | "partial" | "failed">().notNull(),
  notificationType: text("notification_type").$type<"birthday" | "payment" | "expiry" | "reminder" | "bulk_promo" | "promo_schedule">().notNull().default("reminder"),
  emailOk:          boolean("email_ok"),
  waOk:             boolean("wa_ok"),
  error:            text("error"),
  waError:          text("wa_error"),
  waMessageId:      text("wa_message_id"),
});

export type NotificationLog = typeof notificationLogsTable.$inferSelect;
export type InsertNotificationLog = typeof notificationLogsTable.$inferInsert;
