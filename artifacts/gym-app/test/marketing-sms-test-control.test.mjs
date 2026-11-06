import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/components/dashboard/marketing-tab.tsx", import.meta.url),
  "utf8",
);

test("Marketing setup sends an authenticated one-recipient SMS test", () => {
  assert.match(source, /Test SMS delivery/);
  assert.doesNotMatch(source, /0241774548/);
  assert.match(source, /fetch\("\/api\/notifications\/test"/);
  assert.match(source, /headers: \{ "Content-Type": "application\/json", \.\.\.authHeader\(\) \}/);
  assert.match(source, /body: JSON\.stringify\(\{ phone \}\)/);
  assert.match(source, /Sends one real SMS to this number/);
  assert.match(source, /Arkesel accepted the SMS/);
  assert.match(source, /Confirm that it arrived/);
});

