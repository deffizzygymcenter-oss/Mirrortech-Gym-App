import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { db, appSettingsTable, eq } from "@workspace/db";
import { decodeToken } from "../lib/auth.js";
import type { DiscountDef } from "@workspace/db";

export interface AppSettings {
  registrationFee: number;
  taxRate: number;
  discounts: DiscountDef[];
  gymName: string;
  whatsappTemplateName: string;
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
    return { registrationFee: 200, taxRate: 0, discounts: [], gymName: "", whatsappTemplateName: "" };
  }
  return {
    registrationFee: Number(rows[0].registrationFee ?? 0),
    taxRate: Number(rows[0].taxRate ?? 0),
    discounts: (rows[0].discounts as DiscountDef[]) ?? [],
    gymName: (rows[0] as { gymName?: string }).gymName ?? "",
    whatsappTemplateName: (rows[0] as { whatsappTemplateName?: string }).whatsappTemplateName ?? "",
  };
}

const router: IRouter = Router();

/* ── GET /settings ───────────────────────────────────────────────────────── */
router.get("/settings", requireStaff, async (_req: Request, res: Response) => {
  res.json(await loadSettings());
});

/* ── PUT /settings ───────────────────────────────────────────────────────── */
router.put("/settings", requireStaff, async (req: Request, res: Response) => {
  const body = req.body as Partial<AppSettings>;

  if (body.registrationFee !== undefined) {
    if (Number.isNaN(Number(body.registrationFee)) || Number(body.registrationFee) < 0)
      return void res.status(400).json({ error: "registrationFee must be a non-negative number" });
  }
  if (body.taxRate !== undefined) {
    if (Number.isNaN(Number(body.taxRate)) || Number(body.taxRate) < 0 || Number(body.taxRate) > 100)
      return void res.status(400).json({ error: "taxRate must be between 0 and 100" });
  }

  const current = await loadSettings();
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (body.registrationFee !== undefined) patch.registrationFee = String(Number(body.registrationFee));
  if (body.taxRate !== undefined) patch.taxRate = String(Number(body.taxRate));
  if (body.discounts !== undefined) patch.discounts = JSON.stringify(body.discounts);
  if (body.gymName !== undefined) patch.gymName = String(body.gymName).trim();
  if (body.whatsappTemplateName !== undefined) patch.whatsappTemplateName = String(body.whatsappTemplateName).trim();

  const rows = await db.select({ id: appSettingsTable.id }).from(appSettingsTable).where(eq(appSettingsTable.id, SETTINGS_ID)).limit(1);
  if (rows.length) {
    await db.update(appSettingsTable).set(patch).where(eq(appSettingsTable.id, SETTINGS_ID));
  } else {
    await db.insert(appSettingsTable).values({
      id: SETTINGS_ID,
      registrationFee: String(body.registrationFee ?? current.registrationFee),
      taxRate: String(body.taxRate ?? current.taxRate),
      discounts: body.discounts ?? current.discounts,
      gymName: body.gymName ?? current.gymName,
      whatsappTemplateName: body.whatsappTemplateName ?? current.whatsappTemplateName,
      updatedAt: new Date(),
    });
  }

  res.json(await loadSettings());
});

export { loadSettings };
export default router;
