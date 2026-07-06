import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const appSettingsTable = pgTable("app_settings", {
  id:               text("id").primaryKey().default("global"),
  registrationFee:  numeric("registration_fee", { precision: 12, scale: 2 }).notNull().default("200"),
  updatedAt:        timestamp("updated_at", { withTimezone: true }),
});

export type AppSettings = typeof appSettingsTable.$inferSelect;
export type InsertAppSettings = typeof appSettingsTable.$inferInsert;
