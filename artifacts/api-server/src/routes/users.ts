import { Router, type Request, type Response, type NextFunction } from "express";
import {
  readUsers, createUser, updateUser, deleteUser, findById,
  ROLE_PRESETS, type RoleName, type TabPerms,
} from "../lib/users.js";
import { hashPassword, decodeToken } from "../lib/auth.js";

const router = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload || payload.role !== "admin") { res.status(403).json({ error: "Admin access required" }); return; }
  next();
}

/* GET /api/users */
router.get("/users", requireAdmin, async (_req: Request, res: Response) => {
  const users = (await readUsers()).map(({ passwordHash: _, ...u }) => u);
  res.json({ users });
});

/* GET /api/users/stats — public, used by the login screen for the staff counter */
router.get("/users/stats", async (_req: Request, res: Response) => {
  const users = await readUsers();
  res.json({ active: users.filter((u) => u.status === "active").length, total: users.length });
});

/* GET /api/users/roles */
router.get("/users/roles", (_req: Request, res: Response) => {
  const roles = Object.entries(ROLE_PRESETS).map(([key, preset]) => ({
    key, label: preset.label, defaultPermissions: preset.defaultPermissions,
  }));
  res.json({ roles });
});

/* POST /api/users */
router.post("/users", requireAdmin, async (req: Request, res: Response) => {
  const { username, password, name, role, customPermissions = {}, employeeNo, phone, email } = req.body as {
    username: string; password: string; name: string; role: RoleName; customPermissions?: TabPerms;
    employeeNo?: string; phone?: string; email?: string;
  };
  if (!username || !password || !name || !role) {
    res.status(400).json({ error: "username, password, name and role are required" }); return;
  }
  if (!Object.keys(ROLE_PRESETS).includes(role)) {
    res.status(400).json({ error: "Invalid role" }); return;
  }
  try {
    const user = await createUser({
      username: username.trim().toLowerCase(), passwordHash: hashPassword(password),
      name: name.trim(), role, customPermissions, status: "active",
      employeeNo: employeeNo?.trim() || null, phone: phone?.trim() || null, email: email?.trim() || null,
    });
    const { passwordHash: _, ...safe } = user;
    res.status(201).json({ user: safe });
  } catch (e) { res.status(409).json({ error: (e as Error).message }); }
});

/* PUT /api/users/:id */
router.put("/users/:id", requireAdmin, async (req: Request, res: Response) => {
  const { name, role, customPermissions, status, employeeNo, phone, email } = req.body as {
    name?: string; role?: RoleName; customPermissions?: TabPerms; status?: "active" | "inactive";
    employeeNo?: string; phone?: string; email?: string;
  };
  if (role && !Object.keys(ROLE_PRESETS).includes(role)) {
    res.status(400).json({ error: "Invalid role" }); return;
  }
  const updated = await updateUser(String(req.params.id), {
    ...(name ? { name: name.trim() } : {}),
    ...(role ? { role } : {}),
    ...(customPermissions !== undefined ? { customPermissions } : {}),
    ...(status ? { status } : {}),
    ...(employeeNo !== undefined ? { employeeNo: employeeNo.trim() || null } : {}),
    ...(phone !== undefined ? { phone: phone.trim() || null } : {}),
    ...(email !== undefined ? { email: email.trim() || null } : {}),
  });
  if (!updated) { res.status(404).json({ error: "User not found" }); return; }
  const { passwordHash: _, ...safe } = updated;
  res.json({ user: safe });
});

/* POST /api/users/:id/password */
router.post("/users/:id/password", requireAdmin, async (req: Request, res: Response) => {
  const { password } = req.body as { password?: string };
  if (!password || password.length < 4) {
    res.status(400).json({ error: "Password must be at least 4 characters" }); return;
  }
  const user = await findById(String(req.params.id));
  if (!user) { res.status(404).json({ error: "User not found" }); return; }
  await updateUser(String(req.params.id), { passwordHash: hashPassword(password) });
  res.json({ ok: true });
});

/* DELETE /api/users/:id */
router.delete("/users/:id", requireAdmin, async (req: Request, res: Response) => {
  const admins = (await readUsers()).filter((u) => u.role === "admin" && u.status === "active");
  const target = await findById(String(req.params.id));
  if (target?.role === "admin" && admins.length === 1) {
    res.status(400).json({ error: "Cannot delete the last administrator" }); return;
  }
  const ok = await deleteUser(String(req.params.id));
  if (!ok) { res.status(404).json({ error: "User not found" }); return; }
  res.json({ ok: true });
});

export default router;
