import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  resolve(here, "../src/components/dashboard/marketing-tab.tsx"),
  "utf8",
);

test("marketing setup instructions match production provider configuration", () => {
  assert.match(source, /Email \(Brevo API\)/);
  assert.match(source, /BREVO_API_KEY/);
  assert.match(source, /ARKESEL_API_KEY/);
  assert.match(source, /Render API service/);
  assert.match(source, /OUTBOUND_MESSAGES_ENABLED/);
  assert.doesNotMatch(source, /SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|Replit Secrets/);
});
