/* Connections to Netlify Blobs, Paddle and email (iCloud SMTP), configured by environment variables. */
import { getStore } from "@netlify/blobs";
import nodemailer from "nodemailer";
import { keyEmailHtml, PLAN_NAMES } from "./licence-core.mjs";

export const env = name => (globalThis.Netlify && Netlify.env.get(name)) || process.env[name] || "";
export const licenceStore = () => getStore({ name: "licences", consistency: "strong" });
export const idList = name => env(name).split(",").map(s => s.trim()).filter(Boolean);

export async function getCustomerEmail(customerId) {
  const base = env("PADDLE_ENV") === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";
  const r = await fetch(`${base}/customers/${encodeURIComponent(customerId)}`, { headers: { Authorization: `Bearer ${env("PADDLE_API_KEY")}` } });
  if (!r.ok) { console.error("Paddle customer lookup failed", r.status); return null; }
  const j = await r.json();
  return (j.data && j.data.email) || null;
}

/* Email is sent from your own mailbox over SMTP (iCloud by default).
   Required: SMTP_USER (full address) and SMTP_PASS (app-specific password).
   Optional: EMAIL_FROM (e.g. "PaperX <maestro.ns@icloud.com>"), SMTP_HOST, SMTP_PORT. */
export const emailEnabled = () => !!(env("SMTP_USER") && env("SMTP_PASS"));

let transport;
function mailer() {
  return transport ||= nodemailer.createTransport({
    host: env("SMTP_HOST") || "smtp.mail.me.com",
    port: Number(env("SMTP_PORT")) || 587,
    secure: false,          // port 587 uses STARTTLS
    requireTLS: true,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS") }
  });
}

/* items: [{key, plan}] */
export async function sendKeyEmail(to, items) {
  if (!emailEnabled()) { console.warn("Email not configured: SMTP_USER / SMTP_PASS missing"); return false; }
  const user = env("SMTP_USER"), from = env("EMAIL_FROM") || `PaperX <${user}>`;
  const appUrl = env("APP_URL") || "https://YOUR-SITE.netlify.app/app.html";
  const subject = items.length === 1 ? `Your ${PLAN_NAMES[items[0].plan] || "PaperX"} licence key` : "Your PaperX licence keys";
  const text = items.map(i => `${PLAN_NAMES[i.plan] || "PaperX"}: ${i.key}`).join("\n") + `\n\nOpen PaperX (${appUrl}), tap Enter key and paste it. Works on up to 5 devices.`;
  try {
    await mailer().sendMail({ from, replyTo: user, to, subject, html: keyEmailHtml(items, appUrl), text });
  } catch (e) {
    throw new Error(`Email ${e.responseCode || ""}: ${e.message}`.trim());
  }
  return true;
}
