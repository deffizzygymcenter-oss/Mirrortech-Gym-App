import { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const FILE = path.join(DATA_DIR, "packages.json");

export interface Package {
  id: string;
  name: string;
  price: number;
  duration: number;
  months: number;
  features: string[];
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

const SEED: Package[] = [
  { id: "pkg_monthly_basic",   name: "Monthly Basic",   price: 2500,  duration: 30,  months: 1,  features: ["Gym access", "Locker"],                                      active: true,  createdAt: new Date().toISOString() },
  { id: "pkg_monthly_premium", name: "Monthly Premium", price: 4500,  duration: 30,  months: 1,  features: ["Gym access", "Locker", "Classes", "Sauna"],                   active: true,  createdAt: new Date().toISOString() },
  { id: "pkg_quarterly",       name: "Quarterly",       price: 10000, duration: 90,  months: 3,  features: ["All Premium", "Personal trainer (4 sessions)"],               active: true,  createdAt: new Date().toISOString() },
  { id: "pkg_annual",          name: "Annual",          price: 35000, duration: 365, months: 12, features: ["All Quarterly", "Unlimited PT", "Nutrition plan"],            active: true,  createdAt: new Date().toISOString() },
];

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readPackages(): Package[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, JSON.stringify(SEED, null, 2));
      return SEED;
    }
    const raw = fs.readFileSync(FILE, "utf8").trim();
    const pkgs = raw ? JSON.parse(raw) : SEED;
    return pkgs.length ? pkgs : SEED;
  } catch {
    return SEED;
  }
}

function writePackages(pkgs: Package[]): void {
  ensureDataDir();
  fs.writeFileSync(FILE, JSON.stringify(pkgs, null, 2));
}

function readMembers(): Array<{ packageName?: string }> {
  try {
    const mFile = path.join(DATA_DIR, "members.json");
    if (!fs.existsSync(mFile)) return [];
    return JSON.parse(fs.readFileSync(mFile, "utf8"));
  } catch { return []; }
}

const router: IRouter = Router();

router.get("/packages", (_req: Request, res: Response) => {
  const pkgs = readPackages();
  const members = readMembers();
  const withCount = pkgs.map((p) => ({
    ...p,
    enrolled: members.filter((m) => m.packageName === p.name).length,
  }));
  res.json({ packages: withCount, total: withCount.length });
});

router.post("/packages", (req: Request, res: Response) => {
  const { name, price, duration, months, features, active = true } = req.body as Partial<Package>;
  if (!name || !price) return void res.status(400).json({ error: "name and price are required" });
  const pkgs = readPackages();
  if (pkgs.find((p) => p.name === name)) return void res.status(409).json({ error: "Package with that name already exists" });
  const pkg: Package = {
    id: `pkg_${crypto.randomUUID()}`,
    name: name.trim(),
    price: Number(price),
    duration: Number(duration) || 30,
    months: Number(months) || 1,
    features: Array.isArray(features) ? features.filter(Boolean) : [],
    active: Boolean(active),
    createdAt: new Date().toISOString(),
  };
  pkgs.push(pkg);
  writePackages(pkgs);
  res.status(201).json({ package: pkg });
});

router.put("/packages/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const pkgs = readPackages();
  const idx = pkgs.findIndex((p) => p.id === id);
  if (idx === -1) return void res.status(404).json({ error: "Package not found" });
  const { name, price, duration, months, features, active } = req.body as Partial<Package>;
  if (name !== undefined) pkgs[idx].name = String(name).trim();
  if (price !== undefined) pkgs[idx].price = Number(price);
  if (duration !== undefined) pkgs[idx].duration = Number(duration);
  if (months !== undefined) pkgs[idx].months = Number(months);
  if (features !== undefined) pkgs[idx].features = Array.isArray(features) ? features.filter(Boolean) : [];
  if (active !== undefined) pkgs[idx].active = Boolean(active);
  pkgs[idx].updatedAt = new Date().toISOString();
  writePackages(pkgs);
  res.json({ package: pkgs[idx] });
});

router.delete("/packages/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const pkgs = readPackages();
  const before = pkgs.length;
  const filtered = pkgs.filter((p) => p.id !== id);
  if (filtered.length === before) return void res.status(404).json({ error: "Package not found" });
  writePackages(filtered);
  res.json({ success: true });
});

export default router;
