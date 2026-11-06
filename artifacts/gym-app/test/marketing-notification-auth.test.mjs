import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/components/dashboard/marketing-tab.tsx", import.meta.url),
  "utf8",
);

test("Marketing config and send-log reads use staff authentication", () => {
  assert.match(
    source,
    /fetch\("\/api\/notifications\/config", \{ headers: authHeader\(\) \}\)/,
  );
  assert.match(
    source,
    /fetch\("\/api\/notifications\/log", \{ headers: authHeader\(\) \}\)/,
  );
  assert.match(source, /Could not load messaging configuration/);
  assert.match(source, /if \(!r\.ok\) throw new Error\(`Request failed \(\$\{r\.status\}\)`\)/);
});
