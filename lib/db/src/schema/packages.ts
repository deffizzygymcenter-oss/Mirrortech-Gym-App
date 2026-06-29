import { pgTable, text, numeric, integer, boolean, timestamp } from "drizzle-orm/pg-core";

export const packagesTable = pgTable("packages", {
  id:        text("id").primaryKey(),
  name:      text("name").notNull(),
  price:     numeric("price", { precision: 12, scale: 2 }).notNull(),
  duration:  integer("duration").notNull().default(30),
  months:    integer("months").notNull().default(1),
  features:  text("features").array().notNull().default([]),
  active:    boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
});

export type Package = typeof packagesTable.$inferSelect;
export type InsertPackage = typeof packagesTable.$inferInsert;
