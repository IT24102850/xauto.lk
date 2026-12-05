import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().startsWith("mongodb"),
  MONGODB_DB: z.string().default("xauto"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
  CLIENT_ORIGINS: z.string().default("http://localhost:4321"),
  PUBLIC_SITE_URL: z.string().url().default("http://localhost:4321"),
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
export const encryptionKey = Buffer.from(env.ENCRYPTION_KEY, "base64");
