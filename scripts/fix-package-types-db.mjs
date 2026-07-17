/**
 * fix-package-types-db.mjs
 * Run on the gym PC from C:\ishield:
 *   node scripts/fix-package-types-db.mjs
 *
 * Reads DATABASE_URL from .env.gym and directly updates packageType
 * for Group & Family packages via SQL — bypasses the API entirely.
 */

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { createRequire } from "module";

// ── Load .env.gym ──────────────────────────────────────────────────────
let dbUrl = "";
try {
  const env = readFileSync(".env.gym", "utf8");
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^DATABASE_URL\s*=\s*"?([^"]+)"?\s*$/);
    if (m) { dbUrl = m[1].trim(); break; }
  }
} catch {
  console.error("ERROR: Could not read .env.gym — run from C:\\ishield");
  process.exit(1);
}
if (!dbUrl) { console.error("ERROR: DATABASE_URL not found in .env.gym"); process.exit(1); }
console.log("DB URL found (masked):", dbUrl.replace(/:([^:@]+)@/, ":***@"));

// ── Connect via postgres.js ────────────────────────────────────────────
// postgres is a dependency of lib/db — resolve it using proper Windows paths
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

let postgres;
const searchDirs = [
  join(root, "lib", "db", "node_modules", "postgres"),
  join(root, "node_modules", "postgres"),
];
for (const dir of searchDirs) {
  try {
    let pkg; try { pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")); } catch { continue; }
    const main = join(dir, pkg.exports?.["."]?.import ?? pkg.main ?? "src/index.js");
    postgres = (await import(pathToFileURL(main).href)).default;
    if (postgres) break;
  } catch { /* try next */ }
}
// fallback: use createRequire from lib/db
if (!postgres) {
  try {
    const req = createRequire(join(root, "lib", "db", "package.json"));
    postgres = req("postgres");
  } catch { /* ignore */ }
}
if (!postgres) {
  console.error("ERROR: cannot load postgres module.");
  console.error("Try: cd C:\\ishield && pnpm install");
  process.exit(1);
}

const sql = postgres(dbUrl, { ssl: "require", max: 1 });

// ── Names that belong in Group & Family ───────────────────────────────
const GROUP_NAMES = [
  "Group Package(10-20 Persons)",
  "Group Package (10-20 Persons)",
  "Group Package(20 Persons & Above)",
  "Group Package (20 Persons & Above)",
  "Family of Two",
  "Family of Four",
];

try {
  // Show current state
  const all = await sql`SELECT id, name, "packageType", price FROM packages ORDER BY "packageType", name`;
  console.log("\nCurrent packages:");
  for (const p of all) console.log(`  [${(p.packageType ?? "null").padEnd(10)}] ${p.name.padEnd(40)} GH₵${p.price}`);

  // Move group-named packages to packageType = 'group'
  let moved = 0;
  for (const name of GROUP_NAMES) {
    const r = await sql`
      UPDATE packages SET "packageType" = 'group', "minMembers" = GREATEST(COALESCE("minMembers", 1), 2)
      WHERE LOWER(TRIM(name)) = LOWER(${name}) AND ("packageType" IS NULL OR "packageType" != 'group')
      RETURNING id, name`;
    if (r.length) { console.log(`\nMOVED to group: ${r[0].name}`); moved += r.length; }
  }

  // Delete old seeded group packages (ones NOT in our real names list) that have no members enrolled
  const nameLower = GROUP_NAMES.map(n => n.toLowerCase());
  const old = await sql`
    SELECT p.id, p.name, p.price FROM packages p
    WHERE p."packageType" = 'group'
      AND LOWER(TRIM(p.name)) != ALL(${nameLower})
      AND NOT EXISTS (SELECT 1 FROM members m WHERE m."packageName" = p.name)`;
  for (const p of old) {
    await sql`DELETE FROM packages WHERE id = ${p.id}`;
    console.log(`DELETED old seeded pkg: ${p.name} GH₵${p.price}`);
  }

  // Final state
  const final = await sql`SELECT name, "packageType", price FROM packages ORDER BY "packageType", name`;
  console.log("\n=== Final packages ===");
  for (const p of final) console.log(`  [${(p.packageType ?? "null").padEnd(10)}] ${p.name.padEnd(40)} GH₵${p.price}`);
  console.log(`\nDone — ${moved} package(s) moved to group. Hard-refresh the browser.\n`);
} finally {
  await sql.end();
}
