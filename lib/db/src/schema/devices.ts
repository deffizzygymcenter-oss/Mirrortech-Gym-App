import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

export const devicesTable = pgTable("devices", {
  id:       text("id").primaryKey(),
  name:     text("name").notNull(),
  host:     text("host").notNull(),
  port:     integer("port").notNull().default(80),
  username: text("username").notNull(),
  password: text("password").notNull(),
  protocol: text("protocol").$type<"http" | "https">().notNull().default("http"),
  location: text("location").notNull().default(""),
  localIp:  text("local_ip"),
  localPort: integer("local_port"),
  addedAt:  timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Device = typeof devicesTable.$inferSelect;
export type InsertDevice = typeof devicesTable.$inferInsert;
