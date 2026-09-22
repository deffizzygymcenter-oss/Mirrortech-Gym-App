import express, { type Express, type Request, type Response, type NextFunction } from "express";
import type { IncomingMessage } from "http";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { decodeToken, isLocalSyncRole } from "./lib/auth";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app: Express = express();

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
  return (
    pathname === "/auth/login" ||
    pathname === "/auth/me" ||
    pathname === "/auth/logout" ||
    pathname === "/users/stats" ||
    pathname === "/healthz" ||
    pathname === "/healthz/db" ||
    pathname === "/local-sync/devices" ||
    pathname.startsWith("/local-sync/devices/") ||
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
app.use(cors({
  origin: true,           // reflect any Origin — Render, Replit, localhost all work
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
  if (process.env.LOCAL_SYNC_ONLY !== "true") {
    next();
    return;
  }

  if (!isLocalSyncPathAllowed(req.path, req.method)) {
    res.status(404).json({ error: "Endpoint unavailable in local sync mode" });
    return;
  }

  if (isLocalSyncMemberPathAllowed(req.path, req.method)) {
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

app.use("/api", express.static(path.join(__dirname, "../public")));
app.use("/api", router);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const chain: string[] = [];
  let cur: unknown = err;
  while (cur instanceof Error) {
    chain.push(cur.message);
    cur = (cur as NodeJS.ErrnoException).cause ?? undefined;
  }
  logger.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Internal server error", chain });
});

export default app;
