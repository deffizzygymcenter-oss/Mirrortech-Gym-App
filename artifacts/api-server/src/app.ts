import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors({
  origin: true,           // reflect any Origin — Render, Replit, localhost all work
  credentials: true,
  methods: ["GET","POST","PUT","PATCH","DELETE","OPTIONS"],
  allowedHeaders: ["Content-Type","Authorization"],
}));
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));

// Serve static assets (e.g. terms-and-conditions.png) at /api/<filename>
// Use __dirname (relative to compiled bundle) so the path works on Render and locally.
app.use("/api", express.static(path.join(__dirname, "../public")));
app.use("/api", router);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const chain: string[] = [];
  let cur: unknown = err;
  while (cur instanceof Error) {
    chain.push(cur.message);
    cur = (cur as NodeJS.ErrnoException).cause ?? undefined;
  }
  logger.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Internal server error", chain });
});

export default app;
