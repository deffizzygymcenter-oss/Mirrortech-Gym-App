import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dir = dirname(fileURLToPath(import.meta.url));
const lines = readFileSync(resolve(__dir, '.env.gym'), 'utf8').split(/\r?\n/);
for (const raw of lines) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  const k = line.slice(0, eq).trim();
  const v = line.slice(eq + 1).trim();
  if (k && !process.env[k]) process.env[k] = v;
}
process.env.PORT = '8080';
process.env.NODE_ENV = 'production';
if (!process.env.DATABASE_URL) { console.error('ERROR: DATABASE_URL not in .env.gym'); process.exit(1); }
await import('./artifacts/api-server/dist/index.mjs');