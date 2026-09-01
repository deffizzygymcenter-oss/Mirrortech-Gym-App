import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

const SECRET = process.env.SESSION_SECRET ?? "ishield-fallback-2026-change-me";

export interface TokenPayload {
  userId: string;
  username: string;
  name: string;
  role: string;
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hash: string): boolean {
  return bcrypt.compareSync(plain, hash);
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, SECRET, { expiresIn: "24h" });
}

export function decodeToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function isFrontDeskRole(role: string | undefined): boolean {
  return (role ?? "").replace(/[\s_-]/g, "").toLowerCase() === "frontdesk";
}

export function isLocalSyncRole(role: string | undefined): boolean {
  const normalized = (role ?? "").replace(/[\s_-]/g, "").toLowerCase();
  return normalized === "cashier" || isFrontDeskRole(role);
}
