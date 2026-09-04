import { jsonb, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export type LocalSyncFailure = {
  employeeNo: string;
  name: string;
  userPushed: boolean;
  cardPushed?: boolean;
  facePushed?: boolean;
  error: string;
};

export const localSyncHistoryTable = pgTable("local_sync_history", {
  id:              text("id").primaryKey(),
  operatorUserId:  text("operator_user_id").notNull(),
  operatorUsername: text("operator_username").notNull(),
  operatorName:    text("operator_name").notNull(),
  operatorRole:    text("operator_role").notNull(),
  deviceId:        text("device_id").notNull(),
  deviceName:      text("device_name").notNull(),
  startedAt:       timestamp("started_at", { withTimezone: true }).notNull(),
  completedAt:     timestamp("completed_at", { withTimezone: true }).notNull(),
  status:          text("status").$type<"success" | "partial" | "failed">().notNull(),
  total:           integer("total").notNull().default(0),
  pushed:          integer("pushed").notNull().default(0),
  failed:          integer("failed").notNull().default(0),
  cardsPushed:     integer("cards_pushed").notNull().default(0),
  facesPushed:     integer("faces_pushed").notNull().default(0),
  failures:        jsonb("failures").$type<LocalSyncFailure[]>().notNull().default([]),
  error:           text("error"),
});

export type LocalSyncHistory = typeof localSyncHistoryTable.$inferSelect;
export type InsertLocalSyncHistory = typeof localSyncHistoryTable.$inferInsert;