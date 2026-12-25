import { verifyWebhookSignature } from "@/lib/payments";
import { handleWebhook } from "@/server/workflow";

/**
 * Razorpay webhooks: payment.captured, refund.* and payout.*.
 * The signature covers the raw body, so read it as text before parsing.
 * An error answer makes Razorpay deliver the event again later.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyWebhookSignature(raw, request.headers.get("x-razorpay-signature"))) return Response.json({ error: "bad signature" }, { status: 401 });
  const eventId = request.headers.get("x-razorpay-event-id");
  if (!eventId) return Response.json({ error: "no event id" }, { status: 400 });
  let event: { event?: unknown; payload?: unknown };
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "not JSON" }, { status: 400 });
  }
  if (typeof event?.event !== "string") return Response.json({ error: "no event name" }, { status: 400 });
  return Response.json({ result: await handleWebhook(eventId, { event: event.event, payload: event.payload }) });
}
