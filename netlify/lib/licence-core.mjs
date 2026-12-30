/* PaperX licence server logic. Storage and outside services are passed in,
   so this file can be tested without Netlify, Paddle or an email provider.

   Storage layout (one Netlify Blobs store called "licences"):
     key/PAPERX-XXXX-XXXX-XXXX -> { key, plan:"pro"|"max", email, txn, status, devices[], createdAt, emailed }
     txn/<paddle transaction id> -> { key }
     email/<sha256 of email>     -> { keys[], lastResend } */
import { createHmac, createHash, randomInt, timingSafeEqual } from "node:crypto";

export const MAX_DEVICES = 5;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";   // 32 chars, no I L O U
const KEY_RE = /^PAPERX-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
const CLAIM_WINDOW_MS = 7 * 864e5;                  // success page can show the key for 7 days
const RESEND_GAP_MS = 10 * 60e3;                    // at most one resend email per 10 minutes
export const PLAN_NAMES = { pro: "PaperX Pro", max: "PaperX Max" };

export function makeKey() {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(32)]).join("");
  return `PAPERX-${part()}-${part()}-${part()}`;
}
const emailHash = e => createHash("sha256").update(String(e).trim().toLowerCase()).digest("hex");
const iso = t => new Date(t).toISOString();
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, n);
const planOf = rec => (rec && rec.plan === "max" ? "max" : "pro");

