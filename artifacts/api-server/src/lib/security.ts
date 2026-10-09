import dns from "node:dns/promises";
import net from "node:net";
import type { NextFunction, Request, Response } from "express";
import { decodeToken, isFrontDeskRole, isLocalSyncRole, type TokenPayload } from "./auth.js";

const PUBLIC_PATHS = [
  /^\/healthz(?:\/|$)/,
  /^\/auth\/(?:login|me|logout)$/,
  /^\/users\/stats$/,
  /^\/members\/stats$/,
  /^\/local-sync(?:\/|$)/,
  /^\/member-lookup$/,
  /^\/renewal-requests$/,
  /^\/applications$/,
  /^\/packages$/,
  /^\/paystack\/(?:renewal-intent|registration-intent|initialize|verify|webhook|subscription-cancel-intent|subscription-cancel|subscription-next-billing)$/,
];

const buckets = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function rateLimit(options: { limit: number; key?: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${options.key ?? req.path}:${clientIp(req)}`;
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
      next();
      return;
    }
    current.count++;
    if (current.count > options.limit) {
      res.setHeader("Retry-After", String(Math.ceil((current.resetAt - now) / 1000)));
      res.status(429).json({ error: "Too many requests. Please try again later." });
      return;
    }
    next();
  };
}

export function authenticate(req: Request): TokenPayload | null {
  const value = req.header("authorization");
  return value?.startsWith("Bearer ") ? decodeToken(value.slice(7)) : null;
}

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((pattern) => pattern.test(pathname));
}

function isLocalSyncRequest(pathname: string, method: string): boolean {
  if (pathname === "/local-sync" || pathname.startsWith("/local-sync/")) return true;
  if (process.env.LOCAL_SYNC_ONLY !== "true") return false;
  if (pathname === "/local-sync/devices" || pathname.startsWith("/local-sync/devices/")) return true;
  if (/^\/hik\/members\/[^/]+\/sync-status$/.test(pathname) && method === "GET") return true;
  if (/^\/hik\/members\/[^/]+\/fingerprint-to-devices$/.test(pathname) && method === "POST") return true;
  if (/^\/hik\/members\/[^/]+\/sync-to-devices$/.test(pathname) && method === "POST") return true;
  if (/^\/hik\/members\/[^/]+\/devices\/[^/]+\/face-photo$/.test(pathname) && method === "GET") return true;
  return pathname === "/members" || pathname.startsWith("/members/");
}

export function requireApiAuth(req: Request, res: Response, next: NextFunction): void {
  const isLocalPath = req.path.startsWith("/local-sync/") ||
    req.originalUrl.split("?")[0].includes("/local-sync/");
  if (isLocalPath && process.env.LOCAL_SYNC_ONLY === "true") {
    if (!req.header("authorization")) {
      res.status(401).json({ error: "Local sync login required" });
      return;
    }
    const payload = authenticate(req);
    if (!payload || !isLocalSyncRole(payload.role)) {
      res.status(403).json({ error: "Only cashier and front desk accounts can use local sync" });
      return;
    }
    (req as Request & { user?: TokenPayload }).user = payload;
    next();
    return;
  }
  if (isPublic(req.path) || isLocalPath || isLocalSyncRequest(req.path, req.method)) {
    next();
    return;
  }
  const payload = authenticate(req);
  if (!payload) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  if (process.env.LOCAL_SYNC_ONLY === "true" && !isLocalSyncRequest(req.path, req.method)) {
    res.status(404).json({ error: "Endpoint unavailable in local sync mode" });
    return;
  }
  (req as Request & { user?: TokenPayload }).user = payload;
  next();
}

export function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const payload = authenticate(req);
  if (!payload) {
    if (req.header("authorization")) {
      res.status(403).json({ error: "Invalid or unauthorized staff token" });
      return;
    }
    res.status(401).json({ error: "Staff login required" });
    return;
  }
  const role = payload.role.toLowerCase();
  if (role !== "admin" && role !== "manager" && !isFrontDeskRole(role) && !isLocalSyncRole(role)) {
    res.status(403).json({ error: "Staff access required" });
    return;
  }
  (req as Request & { user?: TokenPayload }).user = payload;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const payload = authenticate(req);
  if (!payload) {
    res.status(401).json({ error: "Admin login required" });
    return;
  }
  if (payload.role.toLowerCase() !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  (req as Request & { user?: TokenPayload }).user = payload;
  next();
}

const RESERVED_IPV4 = [
  /^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.0\.0\./,
  /^192\.0\.2\./, /^192\.168\./, /^198\.18\./, /^198\.19\./,
  /^198\.51\.100\./, /^203\.0\.113\./, /^224\./, /^240\./,
];

function isReservedAddress(address: string): boolean {
  if (net.isIPv4(address)) return RESERVED_IPV4.some((pattern) => pattern.test(address));
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    return normalized === "::" || normalized === "::1" ||
      normalized.startsWith("fc") || normalized.startsWith("fd") ||
      normalized.startsWith("fe8") || normalized.startsWith("fe9") ||
      normalized.startsWith("fea") || normalized.startsWith("feb");
  }
  return true;
}

export async function validateNetworkUrl(
  raw: string,
  allowedHosts = (process.env.HIKVISION_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid network URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only HTTP(S) URLs are supported");
  if (url.username || url.password || url.port === "0") throw new Error("Invalid network URL");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (allowedHosts.includes(host)) return url;
  if (host === "metadata.google.internal" || host === "metadata" || host.endsWith(".internal")) {
    throw new Error("Network destination is not allowed");
  }
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((entry) => entry.address);
  if (!addresses.length || addresses.some(isReservedAddress)) throw new Error("Network destination is not allowed");
  return url;
}