import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import { env, isAllowedOrigin } from "./config.js";
import { loadUser } from "./lib/auth.js";
import { HttpError, errorHandler } from "./lib/http.js";
import { auth } from "./routes/auth.js";
import { publicRoutes } from "./routes/public.js";
import { vendor } from "./routes/vendor.js";
import { admin } from "./routes/admin.js";
import { ai } from "./routes/ai.js";
import { oauth } from "./routes/oauth.js";
import { uploads } from "./routes/uploads.js";
import { mountConnector } from "./mcp/index.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", env.TRUST_PROXY);
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || isAllowedOrigin(origin)), credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());
  app.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? "up" : "down", time: new Date().toISOString() });
  });

  // Claude connector: OAuth endpoints and the MCP server at the origin root (called by Claude's servers, not browsers).
  mountConnector(app);

  /*
   * CSRF: cookies are SameSite=Lax, and every state-changing request must also carry the custom
   * X-Requested-With header (which a cross-site form or image can't send) and, when the browser
   * provides one, an Origin from the allow-list.
   */
  app.use("/api", (req: Request, _res: Response, next: NextFunction) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (req.headers["x-requested-with"] !== "xauto") return next(new HttpError(403, "Request blocked.", "csrf"));
    if (origin && !isAllowedOrigin(origin)) return next(new HttpError(403, "Request blocked (origin).", "csrf"));
    next();
  });

  app.use("/api", rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false }));
  app.use("/api", loadUser);
  app.use("/api/auth", auth);
  app.use("/api/public", publicRoutes);
  app.use("/api/vendor", vendor);
  app.use("/api/admin", admin);
  app.use("/api/ai", ai);
  app.use("/api/oauth", oauth);
  app.use("/api/uploads", uploads);
  app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found.", "not_found")));
  app.use(errorHandler);
  return app;
}