/* ---------- Paddle webhook signature: HMAC-SHA256 of "ts:rawBody" ---------- */
export function verifyPaddleSignature(rawBody, header, secret, nowMs = Date.now(), toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.create(null), h1 = [];
  for (const kv of String(header).split(";")) {
    const i = kv.indexOf("="); if (i < 0) continue;
    const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
    if (k === "h1") h1.push(v); else parts[k] = v;
  }
  const ts = Number(parts.ts);
  if (!Number.isFinite(ts) || !h1.length) return false;
  if (Math.abs(nowMs / 1000 - ts) > toleranceSec) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${parts.ts}:${rawBody}`).digest("hex"));
  return h1.some(sig => { const b = Buffer.from(sig); return b.length === expected.length && timingSafeEqual(b, expected); });
}

/* ---------- Paddle events ---------- */
export async function handlePaddleEvent(store, event, deps) {
  const { priceIds = [], maxPriceIds = [], getCustomerEmail, sendKeyEmail, now = Date.now } = deps;
  const d = event && event.data || {};
  const type = event && event.event_type;

  if (type === "transaction.completed") {
    const ids = (d.items || []).map(it => (it.price && it.price.id) || it.price_id);
    const plan = ids.some(id => maxPriceIds.includes(id)) ? "max" : ids.some(id => priceIds.includes(id)) ? "pro" : null;
    if (!plan) return { handled: false, reason: "not a PaperX price" };
    const existing = await store.get(`txn/${d.id}`, { type: "json" });
    if (existing) return { handled: true, key: existing.key, duplicate: true };   // Paddle retried

    let key; do { key = makeKey(); } while (await store.get(`key/${key}`, { type: "json" }));
    const email = d.customer_id ? await getCustomerEmail(d.customer_id) : null;
    await store.setJSON(`key/${key}`, { key, plan, email, txn: d.id, status: "active", devices: [], createdAt: iso(now()) });
    await store.setJSON(`txn/${d.id}`, { key, createdAt: iso(now()) });
    if (email) {
      const h = emailHash(email), rec = (await store.get(`email/${h}`, { type: "json" })) || { keys: [] };
      if (!rec.keys.includes(key)) rec.keys.push(key);
      await store.setJSON(`email/${h}`, rec);
      let sent = false;
      try { sent = (await sendKeyEmail(email, [{ key, plan }])) === true; } catch (e) { console.error("Key email failed", e); }  // key is still shown on the success page
      if (sent) { const r = await store.get(`key/${key}`, { type: "json" }); r.emailed = true; await store.setJSON(`key/${key}`, r); }
    }
    return { handled: true, key, plan };
  }

  if (type === "adjustment.created" || type === "adjustment.updated") {
    const revoke = (d.action === "refund" && d.status === "approved" && d.type === "full") || d.action === "chargeback";
    const restore = d.action === "chargeback_reverse";
    if (!revoke && !restore) return { handled: false, reason: "adjustment ignored" };
    const t = await store.get(`txn/${d.transaction_id}`, { type: "json" });
    if (!t) return { handled: false, reason: "unknown transaction" };
    const rec = await store.get(`key/${t.key}`, { type: "json" });
    rec.status = revoke ? "revoked" : "active";
    await store.setJSON(`key/${t.key}`, rec);
    return { handled: true, key: t.key, status: rec.status };
  }
  return { handled: false, reason: "event ignored" };
}

/* ---------- Requests from the PaperX app ---------- */
export async function handleLicenceAction(store, body, deps = {}) {
  const { sendKeyEmail, emailEnabled = () => true, now = Date.now } = deps;
  const action = body && body.action;

  if (action === "resend") {
    if (!emailEnabled()) return { ok: false, error: "noemail" };
    const email = String(body.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { ok: false, error: "email" };
    const h = emailHash(email), rec = await store.get(`email/${h}`, { type: "json" });
    if (rec && rec.keys.length && now() - (rec.lastResend || 0) > RESEND_GAP_MS) {
      rec.lastResend = now(); await store.setJSON(`email/${h}`, rec);
      const active = [];
      for (const k of rec.keys) { const r = await store.get(`key/${k}`, { type: "json" }); if (r && r.status === "active") active.push({ key: k, plan: planOf(r) }); }
      if (active.length) { try { await sendKeyEmail(email, active); } catch (e) { console.error("Resend failed", e); } }
    }
    return { ok: true };            // same answer whether or not the email exists
  }

  if (action === "claim") {         // success page: transaction ID -> key
    const txn = String(body.txn || "");
    if (!/^txn_[a-z0-9]{10,40}$/.test(txn)) return { ok: false, error: "invalid" };
    const t = await store.get(`txn/${txn}`, { type: "json" });
    if (!t) return { ok: false, error: "pending" };     // webhook hasn't arrived yet; page retries
    if (now() - new Date(t.createdAt).getTime() > CLAIM_WINDOW_MS) return { ok: false, error: "expired" };
    const rec = await store.get(`key/${t.key}`, { type: "json" });
    return rec && rec.status === "active" ? { ok: true, key: t.key, plan: planOf(rec), emailed: !!rec.emailed } : { ok: false, error: "revoked" };
  }

  const key = String(body && body.key || "");
  const deviceId = String(body && body.deviceId || "");
  if (!KEY_RE.test(key)) return { ok: false, error: "invalid" };
  if (!/^[a-f0-9]{32}$/.test(deviceId)) return { ok: false, error: "invalid" };
  const rec = await store.get(`key/${key}`, { type: "json" });
  if (!rec) return { ok: false, error: "invalid" };
  if (rec.status !== "active") return { ok: false, error: "revoked" };
  const plan = planOf(rec);
  const list = () => ({ ok: true, plan, devices: rec.devices, max: MAX_DEVICES });
  const save = () => store.setJSON(`key/${key}`, rec);

  switch (action) {
    case "activate": {
      const d = rec.devices.find(x => x.id === deviceId);
      if (d) { d.lastSeen = iso(now()); await save(); return list(); }
      if (rec.devices.length >= MAX_DEVICES) return { ok: false, error: "limit", devices: rec.devices, max: MAX_DEVICES };
      rec.devices.push({ id: deviceId, name: clean(body.deviceName, 40) || "Browser", lastSeen: iso(now()) });
      await save(); return list();
    }
    case "validate": {
      const d = rec.devices.find(x => x.id === deviceId);
      if (!d) return { ok: false, error: "removed" };
      d.lastSeen = iso(now()); await save(); return { ok: true, plan };
    }
    case "devices": return list();
    case "remove": {
      rec.devices = rec.devices.filter(x => x.id !== String(body.removeId || ""));
      await save(); return list();
    }
    default: return { ok: false, error: "invalid" };
  }
}

/* ---------- Email ---------- */
/* items: [{key, plan}] */
export function keyEmailHtml(items, appUrl) {
  const rows = items.map(({ key, plan }) => `<p style="margin:14px 0 4px;font-size:13px;color:#5d6472">${PLAN_NAMES[plan] || "PaperX"}</p><p style="font:600 20px/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;background:#eef0ff;border-radius:10px;padding:14px 16px;margin:0">${key}</p>`).join("");
  const title = items.length === 1 ? `Your ${PLAN_NAMES[items[0].plan] || "PaperX"} licence` : "Your PaperX licences";
  return `<div style="font:16px/1.6 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f1115;max-width:520px;margin:0 auto;padding:24px">
<h1 style="font-size:22px;margin:0 0 12px">${title}</h1>
<p>Thanks for buying PaperX. Here is your licence key${items.length > 1 ? "s" : ""}:</p>${rows}
<p style="margin-top:20px"><b>To unlock:</b> open <a href="${appUrl}" style="color:#4f46e5">PaperX</a>, tap <b>Enter key</b> and paste the key. Do this once in each browser you use, on up to 5 devices.</p>
<p style="color:#5d6472;font-size:14px">Keep this email. If you lose your key, use <b>Lost your key?</b> in the app and we'll send it again.</p>
<p style="color:#5d6472;font-size:14px">MaestroX Ltd</p></div>`;
}
