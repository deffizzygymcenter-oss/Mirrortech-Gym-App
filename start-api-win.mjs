// Windows-safe API server starter.
// Sets required env vars before the compiled bundle reads them.
process.env.PORT = process.env.PORT || "8080";
process.env.NODE_ENV = process.env.NODE_ENV || "production";

// DATABASE_URL and SESSION_SECRET must be set as Windows system env vars.
if (!process.env.DATABASE_URL) {
  console.error("ERROR: DATABASE_URL environment variable is not set.");
  console.error("Run this in an elevated PowerShell then restart your terminal:");
  console.error('  [System.Environment]::SetEnvironmentVariable("DATABASE_URL", "<neon-url>", "Machine")');
  process.exit(1);
}

await import("./artifacts/api-server/dist/index.mjs");
