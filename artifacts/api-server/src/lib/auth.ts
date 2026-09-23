import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32 || /^(?:change[-_ ]?me|fallback|default|development)$/i.test(secret)) {
    throw new Error("SESSION_SECRET must be configured with at least 32 non-placeholder characters");
  }
  return secret;
}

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
  return jwt.sign(payload, getSecret(), { expiresIn: "8h" });
}

export function decodeToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, getSecret()) as TokenPayload;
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
