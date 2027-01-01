import app from "./app";
import { logger } from "./lib/logger";
import { initAdminDailySummaryScheduler } from "./lib/admin-daily-summary.js";
import { initScheduler, initBirthdayScheduler, initPromoScheduler } from "./scheduler.js";
import { seedDefaultAdmin } from "./lib/users.js";
import { db, eq, membersTable, runMigrations } from "@workspace/db";
import { startEventPoller } from "./routes/attendance.js";
import { migrateDevicesFromJson } from "./routes/hikvision.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function start() {
  logger.info("Running database migrations…");
  await runMigrations();
  logger.info("Migrations complete");
  await synchronizeGroupEndDates();

  const onListening = () => {
    logger.info({ port, host: process.env.API_BIND_HOST ?? "0.0.0.0" }, "Server listening");
    seedDefaultAdmin().catch((err) => logger.error({ err }, "seedDefaultAdmin failed"));
    if (process.env.BACKGROUND_WORKERS_ENABLED !== "false") {
      migrateDevicesFromJson().catch((err) => logger.error({ err }, "migrateDevicesFromJson failed"));
      initScheduler().catch((err) => logger.error({ err }, "initScheduler failed"));
      initBirthdayScheduler().catch((err) => logger.error({ err }, "initBirthdayScheduler failed"));
      initPromoScheduler().catch((err) => logger.error({ err }, "initPromoScheduler failed"));
      initAdminDailySummaryScheduler();
      startEventPoller(30_000); // poll every 30 s
    } else {
      logger.warn(
        "Background workers are disabled; Hikvision polling, device JSON import, and notification schedulers will not run",
      );
    }
  };

  const onError = (err: Error) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
  };

  const server = process.env.API_BIND_HOST
    ? app.listen(port, process.env.API_BIND_HOST, onListening)
    : app.listen(port, onListening);
  server.on("error", onError);
}

async function synchronizeGroupEndDates() {
  const rows = await db.select({
    id: membersTable.id,
    groupId: membersTable.groupId,
    endDate: membersTable.endDate,
  }).from(membersTable);
  const primaryEndDates = new Map(
    rows
      .filter((row) => row.groupId === row.id)
      .map((row) => [row.id, row.endDate]),
  );
  let synced = 0;

  for (const row of rows) {
    if (!row.groupId || row.groupId === row.id) continue;
    const primaryEndDate = primaryEndDates.get(row.groupId);
    if (primaryEndDate === undefined || row.endDate === primaryEndDate) continue;
    await db.update(membersTable)
      .set({ endDate: primaryEndDate, updatedAt: new Date() })
      .where(eq(membersTable.id, row.id));
    synced++;
  }

  logger.info({ synced }, "Group membership expiry-date reconciliation complete");
}

start().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
