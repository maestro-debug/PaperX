/* POST /.netlify/functions/paddle-webhook  — Paddle notification destination */
import { verifyPaddleSignature, handlePaddleEvent } from "../lib/licence-core.mjs";
import { env, idList, licenceStore, getCustomerEmail, sendKeyEmail } from "../lib/services.mjs";

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();                                   // raw body: needed for the signature
  if (!verifyPaddleSignature(raw, req.headers.get("paddle-signature"), env("PADDLE_WEBHOOK_SECRET"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    const event = JSON.parse(raw);
    const result = await handlePaddleEvent(licenceStore(), event, {
      priceIds: idList("PADDLE_PRICE_ID"), maxPriceIds: idList("PADDLE_MAX_PRICE_ID"),
      getCustomerEmail, sendKeyEmail
    });
    console.log("paddle", event.event_type, JSON.stringify({ ...result, key: result.key ? result.key.slice(0, 11) + "…" : undefined }));
    return new Response("ok");
  } catch (e) {
    console.error(e);
    return new Response("Error", { status: 500 });                // Paddle will retry
  }
};
