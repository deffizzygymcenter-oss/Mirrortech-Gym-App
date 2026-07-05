import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "dist", "public");
const port = Number(process.env.PORT || 3000);

/**
 * Hikvision LAN relay: the API server (on Render) talks to the device using
 * the tunnel domain instead of its LAN IP, since Render cannot reach the LAN
 * directly. Any request to `/ISAPI/*` that hits this server gets forwarded
 * to the device on the local network, and the response is piped straight
 * back — no changes needed elsewhere since ISAPI paths always start with
 * `/ISAPI`.
 */
const hikvisionTarget = {
  host: process.env.HIKVISION_LAN_HOST || "192.168.0.122",
  port: Number(process.env.HIKVISION_LAN_PORT) || 443,
  protocol: process.env.HIKVISION_LAN_PROTOCOL === "http" ? "http" : "https",
};

function proxyToHikvisionDevice(req, res) {
  const transport = hikvisionTarget.protocol === "https" ? https : http;
  const proxyReq = transport.request(
    {
      hostname: hikvisionTarget.host,
      port: hikvisionTarget.port,
      path: req.url,
      method: req.method,
      timeout: 15000,
      rejectUnauthorized: false,
      headers: {
        ...req.headers,
        host: `${hikvisionTarget.host}:${hikvisionTarget.port}`,
      },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );

  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end(`Hikvision LAN proxy error: ${err.message}`);
  });
  proxyReq.on("timeout", () => proxyReq.destroy(new Error("timeout")));

  req.pipe(proxyReq, { end: true });
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

if (!fs.existsSync(publicDir)) {
  console.error(
    `Build output not found at ${publicDir}. Run "pnpm --filter @workspace/gym-app run build" first.`,
  );
  process.exit(1);
}

const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith("/ISAPI")) {
    proxyToHikvisionDevice(req, res);
    return;
  }

  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  let filePath = path.join(publicDir, urlPath);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (!err && stats.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }

    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        fs.readFile(path.join(publicDir, "index.html"), (fallbackErr, fallbackData) => {
          if (fallbackErr) {
            res.writeHead(404);
            res.end("Not found");
            return;
          }
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(fallbackData);
        });
        return;
      }

      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
      res.end(data);
    });
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`iSHIELD web frontend serving on http://0.0.0.0:${port}`);
});
