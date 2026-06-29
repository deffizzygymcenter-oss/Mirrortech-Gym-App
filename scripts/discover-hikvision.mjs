#!/usr/bin/env node
/**
 * iSHIELD — Hikvision Local Network Discovery Script
 * ===================================================
 * Run this on any PC connected to your gym's Wi-Fi or LAN.
 * It scans every address on your local subnet for Hikvision access
 * control devices and prints a table of what it finds.
 *
 * Requirements: Node.js 18+ (no extra packages needed)
 * Usage:        node discover-hikvision.mjs [--subnet 192.168.1] [--port 80] [--timeout 1000]
 *
 * Once you have the IP, go to Access Control → Register Hardware in iSHIELD
 * and enter your router's PUBLIC IP (or DDNS hostname) + the forwarded port.
 */

import net from "net";
import http from "http";
import os from "os";

// ── CLI args ──────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
function getArg(flag, def) {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : def;
}
const FORCED_SUBNET = getArg("--subnet", null);   // e.g. "192.168.0"
const PORT          = parseInt(getArg("--port", "80"), 10);
const TIMEOUT_MS    = parseInt(getArg("--timeout", "1000"), 10);
const CONCURRENCY   = parseInt(getArg("--concurrency", "254"), 10);

// ── Detect local subnet ───────────────────────────────────────────────────────
function detectSubnets() {
  if (FORCED_SUBNET) return [FORCED_SUBNET];
  const subnets = new Set();
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces ?? []) {
      if (iface.family !== "IPv4" || iface.internal) continue;
      // e.g. "192.168.1.45" → "192.168.1"
      const parts = iface.address.split(".");
      subnets.add(parts.slice(0, 3).join("."));
    }
  }
  return [...subnets];
}

// ── TCP port probe ────────────────────────────────────────────────────────────
function probeTcp(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port });
    const timer = setTimeout(() => { sock.destroy(); resolve(false); }, timeoutMs);
    sock.once("connect", () => { clearTimeout(timer); sock.destroy(); resolve(true); });
    sock.once("error",   () => { clearTimeout(timer); resolve(false); });
  });
}

// ── Hikvision ISAPI probe (no auth required for deviceInfo on most models) ────
function probeHikvision(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const req = http.get(
      { host, port, path: "/ISAPI/System/deviceInfo", timeout: timeoutMs },
      (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => {
          // Even a 401 means it IS a Hikvision device
          if (res.statusCode === 401 || res.statusCode === 403) {
            resolve({ isHikvision: true, name: null, model: null, serial: null, authRequired: true });
            return;
          }
          const name   = (body.match(/<deviceName>([^<]+)<\/deviceName>/)    || [])[1] || null;
          const model  = (body.match(/<model>([^<]+)<\/model>/)               || [])[1] || null;
          const serial = (body.match(/<serialNumber>([^<]+)<\/serialNumber>/) || [])[1] || null;
          const isHik  = body.includes("<DeviceInfo") || body.includes("Hikvision") || !!name || !!model;
          resolve({ isHikvision: isHik, name, model, serial, authRequired: false });
        });
      },
    );
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve({ isHikvision: false }); });
    req.once("error", () => resolve({ isHikvision: false }));
  });
}

// ── Scan a subnet ─────────────────────────────────────────────────────────────
async function scanSubnet(subnet) {
  const hosts = Array.from({ length: 254 }, (_, i) => `${subnet}.${i + 1}`);
  const found = [];
  let scanned = 0;

  process.stdout.write(`\nScanning ${subnet}.1 – ${subnet}.254 on port ${PORT} ...\n`);

  // Process in batches of CONCURRENCY
  for (let i = 0; i < hosts.length; i += CONCURRENCY) {
    const batch = hosts.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (host) => {
        const open = await probeTcp(host, PORT, TIMEOUT_MS);
        scanned++;
        if (i % 50 === 0) process.stdout.write(`\r  Checked ${scanned}/254...`);
        if (!open) return null;
        const hik = await probeHikvision(host, PORT, TIMEOUT_MS);
        if (!hik.isHikvision) return null;
        return { host, port: PORT, ...hik };
      }),
    );
    found.push(...results.filter(Boolean));
  }
  process.stdout.write(`\r  Checked 254/254.     \n`);
  return found;
}

// ── Pretty-print results ──────────────────────────────────────────────────────
function printResults(all) {
  console.log("\n" + "=".repeat(70));
  if (!all.length) {
    console.log("  No Hikvision devices found on the scanned subnet(s).");
    console.log("  Try: --subnet 10.0.0  or  --port 8080  if your network uses different settings.");
  } else {
    console.log(`  Found ${all.length} Hikvision device(s):\n`);
    console.log(
      "  " + ["IP Address", "Port", "Device Name", "Model", "Serial Number", "Auth?"]
        .map((h, i) => h.padEnd([17, 6, 22, 22, 20, 6][i]))
        .join("  "),
    );
    console.log("  " + "-".repeat(99));
    for (const d of all) {
      console.log(
        "  " + [
          d.host.padEnd(17),
          String(d.port).padEnd(6),
          (d.name   || "(unknown)").padEnd(22),
          (d.model  || "(unknown)").padEnd(22),
          (d.serial ? d.serial : d.authRequired ? "(login required)" : "(unknown)").padEnd(20),
          d.authRequired ? "yes" : "no",
        ].join("  "),
      );
    }
    console.log("\n  ✓ Next steps:");
    console.log("    1. Note the IP address above (this is your LOCAL LAN address).");
    console.log("    2. Log in to your router and port-forward port " + PORT + " → that local IP.");
    console.log("    3. Find your router's public IP at https://api.ipify.org");
    console.log("    4. In iSHIELD → Access Control → Register Hardware, enter:");
    console.log("       IP/Host: <your public IP>   Port: <forwarded port>");
    console.log("    Alternatively, enable HiDDNS on the device for a stable hostname.");
  }
  console.log("=".repeat(70) + "\n");
}

// ── Main ──────────────────────────────────────────────────────────────────────
(async () => {
  console.log("\niSHIELD — Hikvision Network Discovery");
  console.log("======================================");
  console.log(`Port: ${PORT}  |  Timeout: ${TIMEOUT_MS}ms  |  Concurrency: ${CONCURRENCY}`);

  const subnets = detectSubnets();
  if (!subnets.length) {
    console.error("\nCould not detect local network. Run with --subnet 192.168.1");
    process.exit(1);
  }
  console.log(`Detected subnet(s): ${subnets.join(", ")}`);

  const all = [];
  for (const subnet of subnets) {
    const found = await scanSubnet(subnet);
    all.push(...found);
  }

  printResults(all);
})();
