import { Router, type IRouter, type Request, type Response } from "express";
import crypto from "crypto";
import { db, packagesTable, membersTable, eq } from "@workspace/db";

export interface Package {
  id: string; name: string; price: number; duration: number;
  months: number; features: string[]; active: boolean;
  packageType: string; minMembers: number; maxMembers: number | null;
  createdAt: string; updatedAt?: string;
}

interface SeedPackage {
  id: string; name: string; price: string; duration: number; months: number;
  features: string[]; active: boolean;
  packageType: string; minMembers: number; maxMembers: number | null;
}

const SEED: SeedPackage[] = [
  { id: "pkg_monthly_basic",   name: "Monthly Basic",   price: "2500",  duration: 30,  months: 1,  features: ["Gym access","Locker"],                              active: true,  packageType: "individual", minMembers: 1, maxMembers: 1  },
  { id: "pkg_monthly_premium", name: "Monthly Premium", price: "4500",  duration: 30,  months: 1,  features: ["Gym access","Locker","Classes","Sauna"],            active: true,  packageType: "individual", minMembers: 1, maxMembers: 1  },
  { id: "pkg_quarterly",       name: "Quarterly",       price: "10000", duration: 90,  months: 3,  features: ["All Premium","Personal trainer (4 sessions)"],      active: true,  packageType: "individual", minMembers: 1, maxMembers: 1  },
  { id: "pkg_annual",          name: "Annual",          price: "35000", duration: 365, months: 12, features: ["All Quarterly","Unlimited PT","Nutrition plan"],     active: true,  packageType: "individual", minMembers: 1, maxMembers: 1  },
  { id: "pkg_family_two",      name: "Family of Two",                price: "4500",  duration: 30, months: 1, features: ["2 members","Gym access","Locker"],                          active: true,  packageType: "group", minMembers: 2,  maxMembers: 2   },
  { id: "pkg_family_four",     name: "Family of Four",               price: "8000",  duration: 30, months: 1, features: ["4 members","Gym access","Locker"],                          active: true,  packageType: "group", minMembers: 4,  maxMembers: 4   },
  { id: "pkg_group_10_20",     name: "Group Package (10-20 Persons)",price: "35000", duration: 30, months: 1, features: ["10–20 members","Gym access","Locker","Classes"],            active: true,  packageType: "group", minMembers: 10, maxMembers: 20  },
  { id: "pkg_group_20plus",    name: "Group Package (20 Persons & Above)", price: "60000", duration: 30, months: 1, features: ["20+ members","Gym access","Locker","Classes","Corporate rate"], active: true, packageType: "group", minMembers: 20, maxMembers: null },
];

type DBPackage = typeof packagesTable.$inferSelect;

function serialize(row: DBPackage): Package {
  return {
    id: row.id, name: row.name, price: Number(row.price ?? 0),
    duration: row.duration, months: row.months, features: row.features ?? [],
    active: row.active,
    packageType: row.packageType ?? "individual",
    minMembers: row.minMembers ?? 1,
    maxMembers: row.maxMembers ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : (row.updatedAt ?? undefined),
  };
}

/** Seed all packages that don't already exist by ID (idempotent). */
async function ensureSeed() {
  const existing = await db.select({ id: packagesTable.id }).from(packagesTable);
  const existingIds = new Set(existing.map((r) => r.id));
  const toInsert = SEED.filter((s) => !existingIds.has(s.id));
  if (toInsert.length) await db.insert(packagesTable).values(toInsert);
}

const router: IRouter = Router();

router.get("/packages", async (_req: Request, res: Response) => {
  await ensureSeed();
  const [pkgRows, memberRows] = await Promise.all([
    db.select().from(packagesTable),
    db.select({ packageName: membersTable.packageName }).from(membersTable),
  ]);
  const pkgs = pkgRows.map(serialize);
  const withCount = pkgs.map((p) => ({
    ...p, enrolled: memberRows.filter((m) => m.packageName === p.name).length,
  }));
  res.json({ packages: withCount, total: withCount.length });
});

router.post("/packages", async (req: Request, res: Response) => {
  const { name, price, duration, months, features, active = true, packageType, minMembers, maxMembers } = req.body as Partial<Package>;
  if (!name || !price) return void res.status(400).json({ error: "name and price are required" });
  const dup = await db.select({ id: packagesTable.id }).from(packagesTable).where(eq(packagesTable.name, String(name))).limit(1);
  if (dup.length) return void res.status(409).json({ error: "Package with that name already exists" });
  const id = `pkg_${crypto.randomUUID()}`;
  await db.insert(packagesTable).values({
    id, name: String(name).trim(), price: String(Number(price)),
    duration: Number(duration) || 30, months: Number(months) || 1,
    features: Array.isArray(features) ? features.filter(Boolean) : [],
    active: Boolean(active),
    packageType: packageType === "group" ? "group" : "individual",
    minMembers: Number(minMembers) || 1,
    maxMembers: maxMembers != null ? Number(maxMembers) : null,
  });
  const row = (await db.select().from(packagesTable).where(eq(packagesTable.id, id)).limit(1))[0];
  res.status(201).json({ package: serialize(row) });
});

router.put("/packages/:id", async (req: Request, res: Response) => {
  const rows = await db.select().from(packagesTable).where(eq(packagesTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Package not found" });
  const { name, price, duration, months, features, active, packageType, minMembers, maxMembers } = req.body as Partial<Package>;
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (name !== undefined) patch.name = String(name).trim();
  if (price !== undefined) patch.price = String(Number(price));
  if (duration !== undefined) patch.duration = Number(duration);
  if (months !== undefined) patch.months = Number(months);
  if (features !== undefined) patch.features = Array.isArray(features) ? features.filter(Boolean) : [];
  if (active !== undefined) patch.active = Boolean(active);
  if (packageType !== undefined) patch.packageType = packageType === "group" ? "group" : "individual";
  if (minMembers !== undefined) patch.minMembers = Number(minMembers) || 1;
  if (maxMembers !== undefined) patch.maxMembers = maxMembers != null ? Number(maxMembers) : null;
  await db.update(packagesTable).set(patch).where(eq(packagesTable.id, String(req.params.id)));
  const updated = (await db.select().from(packagesTable).where(eq(packagesTable.id, String(req.params.id))).limit(1))[0];
  res.json({ package: serialize(updated) });
});

router.delete("/packages/:id", async (req: Request, res: Response) => {
  const rows = await db.select({ id: packagesTable.id }).from(packagesTable).where(eq(packagesTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Package not found" });
  await db.delete(packagesTable).where(eq(packagesTable.id, String(req.params.id)));
  res.json({ success: true });
});

export default router;
