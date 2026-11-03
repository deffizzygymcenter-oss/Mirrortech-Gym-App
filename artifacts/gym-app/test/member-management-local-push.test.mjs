import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [membersSource, clientSource] = await Promise.all([
  readFile(resolve(here, "../src/components/dashboard/members-tab.tsx"), "utf8"),
  readFile(resolve(here, "../src/lib/local-sync-client.ts"), "utf8"),
]);

test("each member card has a local push action with photo-aware availability", () => {
  assert.match(membersSource, /data-testid=\{`button-local-push-\$\{m\.id\}`\}/);
  assert.match(membersSource, /disabled=\{!m\.photoUrl\?\.trim\(\)/);
  assert.match(membersSource, /pushMemberToLocalTerminal\(member\.id,\s*token\)/);
  assert.match(membersSource, /Confirm local push/);
});

test("local member push targets the gym-PC helper and selects the saved profile photo", () => {
  assert.match(clientSource, /localSyncUrl\(`\/hik\/members\/\$\{encodeURIComponent\(memberId\)\}\/sync-to-devices`\)/);
  assert.match(clientSource, /facePhotoSource:\s*"member-profile"/);
  assert.match(clientSource, /result\.success !== true/);
});
