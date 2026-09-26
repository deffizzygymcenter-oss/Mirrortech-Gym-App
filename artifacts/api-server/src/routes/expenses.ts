import { Router, type IRouter, type Request, type Response } from "express";
import crypto from "crypto";
import multer from "multer";
import { db, expensesTable, eq } from "@workspace/db";
import { requireStaff } from "../lib/security.js";
import { isInRouteNamespace } from "../lib/route-namespace.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed"));
  },
});

export interface Expense {
  id: string; date: string; category: string; amount: number;
  description: string; notes?: string; receipt?: string; receiptMime?: string;
  recordedBy: string; recordedByName: string; createdAt: string;
}

export const EXPENSE_CATEGORIES = [
  "Utilities","Equipment","Supplies","Maintenance",
  "Staff & Wages","Rent","Marketing","Insurance","Other",
];

type DBExpense = typeof expensesTable.$inferSelect;

function serialize(row: DBExpense): Expense {
  return {
    id: row.id, date: row.date, category: row.category,
    amount: Number(row.amount ?? 0), description: row.description,
    notes: row.notes ?? undefined, receipt: row.receipt ?? undefined,
    receiptMime: row.receiptMime ?? undefined,
    recordedBy: row.recordedBy, recordedByName: row.recordedByName,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

function getUser(req: Request) {
  return {
    username: (req as any).user?.username ?? "unknown",
    name: (req as any).user?.name ?? "Unknown",
  };
}

const router: IRouter = Router();
router.use((req, res, next) => {
  if (!isInRouteNamespace(req.path, "/expenses")) {
    next();
    return;
  }
  requireStaff(req, res, next);
});

router.get("/expenses", async (_req: Request, res: Response) => {
  const { month } = _req.query as { month?: string };
  const rows = await db.select().from(expensesTable);
  const expenses = rows.map(serialize);
  const filtered = month ? expenses.filter((e) => e.date.startsWith(month)) : expenses;
  const sorted = [...filtered].sort((a, b) => b.date.localeCompare(a.date));
  const total = filtered.reduce((s, e) => s + e.amount, 0);
  const byCategory: Record<string, number> = {};
  for (const e of filtered) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  res.json({ expenses: sorted.map(({ receipt: _r, receiptMime: _m, ...e }) => ({ ...e, hasReceipt: !!_r })), total, byCategory, count: filtered.length });
});

router.post("/expenses", upload.single("receipt") as any, async (req: Request, res: Response) => {
  const { date, category, amount, description, notes } = req.body as {
    date?: string; category?: string; amount?: string; description?: string; notes?: string;
  };
  if (!date || !category || !amount || !description)
    return void res.status(400).json({ error: "date, category, amount, and description are required" });
  if (!EXPENSE_CATEGORIES.includes(category))
    return void res.status(400).json({ error: "Invalid category" });
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0)
    return void res.status(400).json({ error: "Amount must be a positive number" });

  const file = (req as any).file as { buffer: Buffer; mimetype: string } | undefined;
  const { username, name } = getUser(req);
  const id = `exp_${crypto.randomUUID()}`;

  await db.insert(expensesTable).values({
    id, date: date.trim(), category: category.trim(), amount: String(amt),
    description: description.trim(), notes: notes?.trim() || undefined,
    receipt: file ? file.buffer.toString("base64") : undefined,
    receiptMime: file ? file.mimetype : undefined,
    recordedBy: username, recordedByName: name,
  });

  const row = (await db.select().from(expensesTable).where(eq(expensesTable.id, id)).limit(1))[0];
  const { receipt: _r, ...safe } = serialize(row);
  res.status(201).json({ expense: safe });
});

router.get("/expenses/:id/receipt", async (req: Request, res: Response) => {
  const rows = await db.select().from(expensesTable).where(eq(expensesTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Expense not found" });
  const exp = serialize(rows[0]);
  if (!exp.receipt) return void res.status(404).json({ error: "No receipt for this expense" });
  const buf = Buffer.from(exp.receipt, "base64");
  const allowedMime = exp.receiptMime === "image/png" ? "image/png"
    : exp.receiptMime === "image/webp" ? "image/webp" : "image/jpeg";
  res.setHeader("Content-Type", allowedMime);
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.send(buf);
});

router.delete("/expenses/:id", async (req: Request, res: Response) => {
  const rows = await db.select({ id: expensesTable.id }).from(expensesTable).where(eq(expensesTable.id, String(req.params.id))).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Expense not found" });
  await db.delete(expensesTable).where(eq(expensesTable.id, String(req.params.id)));
  res.json({ success: true });
});

export default router;
