/* POST /.netlify/functions/licence  — called by the PaperX app and the success page */
import { handleLicenceAction } from "../lib/licence-core.mjs";
import { licenceStore, sendKeyEmail, emailEnabled } from "../lib/services.mjs";

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ ok: false, error: "invalid" }, 400); }
  try { return json(await handleLicenceAction(licenceStore(), body, { sendKeyEmail, emailEnabled })); }
  catch (e) { console.error(e); return json({ ok: false, error: "server" }, 500); }
};
