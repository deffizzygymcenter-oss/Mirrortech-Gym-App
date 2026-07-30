import app from "./app";
import { logger } from "./lib/logger";
import { initScheduler, initBirthdayScheduler, initPromoScheduler } from "./scheduler.js";
import { seedDefaultAdmin } from "./lib/users.js";
import { runMigrations } from "@workspace/db";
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

  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "Server listening");
    seedDefaultAdmin().catch((err) => logger.error({ err }, "seedDefaultAdmin failed"));
    migrateDevicesFromJson().catch((err) => logger.error({ err }, "migrateDevicesFromJson failed"));
    initScheduler().catch((err) => logger.error({ err }, "initScheduler failed"));
    initBirthdayScheduler().catch((err) => logger.error({ err }, "initBirthdayScheduler failed"));
    initPromoScheduler().catch((err) => logger.error({ err }, "initPromoScheduler failed"));
    startEventPoller(30_000); // poll every 30 s
  });
}

start().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
