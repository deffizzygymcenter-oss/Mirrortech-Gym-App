import { Router, type Request, type Response, type NextFunction } from "express";
import {
  readUsers,
  createUser,
  updateUser,
  deleteUser,
  findById,
  ROLE_PRESETS,
  type RoleName,
  type TabPerms,
} from "../lib/users.js";
import { hashPassword, decodeToken } from "../lib/auth.js";

const router = Router();

/* ── Admin-only middleware ───────────────────────────────────────────────── */
function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const payload = decodeToken(auth.slice(7));
  if (!payload || payload.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
}

/* GET /api/users — list all (admin only) */
router.get("/users", requireAdmin, (_req: Request, res: Response) => {
  const users = readUsers().map(({ passwordHash: _, ...u }) => u);
  res.json({ users });
});

/* GET /api/users/roles — get role presets */
router.get("/users/roles", (_req: Request, res: Response) => {
  const roles = Object.entries(ROLE_PRESETS).map(([key, preset]) => ({
    key,
    label: preset.label,
    defaultPermissions: preset.defaultPermissions,
  }));
  res.json({ roles });
});

/* POST /api/users — create user (admin only) */
router.post("/users", requireAdmin, (req: Request, res: Response) => {
  const { username, password, name, role, customPermissions = {} } = req.body as {
    username: string;
    password: string;
    name: string;
    role: RoleName;
    customPermissions?: TabPerms;
  };

  if (!username || !password || !name || !role) {
    res.status(400).json({ error: "username, password, name and role are required" });
    return;
  }
  if (!Object.keys(ROLE_PRESETS).includes(role)) {
    res.status(400).json({ error: "Invalid role" });
    return;
  }

  try {
    const user = createUser({
      username: username.trim().toLowerCase(),
      passwordHash: hashPassword(password),
      name: name.trim(),
      role,
      customPermissions,
      status: "active",
    });
    const { passwordHash: _, ...safe } = user;
    res.status(201).json({ user: safe });
  } catch (e) {
    res.status(409).json({ error: (e as Error).message });
  }
});

/* PUT /api/users/:id — update user (admin only) */
router.put("/users/:id", requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { name, role, customPermissions, status } = req.body as {
    name?: string;
    role?: RoleName;
    customPermissions?: TabPerms;
    status?: "active" | "inactive";
  };

  if (role && !Object.keys(ROLE_PRESETS).includes(role)) {
    res.status(400).json({ error: "Invalid role" });
    return;
  }

  const updated = updateUser(id, {
    ...(name ? { name: name.trim() } : {}),
    ...(role ? { role } : {}),
    ...(customPermissions !== undefined ? { customPermissions } : {}),
    ...(status ? { status } : {}),
  });

  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const { passwordHash: _, ...safe } = updated;
  res.json({ user: safe });
});

/* POST /api/users/:id/password — reset password (admin only) */
router.post("/users/:id/password", requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { password } = req.body as { password?: string };

  if (!password || password.length < 4) {
    res.status(400).json({ error: "Password must be at least 4 characters" });
    return;
  }

  const user = findById(id);
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  updateUser(id, { passwordHash: hashPassword(password) });
  res.json({ ok: true });
});

/* DELETE /api/users/:id — delete user (admin only) */
router.delete("/users/:id", requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id);

  /* prevent deleting the last admin */
  const admins = readUsers().filter((u) => u.role === "admin" && u.status === "active");
  const target = findById(id);
  if (target?.role === "admin" && admins.length === 1) {
    res.status(400).json({ error: "Cannot delete the last administrator" });
    return;
  }

  const ok = deleteUser(id);
  if (!ok) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
