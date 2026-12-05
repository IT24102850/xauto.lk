import mongoose from "mongoose";
import { env } from "./config.js";
import { createApp } from "./app.js";
import { User } from "./models.js";
import { hashPassword } from "./lib/auth.js";
import { password } from "./routes/auth.js";

mongoose.set("strictQuery", true);

async function main() {
  await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB, serverSelectionTimeoutMS: 15000 });
  console.info(`MongoDB connected (db: ${env.MONGODB_DB})`);
  await bootstrapAdmin();
  const server = createApp().listen(env.PORT, () => console.info(`xauto-api listening on :${env.PORT}`));
  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

/**
 * First-run setup for hosts without a shell (Render free tier). Runs only while the database has no admin at all:
 *  - ADMIN_EMAIL already has an account (signed up on the site) → it becomes the owner. Its password is unchanged.
 *  - otherwise, with ADMIN_PASSWORD set → an owner account is created.
 * Either way the owner must set up two-step verification before the console opens. Once an admin exists this never runs again,
 * so changing ADMIN_EMAIL later can't hand over the site.
 */
async function bootstrapAdmin() {
  // Admins from before admin levels existed: the earliest one becomes the owner.
  if (!(await User.exists({ role: "admin", adminLevel: "owner" }))) {
    const first = await User.findOne({ role: "admin" }).sort({ createdAt: 1 });
    if (first) { first.adminLevel = "owner"; await first.save(); console.info(`${first.email} is now the site owner.`); }
  }
  await User.updateMany({ role: "admin", adminLevel: { $exists: false } }, { adminLevel: "admin" });

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || (await User.exists({ role: "admin" }))) return;
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.vendor) return console.warn(`${email} runs a dealership; use a separate email for the owner account.`);
    existing.role = "admin"; existing.adminLevel = "owner"; existing.status = "active";
    await existing.save();
    return console.info(`${email} is now the site owner. Sign in at /admin/signin/ and set up two-step verification.`);
  }
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return console.warn(`No account for ${email} yet: sign up on the site with it, or set ADMIN_PASSWORD, then restart.`);
  if (!password.safeParse(pw).success) return console.warn("ADMIN_PASSWORD doesn't meet the password policy; no owner was created.");
  await User.create({ name: process.env.ADMIN_NAME?.trim() || "Site Owner", email, passwordHash: await hashPassword(pw), role: "admin", adminLevel: "owner" });
  console.info(`Created the owner account (${email}). Remove ADMIN_PASSWORD from the environment now.`);
}

main().catch((err) => {
  console.error("Failed to start:", err);
  process.exit(1);
});
