import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/components/dashboard/marketing-tab.tsx", import.meta.url),
  "utf8",
);

test("Marketing notification reads use staff auth and reject unauthorized responses", () => {
  assert.match(source, /function staffGet\(url: string\): Promise<Response>/);
  assert.match(source, /fetch\(url, \{ headers: authHeader\(\) \}\)/);
  assert.match(source, /if \(!response\.ok\) throw new Error\(`Request failed \(\$\{response\.status\}\)`\)/);

  for (const endpoint of [
    "/api/notifications/birthday/schedule",
    "/api/notifications/birthdays?days=30",
    "/api/notifications/payment/config",
    "/api/notifications/schedule",
    "/api/notifications/config",
    "/api/notifications/log",
  ]) {
    assert.ok(source.includes(`staffGet("${endpoint}")`), `${endpoint} should use staffGet`);
  }
  assert.match(source, /staffGet\(url\)/);
  assert.match(source, /staffGet\(`\/api\/notifications\/expiring\?days=\$\{days\}`\)/);
  assert.match(source, /Could not load memberships/);
  assert.match(source, /staffGet\("\/api\/members\/summary"\)/);
  assert.doesNotMatch(source, /fetch\(`\/api\/members`\)/);
  assert.match(source, /staffGet\("\/api\/marketing\/promo-schedule"\)/);
  assert.match(source, /Bulk send returned a non-JSON response/);
  assert.match(source, /memberCount === null \|\| memberCount === 0/);
  assert.match(source, /Could not load audience count/);
  assert.match(source, /entry\.error \|\| entry\.waError/);
  assert.match(source, /Reason:/);
  assert.match(source, /ARKESEL_UNICODE_SMS_MAX_CHARACTERS/);
  assert.match(source, /sampleSmsTooLong/);
});
