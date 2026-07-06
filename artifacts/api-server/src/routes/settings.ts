import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { db, appSettingsTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";

export interface AppSettings {
  registrationFee: number;
}

const SETTINGS_ID = "global";

function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  const payload = decodeToken(auth.slice(7));
  if (!payload) { res.status(401).json({ error: "Invalid or expired token" }); return; }
  next();
}

async function loadSettings(): Promise<AppSettings> {
  const rows = await db.select().from(appSettingsTable).where(eq(appSettingsTable.id, SETTINGS_ID)).limit(1);
  if (!rows.length) {
    await db.insert(appSettingsTable).values({ id: SETTINGS_ID }).onConflictDoNothing();
    return { registrationFee: 200 };
  }
  return { registrationFee: Number(rows[0].registrationFee ?? 0) };
}

const router: IRouter = Router();

/* ── GET /settings (staff) ───────────────────────────────────────────────── */
router.get("/settings", requireStaff, async (_req: Request, res: Response) => {
  res.json(await loadSettings());
});

/* ── PUT /settings (staff) ───────────────────────────────────────────────── */
router.put("/settings", requireStaff, async (req: Request, res: Response) => {
  const { registrationFee } = req.body as Partial<AppSettings>;
  if (registrationFee === undefined || registrationFee === null || Number.isNaN(Number(registrationFee)) || Number(registrationFee) < 0) {
    return void res.status(400).json({ error: "registrationFee must be a non-negative number" });
  }

  const rows = await db.select({ id: appSettingsTable.id }).from(appSettingsTable).where(eq(appSettingsTable.id, SETTINGS_ID)).limit(1);
  if (rows.length) {
    await db.update(appSettingsTable)
      .set({ registrationFee: String(registrationFee), updatedAt: new Date() })
      .where(eq(appSettingsTable.id, SETTINGS_ID));
  } else {
    await db.insert(appSettingsTable).values({ id: SETTINGS_ID, registrationFee: String(registrationFee), updatedAt: new Date() });
  }

  res.json(await loadSettings());
});

export default router;
