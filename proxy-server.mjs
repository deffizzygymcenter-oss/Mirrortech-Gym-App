import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = path.join(__dirname, "artifacts", "gym-app", "dist", "public");
const API_HOST = process.env.API_HOST || "localhost";
const API_PORT = parseInt(process.env.API_PORT || "18081", 10);
const PORT = parseInt(process.env.PORT || "3000", 10);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
  ".webp": "image/webp",
};

const server = http.createServer((req, res) => {
  const pathname = (req.url || "/").split("?")[0];

  // Proxy /api/* to the local API server
  if (pathname.startsWith("/api")) {
    const options = {
      hostname: API_HOST,
      port: API_PORT,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: `${API_HOST}:${API_PORT}` },
    };

    const proxy = http.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    });

    proxy.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "API server unreachable", detail: err.message }));
      }
    });

    req.pipe(proxy, { end: true });
    return;
  }

  // Serve static files
  let filePath = path.join(STATIC_DIR, pathname === "/" ? "index.html" : pathname);
  const hasExt = path.extname(pathname).length > 0;

  if (!hasExt || !fs.existsSync(filePath)) {
    // SPA fallback — all unknown routes serve index.html so React Router works
    filePath = path.join(STATIC_DIR, "index.html");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-cache" });
    res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Deffizzy Gym web frontend serving on http://0.0.0.0:${PORT}`);
});
