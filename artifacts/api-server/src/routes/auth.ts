import { Router, type Request, type Response } from "express";
import {
  findByUsername,
  findById,
  getEffectivePermissions,
  touchLastLogin,
} from "../lib/users.js";
import { verifyPassword, signToken, decodeToken } from "../lib/auth.js";

const router = Router();

/* POST /api/auth/login */
router.post("/auth/login", (req: Request, res: Response) => {
  const { username, password } = req.body as { username?: string; password?: string };

  if (!username || !password) {
    res.status(400).json({ error: "Username and password are required" });
    return;
  }

  const user = findByUsername(username.trim().toLowerCase());
  if (!user || user.status !== "active") {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  if (!verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  touchLastLogin(user.id);

  const token = signToken({
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
  });

  const permissions = getEffectivePermissions(user);

  res.json({
    token,
    user: {
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      permissions,
    },
  });
});

/* GET /api/auth/me */
router.get("/auth/me", (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "No token" });
    return;
  }

  const token = authHeader.slice(7);
  const payload = decodeToken(token);
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  const user = findById(payload.userId);
  if (!user || user.status !== "active") {
    res.status(401).json({ error: "User not found or inactive" });
    return;
  }

  const permissions = getEffectivePermissions(user);
  res.json({
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    permissions,
  });
});

/* POST /api/auth/logout — client handles token removal; server acknowledges */
router.post("/auth/logout", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

export default router;
