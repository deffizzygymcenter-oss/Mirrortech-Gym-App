import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

const enabled = process.env.QR_STUDIO_BROWSER_TEST === "1";
const appUrl = process.env.QR_STUDIO_BROWSER_URL ?? "http://127.0.0.1:80/";
const username = process.env.QR_STUDIO_BROWSER_USERNAME ?? "admin";
const password = process.env.QR_STUDIO_BROWSER_PASSWORD;
const chromiumPath = process.env.CHROMIUM_PATH ??
  (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : "chromium");

function frame(payload) {
  const body = Buffer.from(payload);
  const mask = randomBytes(4);
  let header;
  if (body.length < 126) {
    header = Buffer.from([0x81, 0x80 | body.length]);
  } else if (body.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  const masked = Buffer.alloc(body.length);
  for (let i = 0; i < body.length; i += 1) masked[i] = body[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

class CdpClient {
  constructor(webSocketUrl) {
    const url = new URL(webSocketUrl);
    this.socket = createConnection(Number(url.port), url.hostname);
    this.buffer = Buffer.alloc(0);
    this.handshake = false;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    this.socket.on("error", (error) => {
      if (!this.handshake) this.readyReject(error);
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    });
    this.socket.on("data", (chunk) => this.#receive(chunk));
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
  }

  async connect(path) {
    await new Promise((resolve, reject) => {
      this.socket.once("connect", resolve);
      this.socket.once("error", reject);
    });
    const key = randomBytes(16).toString("base64");
    this.socket.write(
      `GET ${path} HTTP/1.1\r\n` +
      "Host: 127.0.0.1\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Key: ${key}\r\n` +
      "Sec-WebSocket-Version: 13\r\n\r\n",
    );
    await this.ready;
    return this;
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.nextId;
    const result = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.socket.write(frame(JSON.stringify({ id, method, params })));
    const response = await result;
    if (response.error) throw new Error(`${method}: ${response.error.message}`);
    return response.result;
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? "Browser evaluation failed");
    }
    return result.result?.value;
  }

  close() {
    this.socket.destroy();
  }

  #receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (!this.handshake) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString();
      if (!header.startsWith("HTTP/1.1 101")) {
        this.readyReject(new Error(`CDP websocket handshake failed: ${header}`));
        return;
      }
      this.buffer = this.buffer.subarray(headerEnd + 4);
      this.handshake = true;
      this.readyResolve();
    }

    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      let offset = 2;
      let length = second & 0x7f;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const masked = (second & 0x80) !== 0;
      const maskOffset = masked ? 4 : 0;
      if (this.buffer.length < offset + maskOffset + length) return;
      const mask = masked ? this.buffer.subarray(offset, offset + 4) : null;
      const payloadOffset = offset + maskOffset;
      const payload = Buffer.from(this.buffer.subarray(payloadOffset, payloadOffset + length));
      this.buffer = this.buffer.subarray(payloadOffset + length);
      if (mask) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      }
      const opcode = first & 0x0f;
      if (opcode === 0x9) {
        this.socket.write(Buffer.from([0x8a, 0]));
      } else if (opcode === 0x1) {
        this.#dispatch(JSON.parse(payload.toString()));
      }
    }
  }

  #dispatch(message) {
    if (message.id && this.pending.has(message.id)) {
      this.pending.get(message.id).resolve(message);
      this.pending.delete(message.id);
      return;
    }
    const listeners = this.listeners.get(message.method) ?? [];
    for (const listener of listeners) listener(message.params);
  }
}

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${options?.method ?? "GET"} ${url} returned ${response.status}`);
  return response.json();
}

async function waitFor(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function stopBrowser(browser, profile) {
  if (!browser.killed) browser.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => browser.once("exit", resolve)),
    sleep(2000),
  ]);
  if (!browser.killed && browser.exitCode === null) browser.kill("SIGKILL");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(profile, { recursive: true, force: true });
      return;
    } catch (error) {
      if (error.code !== "ENOTEMPTY" || attempt === 4) throw error;
      await sleep(250);
    }
  }
}

async function launchBrowser() {
  const debugPort = 9335;
  const profile = await mkdtemp(join(tmpdir(), "qr-studio-browser-"));
  const browser = spawn(chromiumPath, [
    "--headless",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    `--user-data-dir=${profile}`,
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${debugPort}`,
    "about:blank",
  ], { stdio: "ignore" });

  try {
    await waitFor(async () => {
      try {
        await fetch(`http://127.0.0.1:${debugPort}/json/version`);
        return true;
      } catch {
        return false;
      }
    }, 10000, "Chromium DevTools endpoint");

    const target = await json(
      `http://127.0.0.1:${debugPort}/json/new?${encodeURI(appUrl)}`,
      { method: "PUT" },
    );
    const client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect(new URL(target.webSocketDebuggerUrl).pathname);
    return { browser, client, profile };
  } catch (error) {
    await stopBrowser(browser, profile);
    throw error;
  }
}

