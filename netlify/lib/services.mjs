/* Connections to Netlify Blobs, Paddle and Resend, configured by environment variables. */
import { getStore } from "@netlify/blobs";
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

export const emailEnabled = () => !!(env("RESEND_API_KEY") && env("EMAIL_FROM"));

/* items: [{key, plan}] */
export async function sendKeyEmail(to, items) {
  const apiKey = env("RESEND_API_KEY"), from = env("EMAIL_FROM");
  if (!apiKey || !from) { console.warn("Email not configured: RESEND_API_KEY / EMAIL_FROM missing"); return false; }
  const appUrl = env("APP_URL") || "https://YOUR-SITE.netlify.app/app.html";
  const subject = items.length === 1 ? `Your ${PLAN_NAMES[items[0].plan] || "PaperX"} licence key` : "Your PaperX licence keys";
  const text = items.map(i => `${PLAN_NAMES[i.plan] || "PaperX"}: ${i.key}`).join("\n") + `\n\nOpen PaperX (${appUrl}), tap Enter key and paste it. Works on up to 5 devices.`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html: keyEmailHtml(items, appUrl), text })
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
  return true;
}
