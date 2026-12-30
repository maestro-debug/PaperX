/* POST /.netlify/functions/paddle-webhook  — Paddle notification destination */
import { verifyPaddleSignature, handlePaddleEvent } from "../lib/licence-core.mjs";
import { env, licenceStore, getCustomerEmail, sendKeyEmail } from "../lib/services.mjs";

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();                                   // raw body: needed for the signature
  if (!verifyPaddleSignature(raw, req.headers.get("paddle-signature"), env("PADDLE_WEBHOOK_SECRET"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    const result = await handlePaddleEvent(licenceStore(), JSON.parse(raw), {
      priceIds: env("PADDLE_PRICE_ID").split(",").map(s => s.trim()).filter(Boolean),
      getCustomerEmail, sendKeyEmail
    });
    console.log("paddle", JSON.parse(raw).event_type, JSON.stringify({ ...result, key: result.key ? result.key.slice(0, 11) + "…" : undefined }));
    return new Response("ok");
  } catch (e) {
    console.error(e);
    return new Response("Error", { status: 500 });                // Paddle will retry
  }
};
