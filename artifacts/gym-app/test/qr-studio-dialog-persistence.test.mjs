import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  resolve(here, "../src/components/dashboard/qr-studio-tab.tsx"),
  "utf8",
);
const dashboardSource = await readFile(
  resolve(here, "../src/pages/dashboard.tsx"),
  "utf8",
);
const localSyncClientSource = await readFile(
  resolve(here, "../src/lib/local-sync-client.ts"),
  "utf8",
);

const appCardStart = source.indexOf("function AppCard");
const mainTabStart = source.indexOf("// ─── Main Tab");
const approveDialogStart = source.indexOf("function ApproveDialog");

assert.notEqual(appCardStart, -1, "AppCard should exist");
assert.notEqual(mainTabStart, -1, "QrStudioTab should exist");
assert.notEqual(approveDialogStart, -1, "ApproveDialog should exist");

const appCardSource = source.slice(appCardStart, mainTabStart);
const approveDialogSource = source.slice(approveDialogStart, appCardStart);

test("approval dialog is not owned by the auto-refreshed application card", () => {
  assert.match(appCardSource, /onApprove: \(app: Application\) => void/);
  assert.match(appCardSource, /onApprove\(app\)/);
  assert.doesNotMatch(appCardSource, /approveOpen/);
  assert.doesNotMatch(appCardSource, /<ApproveDialog/);

  assert.match(source, /const \[approvalApp, setApprovalApp\] = useState<Application \| null>\(null\)/);
  assert.match(source, /<Dialog[\s\S]*?open=\{isActive && approvalApp !== null\}/);
  assert.match(source, /onApprove=\{setApprovalApp\}/);
});

test("post-approval actions remain available without an automatic close timer", () => {
  assert.doesNotMatch(approveDialogSource, /setTimeout\(/);
  assert.match(approveDialogSource, /Push to Access Door/);
  assert.match(approveDialogSource, /open=\{isActive && enrollOpen\}/);
  assert.match(approveDialogSource, /printApprovalReceipt\(/);
  assert.match(approveDialogSource, /onApproved\(\);\s*onClose\(\)/);
});

test("QR Studio sends its member push only through the staff-PC local sync API", () => {
  assert.match(approveDialogSource, /fetch\(localSyncUrl\("\/local-sync\/devices"\)/);
  assert.ok(
    approveDialogSource.includes(
      "fetch(localSyncUrl(`/hik/members/${encodeURIComponent(newMember.id)}/sync-to-devices`)",
    ),
  );
  assert.match(approveDialogSource, /body:\s*JSON\.stringify\(\{\s*facePhotoSource:\s*"member-profile"\s*\}\)/);
  assert.match(approveDialogSource, /localPushAvailability !== "available"/);
  assert.doesNotMatch(approveDialogSource, /fetch\(`\/api\/hik\/members\/.*sync-to-devices/);
  assert.match(localSyncClientSource, /http:\/\/127\.0\.0\.1:18081/);
});

test("QR Studio reads terminal face photos only through the staff-PC local sync API", () => {
  assert.match(
    approveDialogSource,
    /fetch\(\s*localSyncUrl\(\s*`\/hik\/members\/\$\{encodeURIComponent\(newMember\.id\)\}\/devices\/\$\{encodeURIComponent\(result\.deviceId\)\}\/face-photo`/,
  );
  assert.match(approveDialogSource, /localSyncAuthHeaders\(token\)/);
  assert.match(approveDialogSource, /cache:\s*"no-store"/);
  assert.match(approveDialogSource, /r\.facePush && \([\s\S]*?button-preview-terminal-face-/);
  assert.doesNotMatch(approveDialogSource, /fetch\(`\/api\/hik\/members\/.*face-photo/);
});

test("QR Studio remains mounted while another dashboard tab is active", () => {
  assert.match(dashboardSource, /const \[qrStudioVisited, setQrStudioVisited\] = useState\(false\)/);
  assert.match(dashboardSource, /qrStudioVisited \|\| activeTab === "qr-studio"/);
  assert.match(dashboardSource, /<QrStudioTab isActive=\{activeTab === "qr-studio"\} \/>/);
  assert.doesNotMatch(dashboardSource, /\{activeTab === "qr-studio" && <QrStudioTab \/>/);

  assert.match(source, /open=\{isActive && approvalApp !== null\}/);
  assert.match(approveDialogSource, /open=\{isActive && enrollOpen\}/);
  assert.match(source, /<Dialog\s+modal=\{false\}/);
  assert.match(approveDialogSource, /<CredentialEnrollmentDialog[\s\S]*?nonModal/);
});

test("hidden QR Studio pauses its polling and refreshes when staff return", () => {
  assert.match(source, /refetchInterval: isActive && !showAll \? applicationRefreshMs : false/);
  assert.match(source, /if \(isActive && hasBeenActive\.current\) refetch\(\)/);
  assert.match(source, /if \(isActive\) hasBeenActive\.current = true/);
});