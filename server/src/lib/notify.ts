import { User } from "../models.js";
import { sendMail } from "./mailer.js";

/**
 * Security alerts to every owner: a new admin, a removed admin, a 2FA reset. If someone gets into an owner account,
 * the other owners (and the account's real holder) hear about it straight away.
 */
export async function alertOwners(subject: string, lines: string[], except?: string) {
  try {
    const owners = await User.find({ role: "admin", adminLevel: "owner", status: "active" }).select("email name");
    await Promise.all(owners.filter((o) => String(o._id) !== except).map((o) =>
      sendMail(o.email, `[xauto.lk security] ${subject}`, `Hello ${o.name},\n\n${lines.join("\n")}\n\nIf this wasn't expected, sign in at once, check Admin team, and reset the passwords involved.\n\n— xauto.lk`)));
  } catch (err) {
    console.error("owner alert failed", err); // never block the action on the alert
  }
}
