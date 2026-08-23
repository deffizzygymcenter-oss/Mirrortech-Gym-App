import { pgTable, text, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";

export interface DiscountDef {
  id: string;
  name: string;
  type: "percent" | "fixed";
  value: number;
  active: boolean;
  startDate?: string | null;   // YYYY-MM-DD — discount valid from this date (inclusive)
  endDate?: string | null;     // YYYY-MM-DD — discount valid until this date (inclusive)
  appliesTo?: string[];        // package IDs this discount applies to; undefined/empty = all non-walk-in packages
}

export const appSettingsTable = pgTable("app_settings", {
  id:                    text("id").primaryKey().default("global"),
  registrationFee:       numeric("registration_fee", { precision: 12, scale: 2 }).notNull().default("200"),
  taxRate:               numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  discounts:             jsonb("discounts").$type<DiscountDef[]>().notNull().default([]),
  gymName:               text("gym_name").notNull().default(""),
  whatsappTemplateName:  text("whatsapp_template_name").notNull().default(""),
  // Scheduler configs stored in DB so they survive Render redeploys (ephemeral disk resets on deploy)
  scheduleConfig:        jsonb("schedule_config").$type<Record<string, unknown>>(),
  birthdayConfig:        jsonb("birthday_config").$type<Record<string, unknown>>(),
  paymentConfig:         jsonb("payment_config").$type<Record<string, unknown>>(),
  promoScheduleConfig:   jsonb("promo_schedule_config").$type<Record<string, unknown>>(),
  updatedAt:             timestamp("updated_at", { withTimezone: true }),
});

export type AppSettings = typeof appSettingsTable.$inferSelect;
export type InsertAppSettings = typeof appSettingsTable.$inferInsert;
