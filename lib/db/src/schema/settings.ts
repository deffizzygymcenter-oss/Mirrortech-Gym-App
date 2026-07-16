import { pgTable, text, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";

export interface DiscountDef {
  id: string;
  name: string;
  type: "percent" | "fixed";
  value: number;
  active: boolean;
}

export const appSettingsTable = pgTable("app_settings", {
  id:                    text("id").primaryKey().default("global"),
  registrationFee:       numeric("registration_fee", { precision: 12, scale: 2 }).notNull().default("200"),
  taxRate:               numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  discounts:             jsonb("discounts").$type<DiscountDef[]>().notNull().default([]),
  gymName:               text("gym_name").notNull().default(""),
  whatsappTemplateName:  text("whatsapp_template_name").notNull().default(""),
  updatedAt:             timestamp("updated_at", { withTimezone: true }),
});

export type AppSettings = typeof appSettingsTable.$inferSelect;
export type InsertAppSettings = typeof appSettingsTable.$inferInsert;
