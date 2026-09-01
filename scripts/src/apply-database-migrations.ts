/**
 * Applies the checked-in Drizzle migrations to the database selected by
 * DATABASE_URL, then closes the connection. Use this for an empty Supabase
 * staging project; it never imports or exports application data.
 */
import { pool, runMigrations } from "@workspace/db";

async function main(): Promise<void> {
  await runMigrations();
  console.log("Database schema is ready.");
}

main()
  .catch((error) => {
    console.error("Database migration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });