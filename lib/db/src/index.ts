import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import path from "path";
import * as schema from "./schema/index.js";

const { Pool } = pg;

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
  const migrationsFolder = path.join(process.cwd(), "lib/db/drizzle");
  await migrate(db, { migrationsFolder });
}

export { pool, db };
export * from "./schema/index.js";
export { eq, or, and, desc, asc, sql, gt, lt, gte, lte, inArray, isNull, isNotNull } from "drizzle-orm";
