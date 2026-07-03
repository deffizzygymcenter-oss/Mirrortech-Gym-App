import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import * as schema from "./schema/index.js";

const { Pool } = pg;

function findWorkspaceRoot(startDir: string): string {
  let dir = startDir;
  while (true) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

// On Replit, DATABASE_URL is injected automatically as a runtime secret.
// Outside of Replit (e.g. the gym PC), load it from a .env file at the
// workspace root if it isn't already set in the environment.
if (!process.env.DATABASE_URL) {
  const envPath = path.join(findWorkspaceRoot(process.cwd()), ".env");
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

function createDb() {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Add your Neon connection string as DATABASE_URL in environment secrets.",
    );
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  return { pool, db: drizzle(pool, { schema }) };
}

const { pool, db } = createDb();

export async function runMigrations(): Promise<void> {
  const migrationsFolder = path.join(findWorkspaceRoot(process.cwd()), "lib/db/drizzle");
  await migrate(db, { migrationsFolder });
}

export { pool, db };
export * from "./schema/index.js";
export { eq, or, and, desc, asc, sql, gt, lt, gte, lte, inArray, isNull, isNotNull } from "drizzle-orm";