test("QR Studio pauses hidden polling and catches up on return", {
  skip: !enabled ? "Set QR_STUDIO_BROWSER_TEST=1 to run the authenticated browser test" : false,
  timeout: 90000,
}, async () => {
  if (!password) {
    throw new Error("QR_STUDIO_BROWSER_PASSWORD is required when QR_STUDIO_BROWSER_TEST is enabled");
  }
  const { browser, client, profile } = await launchBrowser();
  const applicationRequests = [];
  client.on("Network.requestWillBeSent", ({ request }) => {
    if (request.method === "GET" && request.url.includes("/api/applications")) {
      applicationRequests.push({ at: Date.now(), url: request.url });
    }
  });

  try {
    await client.send("Network.enable");
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Page.navigate", { url: appUrl });
    await waitFor(
      () => client.evaluate("document.querySelector('input[type=password]') !== null"),
      15000,
      "login form",
    );

    const loginResult = await client.evaluate(`(() => {
      const inputs = [...document.querySelectorAll("input")];
      const username = inputs.find((input) => input.type === "text");
      const password = inputs.find((input) => input.type === "password");
      const form = document.querySelector("form");
      if (!username || !password || !form) return { ok: false, reason: "login controls missing" };
      const setValue = (input, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      };
      setValue(username, ${JSON.stringify(username)});
      setValue(password, ${JSON.stringify(password)});
      form.requestSubmit();
      return { ok: true };
    })()`);
    assert.deepEqual(loginResult, { ok: true });
    await waitFor(
      () => client.evaluate("document.querySelector('[data-testid=\"nav-qr-studio\"]') !== null"),
      15000,
      "dashboard after login",
    );

    await client.evaluate(`document.querySelector('[data-testid="nav-qr-studio"]').click()`);
    await waitFor(
      () => client.evaluate("document.body.innerText.includes('Pending Applications')"),
      15000,
      "QR Studio content",
    );
    await sleep(2000);
    assert.ok(applicationRequests.length >= 1, "QR Studio should request applications after activation");

    const hiddenStart = Date.now();
    await client.evaluate(`document.querySelector('[data-testid="nav-members"]').click()`);
    await waitFor(
      () => client.evaluate("document.body.innerText.includes('Member Management')"),
      10000,
      "Members tab",
    );
    await sleep(16000);
    const hiddenRequests = applicationRequests.filter(({ at }) => at >= hiddenStart);
    assert.equal(
      hiddenRequests.length,
      0,
      `hidden QR Studio made application requests: ${JSON.stringify(hiddenRequests)}`,
    );

    const returnStart = Date.now();
    await client.evaluate(`document.querySelector('[data-testid="nav-qr-studio"]').click()`);
    await waitFor(
      () => client.evaluate("document.body.innerText.includes('Pending Applications')"),
      10000,
      "QR Studio after return",
    );
    await sleep(4000);
    const returnRequests = applicationRequests.filter(({ at }) => at >= returnStart);
    assert.equal(
      returnRequests.length,
      1,
      `returning to QR Studio should trigger exactly one catch-up request: ${JSON.stringify(returnRequests)}`,
    );
  } finally {
    client.close();
    await stopBrowser(browser, profile);
  }
});