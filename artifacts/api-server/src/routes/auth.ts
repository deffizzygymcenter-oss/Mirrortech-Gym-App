import { Router, type Request, type Response } from "express";
import {
  findByUsername, findById, getEffectivePermissions, touchLastLogin,
} from "../lib/users.js";
import { verifyPassword, signToken, decodeToken, isLocalSyncRole } from "../lib/auth.js";

const router = Router();

function localSyncLoginAllowed(role: string): boolean {
  return process.env.LOCAL_SYNC_ONLY !== "true" || isLocalSyncRole(role);
}

/* POST /api/auth/login */
router.post("/auth/login", async (req: Request, res: Response) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username || !password) {
    res.status(400).json({ error: "Username and password are required" });
    return;
  }
  const user = await findByUsername(username.trim().toLowerCase());
  if (!user || user.status !== "active") {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }
  if (!localSyncLoginAllowed(user.role)) {
    res.status(403).json({ error: "This workstation is reserved for cashier and front desk sync." });
    return;
  }
  if (!verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }
  await touchLastLogin(user.id);
  const token = signToken({ userId: user.id, username: user.username, name: user.name, role: user.role });
  const permissions = getEffectivePermissions(user);
  res.json({ token, user: { userId: user.id, username: user.username, name: user.name, role: user.role, permissions } });
});

/* GET /api/auth/me */
router.get("/auth/me", async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) { res.status(401).json({ error: "No token" }); return; }
  const payload = decodeToken(authHeader.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  const user = await findById(payload.userId);
  if (!user || user.status !== "active") { res.status(401).json({ error: "User not found or inactive" }); return; }
  if (!localSyncLoginAllowed(user.role)) {
    res.status(403).json({ error: "This workstation is reserved for cashier and front desk sync." });
    return;
  }
  const permissions = getEffectivePermissions(user);
  res.json({ userId: user.id, username: user.username, name: user.name, role: user.role, permissions });
});

/* POST /api/auth/logout */
router.post("/auth/logout", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

export default router;
