/* PaperX licence keys (client side).
   Talks to the licence server at config.licenceApi. In test mode a local mock server is used,
   so the whole flow can be tried before the real backend (stage 2) exists.

   Server contract (POST JSON):
     {action:"activate", key, deviceId, deviceName} -> {ok:true, plan, devices, max} | {ok:false, error:"invalid"|"revoked"|"limit", devices?, max?}
     {action:"validate", key, deviceId}             -> {ok:true, plan} | {ok:false, error:"invalid"|"revoked"|"removed"}
     {action:"devices",  key, deviceId}             -> {ok:true, plan, devices, max}
     {action:"remove",   key, deviceId, removeId}   -> {ok:true, plan, devices, max}
     plan = "pro" | "max"
     {action:"resend",   email}                     -> {ok:true}   (always, so emails can't be probed)
   device = {id, name, lastSeen (ISO date)} */

const LS_LIC = "paperx.licence", LS_DEV = "paperx.device", LS_MOCK = "paperx.mockdb";
const REVALIDATE_MS = 30 * 864e5;
const ALPHA = "0-9A-HJKMNP-TV-Z";                 // no I, L, O, U (easy to misread)
export const KEY_RE = new RegExp(`^PAPERX-[${ALPHA}]{4}-[${ALPHA}]{4}-[${ALPHA}]{4}$`);

export function normaliseKey(k) {
  const s = String(k || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  const body = s.startsWith("PAPERX") ? s.slice(6) : s;
  if (body.length !== 12) return null;
  const key = `PAPERX-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  return KEY_RE.test(key) ? key : null;
}

export function deviceName(ua = (globalThis.navigator && navigator.userAgent) || "") {
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const o = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "device";
  return `${b} on ${o}`;
}

export function createLicence({ api = "", testMode = false, storage = globalThis.localStorage, fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now(), onChange } = {}) {
  const read = k => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { v == null ? storage.removeItem(k) : storage.setItem(k, JSON.stringify(v)); } catch {} };

  let deviceId = read(LS_DEV);
  if (!deviceId) { deviceId = randomId(); write(LS_DEV, deviceId); }
  let lic = read(LS_LIC);                          // {key, validatedAt, plan}

  const changed = () => onChange && onChange(isPro());
  async function call(body) {
    if (testMode) return mockServer(body);
    if (!api) throw new Error("The licence server isn't set up yet.");
    let r;
    try { r = await fetchImpl(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
    catch { throw new Error("You seem to be offline. Connect to the internet and try again."); }
    if (r.status >= 500) throw new Error("The licence server isn't responding. Try again shortly.");
    return r.json();
  }

  const isPro = () => !!(lic && lic.key);                       // any paid plan
  const plan = () => (lic ? (lic.plan === "max" ? "max" : "pro") : null);
  const isMax = () => plan() === "max";
  const key = () => (lic ? lic.key : null);
  /* The server is the source of truth for the plan (e.g. if support upgrades a key). */
  function syncPlan(p) {
    if (!lic || (p !== "pro" && p !== "max") || p === lic.plan) return;
    lic.plan = p; write(LS_LIC, lic); changed();
  }

  async function activate(input) {
    const k = normaliseKey(input);
    if (!k) return { ok: false, error: "format" };
    const res = await call({ action: "activate", key: k, deviceId, deviceName: deviceName() });
    if (res.ok) { lic = { key: k, validatedAt: now(), plan: res.plan === "max" ? "max" : "pro" }; write(LS_LIC, lic); changed(); }
    return { ...res, key: k };
  }

  /* Re-check every 30 days. Being offline or a server error keeps PaperX unlocked;
     only a clear answer from the server (revoked / removed / invalid) locks it again. */
  async function revalidate(force = false) {
    if (!lic) return { ok: false };
    if (!force && now() - (lic.validatedAt || 0) < REVALIDATE_MS) return { ok: true, cached: true };
    let res;
    try { res = await call({ action: "validate", key: lic.key, deviceId }); } catch { return { ok: true, offline: true }; }
    if (res && res.ok) { lic.validatedAt = now(); write(LS_LIC, lic); syncPlan(res.plan); return { ok: true }; }
    if (res && ["revoked", "removed", "invalid"].includes(res.error)) { forget(); return res; }
    return { ok: true, offline: true };
  }

  async function devices(k = key()) {
    if (!k) return { ok: false };
    const res = await call({ action: "devices", key: k, deviceId });
    if (res && res.ok && k === key()) syncPlan(res.plan);
    return res;
  }
  async function removeDevice(removeId, k = key()) {
    const res = await call({ action: "remove", key: k, deviceId, removeId });
    if (res.ok && removeId === deviceId && k === key()) forget();
    return res;
  }
  async function resend(email) {
    email = String(email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "email" };
    return call({ action: "resend", email });
  }
  function forget() { lic = null; write(LS_LIC, null); changed(); }

  /* ---------- Mock server (test mode only) ---------- */
  function mockServer(b) {
    const day = 864e5, iso = t => new Date(t).toISOString();
    const db = read(LS_MOCK) || { keys: {
      "PAPERX-TEST-TEST-TEST": { status: "active", devices: [{ id: "demo-1", name: "Safari on iPhone", lastSeen: iso(now() - 5 * day) }] },
      "PAPERX-FFFF-FFFF-FFFF": { status: "active", devices: ["Chrome on Windows", "Safari on iPhone", "Edge on Windows", "Chrome on Android", "Safari on Mac"].map((n, i) => ({ id: "full-" + i, name: n, lastSeen: iso(now() - (i + 1) * day) })) },
      "PAPERX-RRRR-RRRR-RRRR": { status: "revoked", devices: [] },
      "PAPERX-MAXX-MAXX-MAXX": { status: "active", plan: "max", devices: [] }
    } };
    const save = () => write(LS_MOCK, db), MAX = 5, rec = db.keys[b.key];
    if (b.action === "resend") return { ok: true };
    if (!rec) return { ok: false, error: "invalid" };
    if (rec.status === "revoked") return { ok: false, error: "revoked" };
    const p = rec.plan === "max" ? "max" : "pro";
    const out = () => ({ ok: true, plan: p, devices: rec.devices, max: MAX });
    if (b.action === "activate") {
      const d = rec.devices.find(x => x.id === b.deviceId);
      if (d) { d.lastSeen = iso(now()); save(); return out(); }
      if (rec.devices.length >= MAX) return { ok: false, error: "limit", devices: rec.devices, max: MAX };
      rec.devices.push({ id: b.deviceId, name: b.deviceName, lastSeen: iso(now()) }); save(); return out();
    }
    if (b.action === "validate") { const d = rec.devices.find(x => x.id === b.deviceId); if (!d) return { ok: false, error: "removed" }; d.lastSeen = iso(now()); save(); return { ok: true, plan: p }; }
    if (b.action === "devices") return out();
    if (b.action === "remove") { rec.devices = rec.devices.filter(x => x.id !== b.removeId); save(); return out(); }
    return { ok: false, error: "invalid" };
  }

  return { isPro, isMax, plan, key, deviceId: () => deviceId, activate, revalidate, devices, removeDevice, resend, forget, testMode };
}

function randomId() {
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}
