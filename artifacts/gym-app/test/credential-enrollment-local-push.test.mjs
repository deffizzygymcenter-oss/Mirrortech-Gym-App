import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  resolve(here, "../src/components/dashboard/credential-enrollment-dialog.tsx"),
  "utf8",
);

test("fingerprint push is available only through the staff-PC local sync API", () => {
  assert.match(source, /fetch\(localSyncUrl\("\/local-sync\/devices"\)/);
  assert.match(source, /Array\.isArray\(data\.devices\).*data\.devices\.some\(\(device\) => device\.ready\)/s);
  assert.match(source, /localPushAvailability !== "available"/);
  assert.match(
    source,
    /fetch\(localSyncUrl\(`\/hik\/members\/\$\{encodeURIComponent\(member\.id\)\}\/fingerprint-to-devices`\)/,
  );
  assert.match(source, /localSyncAuthHeaders\(token\)/);
  assert.match(source, /Push Fingerprint Locally/);
  assert.match(source, /No cloud device push is used/);
  assert.doesNotMatch(source, /fetch\(`\/api\/hik\/members\/.*fingerprint-to-devices/);
});
