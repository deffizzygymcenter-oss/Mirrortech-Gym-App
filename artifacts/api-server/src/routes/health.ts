import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { sql } from "@workspace/db";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

router.get("/healthz/db", async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ db: "ok" });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ db: "error", detail: message });
  }
});

export default router;
