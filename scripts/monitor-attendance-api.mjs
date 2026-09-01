#!/usr/bin/env node

/**
 * External smoke checks for the persistent attendance API.
 *
 * This script intentionally uses only Node's built-in fetch implementation so
 * it can run from a scheduled GitHub Actions runner without project installs.
 */

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_API_URL = "https://deffizzy-api-production.up.railway.app";

const checkArg = process.argv.find((arg) => arg.startsWith("--check="));
const requestedCheck = checkArg ? checkArg.slice("--check=".length) : "all";
const validChecks = new Set(["all", "health", "db", "sse"]);

if (!validChecks.has(requestedCheck)) {
  console.error(
    `Unknown check "${requestedCheck}". Use all, health, db, or sse.`,
  );
  process.exit(2);
}

const apiUrl = (process.env.ATTENDANCE_API_URL || DEFAULT_API_URL).replace(
  /\/+$/,
  "",
);

try {
  const parsed = new URL(apiUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("must use http or https");
  }
} catch (error) {
  console.error(`Invalid ATTENDANCE_API_URL "${apiUrl}": ${error.message}`);
  process.exit(2);
}

const checks =
  requestedCheck === "all" ? ["health", "db", "sse"] : [requestedCheck];
const failures = [];

function endpoint(path) {
  return `${apiUrl}${path}`;
}

function isSuspended(status, body) {
  return (
    status === 402 ||
    /suspend(ed|ion)?|service is sleeping|service unavailable due to inactivity|railway.*sleep/i.test(
      body,
    )
  );
}

async function fetchWithTimeout(
  url,
  init = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readTextWithTimeout(response, timeoutMs = DEFAULT_TIMEOUT_MS) {
  let timer;
  try {
    return await Promise.race([
      response.text(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkJson(name, path, expected) {
  const url = endpoint(path);

  try {
    const response = await fetchWithTimeout(url, {
      headers: { Accept: "application/json" },
    });
    const body = await readTextWithTimeout(response);

    if (isSuspended(response.status, body)) {
      throw new Error(`service appears suspended (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status}: ${body.slice(0, 240) || "empty response"}`,
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error(
        `expected JSON, received: ${body.slice(0, 240) || "empty response"}`,
      );
    }

    for (const [key, value] of Object.entries(expected)) {
      if (parsed?.[key] !== value) {
        throw new Error(`unexpected payload: ${body.slice(0, 240)}`);
      }
    }

    console.log(`PASS ${name}: ${response.status} ${path}`);
  } catch (error) {
    const message =
      error?.name === "AbortError"
        ? `timed out after ${DEFAULT_TIMEOUT_MS}ms`
        : error instanceof Error
          ? error.message
          : String(error);
    failures.push(`${name} ${path}: ${message}`);
    console.error(`FAIL ${name}: ${message}`);
  }
}

async function checkSse() {
  const path = "/api/attendance/stream";
  const url = endpoint(path);
  let reader;

  try {
    const response = await fetchWithTimeout(
      url,
      {
        headers: {
          Accept: "text/event-stream",
          "Cache-Control": "no-cache",
        },
      },
      DEFAULT_TIMEOUT_MS,
    );

    const bodyPreview = response.body
      ? ""
      : await readTextWithTimeout(response);
    if (isSuspended(response.status, bodyPreview)) {
      throw new Error(`service appears suspended (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status}: ${bodyPreview.slice(0, 240) || "empty response"}`,
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("text/event-stream")) {
      throw new Error(
        `expected text/event-stream, received ${contentType || "no content type"}`,
      );
    }
    if (!response.body) {
      throw new Error("response did not include a readable stream");
    }

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let eventData = "";
    const deadline = Date.now() + DEFAULT_TIMEOUT_MS;

    while (Date.now() < deadline && !eventData.includes("\n\n")) {
      const remaining = Math.max(1, deadline - Date.now());
      const timeout = new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`timed out after ${DEFAULT_TIMEOUT_MS}ms`)),
          remaining,
        ),
      );
      const result = await Promise.race([reader.read(), timeout]);
      if (result.done) break;
      eventData += decoder.decode(result.value, { stream: true });
    }

    if (!eventData.includes("data:")) {
      throw new Error("connected but did not receive an SSE data event");
    }
    if (!eventData.includes('"type":"connected"')) {
      throw new Error(
        `received an unexpected first SSE event: ${eventData.slice(0, 240)}`,
      );
    }

    console.log(`PASS SSE stream: ${response.status} ${path}`);
  } catch (error) {
    const message =
      error?.name === "AbortError"
        ? `timed out after ${DEFAULT_TIMEOUT_MS}ms`
        : error instanceof Error
          ? error.message
          : String(error);
    failures.push(`SSE ${path}: ${message}`);
    console.error(`FAIL SSE stream: ${message}`);
  } finally {
    if (reader) await reader.cancel().catch(() => {});
  }
}

await Promise.all([
  checks.includes("health")
    ? checkJson("API health", "/api/healthz", { status: "ok" })
    : undefined,
  checks.includes("db")
    ? checkJson("Database health", "/api/healthz/db", { db: "ok" })
    : undefined,
  checks.includes("sse") ? checkSse() : undefined,
]);

if (failures.length > 0) {
  console.error(`\n${failures.length} attendance API check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log(`All requested attendance API checks passed for ${apiUrl}.`);
}
