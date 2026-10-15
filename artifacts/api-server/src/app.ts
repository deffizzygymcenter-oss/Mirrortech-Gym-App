import express, { type Express, type Request, type Response, type NextFunction } from "express";
import type { IncomingMessage } from "http";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { decodeToken, isLocalSyncRole } from "./lib/auth";
import { requireApiAuth, rateLimit } from "./lib/security.js";
import { createResponseEgressMetricsMiddleware } from "./lib/response-egress-metrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app: Express = express();
// Render's health check must reach the live API before authenticated routes are
// mounted. Keep this app-level proxy configuration and health-route ordering
// stable so a failed deploy cannot present as an empty member roster.
// Render/Replit terminate TLS in a trusted reverse proxy. Express then derives
// req.ip from the first proxy hop for rate limiting without trusting spoofed
// X-Forwarded-For headers from direct clients.
app.set("trust proxy", 1);

function isMemberRecordPath(pathname: string): boolean {
  const match = pathname.match(/^\/members\/([^/]+)$/);
  if (!match) return false;
  return !["stats", "expired", "groups"].includes(match[1]);
}

export function isLocalSyncMemberPathAllowed(pathname: string, method = "GET"): boolean {
  if (pathname === "/members" || pathname === "/members/stats") {
    return method === "GET";
  }

  if (isMemberRecordPath(pathname)) {
    return method === "GET" || method === "PUT";
  }

  if (
    /^\/members\/[^/]+\/(transactions|approvals)$/.test(pathname)
  ) {
    return method === "GET";
  }

  return false;
}

export function isLocalSyncPathAllowed(pathname: string, method = "GET"): boolean {
  const isFingerprintStatus =
    /^\/hik\/members\/[^/]+\/sync-status$/.test(pathname) && method === "GET";
  const isFingerprintPush =
    /^\/hik\/members\/[^/]+\/fingerprint-to-devices$/.test(pathname) && method === "POST";
  const isMemberDeviceSync =
    /^\/hik\/members\/[^/]+\/sync-to-devices$/.test(pathname) && method === "POST";
  const isMemberDeviceFacePhoto =
    /^\/hik\/members\/[^/]+\/devices\/[^/]+\/face-photo$/.test(pathname) && method === "GET";
  const isJohnLocalFacePush =
    pathname === "/local-sync/john-face/push" && method === "POST";
  return (
    pathname === "/auth/login" ||
    pathname === "/auth/me" ||
    pathname === "/auth/logout" ||
    pathname === "/users/stats" ||
    pathname === "/healthz" ||
    pathname === "/healthz/db" ||
    pathname === "/local-sync/devices" ||
    pathname.startsWith("/local-sync/devices/") ||
    isJohnLocalFacePush ||
    isFingerprintStatus ||
    isFingerprintPush ||
    isMemberDeviceSync ||
    isMemberDeviceFacePhoto ||
    isLocalSyncMemberPathAllowed(pathname, method)
  );
}

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// Narrow, data-free response measurements for the list endpoints identified
// as likely contributors to Supabase pooler egress. req.path excludes queries.
app.use(createResponseEgressMetricsMiddleware());
const corsOrigins = new Set(
  (process.env.CORS_ORIGINS ??
    "https://deffizzygym.com,https://www.deffizzygym.com,https://mirrortech-gym-app.vercel.app,https://gym-app.vercel.app,http://localhost:3000,http://localhost:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean),
);
for (const origin of [
  "https://mirrortech-gym-app.vercel.app",
  "https://gym-app.vercel.app",
]) {
  corsOrigins.add(origin);
}
for (const domain of [process.env.REPLIT_DEV_DOMAIN, ...(process.env.REPLIT_DOMAINS ?? "").split(",")]) {
  const normalized = domain?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (normalized) corsOrigins.add(`https://${normalized}`);
}
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || corsOrigins.has(origin)),
  credentials: true,
  methods: ["GET","POST","PUT","PATCH","DELETE","OPTIONS"],
  allowedHeaders: ["Content-Type","Authorization"],
}));
// Store raw body on req for Paystack webhook HMAC-SHA512 signature verification
app.use(express.json({
  limit: "15mb",
  verify: (req: IncomingMessage & { rawBody?: Buffer }, _res, buf) => {
    (req as { rawBody?: Buffer }).rawBody = buf;
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use(rateLimit({ limit: 300, key: "api" }));
app.use("/api/auth/login", rateLimit({ limit: 10, key: "login" }));
app.use("/api/member-lookup", rateLimit({ limit: 20, key: "member-lookup" }));
app.use("/api/applications", rateLimit({ limit: 10, key: "applications" }));
app.use("/api/renewal-requests", rateLimit({ limit: 10, key: "renewal" }));
app.use("/api/paystack/initialize", rateLimit({ limit: 20, key: "paystack-init" }));
app.use("/api/paystack/verify", rateLimit({ limit: 30, key: "paystack-verify" }));
app.use("/api/notifications/send", rateLimit({ limit: 5, key: "notification-send" }));
app.use("/api/marketing/send-renewals", rateLimit({ limit: 5, key: "marketing-send" }));
app.use("/api/marketing/send-bulk", rateLimit({ limit: 2, key: "marketing-bulk" }));
// Serve static assets (e.g. terms-and-conditions.png) at /api/<filename>
// Use __dirname (relative to compiled bundle) so the path works on Render and locally.
// Prevent browsers from caching API responses — stale 304s hide DB changes
app.use("/api", (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});

// The front-desk maintenance API is intentionally not a second general-purpose
// API. Keep its loopback service limited to authentication, health checks, and
// the dedicated LAN sync endpoints.
app.use("/api", (req: Request, res: Response, next: NextFunction) => {
  const requestPath = req.path.startsWith("/api") ? req.path.slice(4) : req.path;
  if (process.env.LOCAL_SYNC_ONLY !== "true") {
    if (requestPath.startsWith("/local-sync/")) {
      res.status(404).json({ error: "Local sync mode is not enabled" });
      return;
    }
    next();
    return;
  }

  if (!isLocalSyncPathAllowed(requestPath, req.method)) {
    res.status(404).json({ error: "Endpoint unavailable in local sync mode" });
    return;
  }

  if (isLocalSyncMemberPathAllowed(requestPath, req.method)) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      res.status(401).json({ error: "Local sync login required" });
      return;
    }

    const payload = decodeToken(auth.slice(7));
    if (!payload || !isLocalSyncRole(payload.role)) {
      res.status(403).json({ error: "Only cashier and front desk accounts can use local member data" });
      return;
    }
  }

  next();
});

app.use("/api", requireApiAuth);
app.use("/api", express.static(path.join(__dirname, "../public")));
app.use("/api", router);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Internal server error" });
});

export default app;
