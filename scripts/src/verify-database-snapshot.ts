/**
 * Produces a data-free integrity snapshot for the database selected by
 * DATABASE_URL. Run it against Neon before export and Supabase after import,
 * save each JSON result outside the repository, and compare the results.
 */
import { db, pool, sql } from "@workspace/db";

const requiredTables = [
  "members",
  "attendance",
  "expenses",
  "packages",
  "users",
  "devices",
  "applications",
  "notification_logs",
  "app_settings",
  "paystack_orders",
  "staff_alerts",
] as const;

type CountRow = { table_name: string; row_count: string };
type CheckRow = { name: string; failures: string };

async function main(): Promise<void> {
  const tables = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
  `);
  const present = new Set(
    (tables.rows as Array<{ table_name: string }>).map((row) => row.table_name),
  );
  const missingTables = requiredTables.filter((table) => !present.has(table));

  const counts = await db.execute(sql`
    SELECT 'members' AS table_name, count(*)::text AS row_count FROM members
    UNION ALL SELECT 'attendance', count(*)::text FROM attendance
    UNION ALL SELECT 'expenses', count(*)::text FROM expenses
    UNION ALL SELECT 'packages', count(*)::text FROM packages
    UNION ALL SELECT 'users', count(*)::text FROM users
    UNION ALL SELECT 'devices', count(*)::text FROM devices
    UNION ALL SELECT 'applications', count(*)::text FROM applications
    UNION ALL SELECT 'notification_logs', count(*)::text FROM notification_logs
    UNION ALL SELECT 'app_settings', count(*)::text FROM app_settings
    UNION ALL SELECT 'paystack_orders', count(*)::text FROM paystack_orders
    UNION ALL SELECT 'staff_alerts', count(*)::text FROM staff_alerts
    ORDER BY table_name
  `);

  const checks = await db.execute(sql`
    SELECT 'duplicate_member_employee_numbers' AS name,
      count(*)::text AS failures
    FROM (
      SELECT employee_no FROM members GROUP BY employee_no HAVING count(*) > 1
    ) duplicates
    UNION ALL
    SELECT 'paystack_orders_missing_member',
      count(*)::text
    FROM paystack_orders orders
    WHERE orders.member_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM members WHERE members.id = orders.member_id)
    UNION ALL
    SELECT 'renewal_applications_missing_member',
      count(*)::text
    FROM applications
    WHERE renewal_member_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM members WHERE members.id = renewal_member_id)
  `);

  const snapshot = {
    generatedAt: new Date().toISOString(),
    missingTables,
    counts: counts.rows as CountRow[],
    integrityChecks: checks.rows as CheckRow[],
  };

  console.log(JSON.stringify(snapshot, null, 2));

  const hasFailures =
    missingTables.length > 0 ||
    (checks.rows as CheckRow[]).some((check) => Number(check.failures) > 0);
  if (hasFailures) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("Database snapshot verification failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });