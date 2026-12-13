import "dotenv/config";
import { z } from "zod";

/** Blank lines copied from .env.example (`KEY=`) count as unset. */
const optionalUrl = z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional());

const Env = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().startsWith("mongodb"),
  MONGODB_DB: z.string().default("xauto"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
  CLIENT_ORIGINS: z.string().default("http://localhost:4321"),
  PUBLIC_SITE_URL: z.string().url().default("http://localhost:4321"),
  /** This API's own public origin: the OAuth issuer and MCP endpoint for the Claude connector. Render sets RENDER_EXTERNAL_URL itself. */
  API_PUBLIC_URL: optionalUrl,
  RENDER_EXTERNAL_URL: optionalUrl,
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("xauto.lk <no-reply@xauto.lk>"),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:\n" + parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
export const allowedOrigins = env.CLIENT_ORIGINS.split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
// Dev servers hop ports (Astro moves off 4321 when it's taken), so outside production any loopback origin is fine.
const loopback = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/;
export const isAllowedOrigin = (origin: string) => allowedOrigins.includes(origin) || (!isProd && loopback.test(origin));
const trim = (u: string) => u.replace(/\/+$/, "");
export const apiPublicUrl = trim(env.API_PUBLIC_URL ?? env.RENDER_EXTERNAL_URL ?? `http://localhost:${env.PORT}`);
export const siteUrl = trim(env.PUBLIC_SITE_URL);
/** The MCP server URL people paste into Claude; also the OAuth `resource` tokens are bound to. */
export const mcpUrl = `${apiPublicUrl}/mcp`;
export const encryptionKey = Buffer.from(env.ENCRYPTION_KEY, "base64");
