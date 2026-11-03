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

test("each member card can sync available details with or without a profile photo", () => {
  assert.match(membersSource, /data-testid=\{`button-local-push-\$\{m\.id\}`\}/);
  assert.match(membersSource, /disabled=\{localPushingId === m\.id\}/);
  assert.match(membersSource, /pushMemberToLocalTerminal\(\s*member\.id,\s*token,\s*Boolean\(member\.photoUrl\?\.trim\(\)\)/);
  assert.doesNotMatch(membersSource, /if \(!localPushMember\?\.photoUrl\?\.trim\(\)/);
  assert.match(membersSource, /If no face photo is available,\s*the member details and saved card are still synced/);
  assert.match(membersSource, /Confirm local push/);
});

test("local member push targets the gym-PC helper and only forces the saved profile photo when present", () => {
  assert.match(clientSource, /localSyncUrl\(`\/hik\/members\/\$\{encodeURIComponent\(memberId\)\}\/sync-to-devices`\)/);
  assert.match(clientSource, /useMemberProfilePhoto\s*\?\s*\{\s*facePhotoSource:\s*"member-profile"\s*\}\s*:\s*\{\}/);
  assert.match(clientSource, /result\.success !== true/);
});
