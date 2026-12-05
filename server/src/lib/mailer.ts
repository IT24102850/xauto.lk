import nodemailer from "nodemailer";
import { env, isProd } from "../config.js";

const transport = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;

export const mailConfigured = !!transport;

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (!transport) {
    // No SMTP configured: in development print the mail so flows can be tested; in production just note it.
    if (!isProd) console.info(`\n[mail → ${to}] ${subject}\n${text}\n`);
    else console.warn(`SMTP_URL not set; could not email ${to}: ${subject}`);
    return false;
  }
  try {
    await transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
    return true;
  } catch (err) {
    console.error(`mail to ${to} failed:`, (err as Error).message);
    return false;
  }
}
