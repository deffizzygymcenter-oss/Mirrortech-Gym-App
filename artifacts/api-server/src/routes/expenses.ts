import { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import multer from "multer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../../data");
const FILE = path.join(DATA_DIR, "expenses.json");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed"));
  },
});

export interface Expense {
  id: string;
  date: string;
  category: string;
  amount: number;
  description: string;
  notes?: string;
  receipt?: string;
  receiptMime?: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: string;
}

export const EXPENSE_CATEGORIES = [
  "Utilities", "Equipment", "Supplies", "Maintenance",
  "Staff & Wages", "Rent", "Marketing", "Insurance", "Other",
];

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readExpenses(): Expense[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(FILE)) return [];
    const raw = fs.readFileSync(FILE, "utf8").trim();
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function writeExpenses(expenses: Expense[]): void {
  ensureDataDir();
  fs.writeFileSync(FILE, JSON.stringify(expenses, null, 2));
}

function getUser(req: Request): { username: string; name: string } {
  return {
    username: (req as any).user?.username ?? "unknown",
    name: (req as any).user?.name ?? "Unknown",
  };
}

const router: IRouter = Router();

router.get("/expenses", (_req: Request, res: Response) => {
  const expenses = readExpenses();
  const { month } = _req.query as { month?: string };
  const filtered = month
    ? expenses.filter((e) => e.date.startsWith(month))
    : expenses;
  const sorted = [...filtered].sort((a, b) => b.date.localeCompare(a.date));
  const total = filtered.reduce((s, e) => s + e.amount, 0);
  const byCategory: Record<string, number> = {};
  for (const e of filtered) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  res.json({ expenses: sorted, total, byCategory, count: filtered.length });
});

router.post(
  "/expenses",
  upload.single("receipt") as any,
  (req: Request, res: Response) => {
    const { date, category, amount, description, notes } =
      req.body as {
        date?: string; category?: string; amount?: string;
        description?: string; notes?: string;
      };

    if (!date || !category || !amount || !description) {
      return void res.status(400).json({ error: "date, category, amount, and description are required" });
    }
    if (!EXPENSE_CATEGORIES.includes(category)) {
      return void res.status(400).json({ error: "Invalid category" });
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      return void res.status(400).json({ error: "Amount must be a positive number" });
    }

    const file = (req as any).file as { buffer: Buffer; mimetype: string } | undefined;

    const { username, name } = getUser(req);
    const expense: Expense = {
      id: `exp_${crypto.randomUUID()}`,
      date: date.trim(),
      category: category.trim(),
      amount: amt,
      description: description.trim(),
      notes: notes?.trim() || undefined,
      receipt: file ? file.buffer.toString("base64") : undefined,
      receiptMime: file ? file.mimetype : undefined,
      recordedBy: username,
      recordedByName: name,
      createdAt: new Date().toISOString(),
    };

    const expenses = readExpenses();
    expenses.push(expense);
    writeExpenses(expenses);
    const { receipt: _r, ...safe } = expense;
    res.status(201).json({ expense: safe });
  }
);

router.get("/expenses/:id/receipt", (req: Request, res: Response) => {
  const expenses = readExpenses();
  const exp = expenses.find((e) => e.id === req.params.id);
  if (!exp) return void res.status(404).json({ error: "Expense not found" });
  if (!exp.receipt) return void res.status(404).json({ error: "No receipt for this expense" });
  const buf = Buffer.from(exp.receipt, "base64");
  res.setHeader("Content-Type", exp.receiptMime ?? "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.send(buf);
});

router.delete("/expenses/:id", (req: Request, res: Response) => {
  const expenses = readExpenses();
  const before = expenses.length;
  const filtered = expenses.filter((e) => e.id !== req.params.id);
  if (filtered.length === before) return void res.status(404).json({ error: "Expense not found" });
  writeExpenses(filtered);
  res.json({ success: true });
});

export default router;
