import type { NextFunction, Request, Response } from "express";
import { logger } from "./logger.js";

type MeasuredRoute = "members.list" | "members.summary" | "applications.list" | "attendance.list";

export interface ApiResponseMetric {
  metric: "api_response_size";
  route: MeasuredRoute;
  statusCode: number;
  responseBytes: number | null;
  responseBytesSource: "content-length" | "unavailable";
  requestCount: 1;
  durationMs: number;
}

const measuredRoutes: Record<string, MeasuredRoute> = {
  "GET /api/members": "members.list",
  "GET /api/members/summary": "members.summary",
  "GET /api/applications": "applications.list",
  "GET /api/attendance": "attendance.list",
};

export function createResponseEgressMetricsMiddleware(
  record: (metric: ApiResponseMetric) => void = (metric) => {
    logger.info(metric, "API response size measured");
  },
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const route = measuredRoutes[`${req.method} ${req.path}`];
    if (!route) {
      next();
      return;
    }

    const startedAt = process.hrtime.bigint();
    res.once("finish", () => {
      const contentLength = res.getHeader("content-length");
      const parsedLength = contentLength == null
        ? Number.NaN
        : Number(Array.isArray(contentLength) ? contentLength[0] : contentLength);
      const hasLength = Number.isFinite(parsedLength) && parsedLength >= 0;

      record({
        metric: "api_response_size",
        route,
        statusCode: res.statusCode,
        responseBytes: hasLength ? parsedLength : null,
        responseBytesSource: hasLength ? "content-length" : "unavailable",
        requestCount: 1,
        durationMs: Number(process.hrtime.bigint() - startedAt) / 1_000_000,
      });
    });

    next();
  };
}
