import http from "node:http";
import https from "node:https";
import type { Plugin } from "vite";

/**
 * Only runs inside `vite preview` (i.e. on the gym PC, where the Hikvision
 * device lives on the same LAN). It is a no-op everywhere else (Replit dev,
 * Render) since those environments never receive `/ISAPI/*` requests.
 *
 * Why this exists: the API server (on Render) talks to the Hikvision device
 * using its LAN IP (e.g. 192.168.0.122), which Render cannot reach directly.
 * This plugin turns the gym PC's existing public tunnel into a relay: any
 * request to `/ISAPI/*` on the tunnel domain gets forwarded to the device on
 * the local network, and the response is piped straight back. The device's
 * `host`/`port`/`protocol` in the database just needs to point at the tunnel
 * domain instead of the LAN IP — no changes needed in the Hikvision client
 * code, since ISAPI paths always start with `/ISAPI`.
 */
export function hikvisionLanProxyPlugin(): Plugin {
  const target = {
    host: process.env.HIKVISION_LAN_HOST || "192.168.0.122",
    port: Number(process.env.HIKVISION_LAN_PORT) || 443,
    protocol: (process.env.HIKVISION_LAN_PROTOCOL === "http" ? "http" : "https") as
      | "http"
      | "https",
  };

  return {
    name: "hikvision-lan-proxy",
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith("/ISAPI")) {
          next();
          return;
        }

        const transport = target.protocol === "https" ? https : http;
        const proxyReq = transport.request(
          {
            hostname: target.host,
            port: target.port,
            path: req.url,
            method: req.method,
            timeout: 15000,
            rejectUnauthorized: false,
            headers: { ...req.headers, host: `${target.host}:${target.port}` },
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
          res.end(`Hikvision LAN proxy error: ${(err as Error).message}`);
        });
        proxyReq.on("timeout", () => proxyReq.destroy(new Error("timeout")));

        req.pipe(proxyReq, { end: true });
      });
    },
  };
}
