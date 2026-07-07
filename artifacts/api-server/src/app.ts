import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import path from "path";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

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
app.use(cors());
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));

// Serve static assets (e.g. terms-and-conditions.png) at /api/<filename>
app.use("/api", express.static(path.join(process.cwd(), "public")));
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
