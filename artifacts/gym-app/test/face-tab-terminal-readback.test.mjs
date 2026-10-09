import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  resolve(here, "../src/components/dashboard/face-tab.tsx"),
  "utf8",
);

const readbackStart = source.indexOf("const handleOpenTerminalFace = async");
const readbackEnd = source.indexOf("const handleOpenJohnLocalFacePush", readbackStart);
assert.notEqual(readbackStart, -1, "persistent terminal face readback handler should exist");
assert.notEqual(readbackEnd, -1, "readback handler section should be bounded");
const readbackSource = source.slice(readbackStart, readbackEnd);

test("persistent terminal face readback is limited to John’s MBR15769 record", () => {
  assert.match(source, /const JOHN_FACE_READBACK_EMPLOYEE_NO = "MBR15769"/);
  assert.match(source, /m\.employeeNo === JOHN_FACE_READBACK_EMPLOYEE_NO &&/);
  assert.match(readbackSource, /member\.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO/);
});

test("terminal face readback uses only the local staff-PC API and does not write", () => {
  assert.match(readbackSource, /localSyncUrl\("\/local-sync\/devices"\)/);
  assert.match(
    readbackSource,
    /\/hik\/members\/\$\{encodeURIComponent\(terminalFaceMember\.id\)\}\/devices\/\$\{encodeURIComponent\(device\.id\)\}\/face-photo/,
  );
  assert.match(readbackSource, /localSyncAuthHeaders\(token\)/);
  assert.match(readbackSource, /cache:\s*"no-store"/);
  assert.doesNotMatch(readbackSource, /sync-to-devices|method:\s*"(POST|PUT|DELETE)"/);
});

test("John’s profile-face push uses only the dedicated staff-PC endpoint", () => {
  const pushStart = source.indexOf("const handlePushJohnLocalFace = async");
  const pushEnd = source.indexOf("const handleUpload = async", pushStart);
  assert.notEqual(pushStart, -1, "John-only local face push handler should exist");
  assert.notEqual(pushEnd, -1, "local face push handler section should be bounded");
  const pushSource = source.slice(pushStart, pushEnd);

  assert.match(pushSource, /member\.employeeNo !== JOHN_FACE_READBACK_EMPLOYEE_NO/);
  assert.match(pushSource, /localSyncUrl\("\/local-sync\/john-face\/push"\)/);
  assert.match(pushSource, /method:\s*"POST"/);
  assert.match(pushSource, /expectedProfilePhotoUrl:\s*member\.photoUrl/);
  assert.doesNotMatch(pushSource, /sync-to-devices|\/hik\/devices|\/hik\/members/);
  assert.match(source, /data-testid="button-push-john-local-face"/);
  assert.match(source, /192\.168\.0\.118/);
});
