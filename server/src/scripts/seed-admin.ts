/**
 * Create (or promote) the first admin. Admin accounts can never be created through public sign-up.
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-passphrase-123' npm run seed:admin
 */
import mongoose from "mongoose";
import { env } from "../config.js";
import { User } from "../models.js";
import { hashPassword } from "../lib/auth.js";
import { password } from "../routes/auth.js";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const pw = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME?.trim() || "Site Owner";

if (!email || !pw) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD.");
  process.exit(1);
}
const check = password.safeParse(pw);
if (!check.success) {
  console.error(`ADMIN_PASSWORD rejected: ${check.error.issues.map((i) => i.message).join("; ")}`);
  process.exit(1);
}

await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB });
const existing = await User.findOne({ email });
if (existing) {
  existing.role = "admin";
  existing.adminLevel = "owner";
  existing.status = "active";
  existing.passwordHash = await hashPassword(pw);
  existing.passwordChangedAt = new Date();
  await existing.save();
  console.info(`Updated ${email}: role=admin, password reset.`);
} else {
  await User.create({ name, email, passwordHash: await hashPassword(pw), role: "admin", adminLevel: "owner" });
  console.info(`Created admin ${email}.`);
}
await mongoose.disconnect();
