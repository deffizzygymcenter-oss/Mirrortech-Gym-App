// Windows-safe API server starter.
// Reads DATABASE_URL and SESSION_SECRET from .env.gym in this directory.
// This avoids pm2 daemon losing system env vars on restart.

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const envFile = resolve(__dirname, ".env.gym");

try {
  const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key && !process.env[key]) process.env[key] = val;
  }
} catch (e) {
  console.error("ERROR: Could not read .env.gym at", envFile);
  console.error(e.message);
  process.exit(1);
}

process.env.PORT = process.env.PORT || "18081";
process.env.NODE_ENV = process.env.NODE_ENV || "production";

// This entry point is only for the front-desk workstation. Keep it safe even
// if an old .env.gym contains settings from the former remote-only setup.
process.env.API_BIND_HOST = "127.0.0.1";
process.env.LOCAL_SYNC_ONLY = "true";
process.env.HIKVISION_LOCAL_MODE = "true";
process.env.BACKGROUND_WORKERS_ENABLED = "false";

if (!process.env.DATABASE_URL) {
  console.error("ERROR: DATABASE_URL not found in .env.gym — check C:\\ishield\\.env.gym");
  process.exit(1);
}

await import("./artifacts/api-server/dist/index.mjs");
