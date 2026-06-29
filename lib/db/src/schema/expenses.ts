import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const expensesTable = pgTable("expenses", {
  id:             text("id").primaryKey(),
  date:           text("date").notNull(),
  category:       text("category").notNull(),
  amount:         numeric("amount", { precision: 12, scale: 2 }).notNull(),
  description:    text("description").notNull(),
  notes:          text("notes"),
  receipt:        text("receipt"),
  receiptMime:    text("receipt_mime"),
  recordedBy:     text("recorded_by").notNull().default(""),
  recordedByName: text("recorded_by_name").notNull().default(""),
  createdAt:      timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Expense = typeof expensesTable.$inferSelect;
export type InsertExpense = typeof expensesTable.$inferInsert;
