import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/server/db";
import { assertTestKey } from "./razorpay-keys";

/**
 * Every Razorpay call lives in this file.
 *
 *   client pays         Orders + Checkout, signature verified here
 *   freelancer is paid  RazorpayX Payouts, with X-Payout-Idempotency
 *   client is refunded  Refunds API, with X-Refund-Idempotency
 *
 * Razorpay doesn't hold the money for us: the LedgerEntry table does the
 * bookkeeping. Without keys everything is "simulated": the same flow with fake
 * SIM_ IDs, and the UI says so. Payouts can be simulated on their own, because
 * RazorpayX may refuse servers whose IP address isn't allowlisted.
 */

const BASE = "https://api.razorpay.com/v1";
const TIMEOUT_MS = 20_000;

export type Mode = "test" | "simulated";

export function paymentsMode(): Mode {
  return process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET ? "test" : "simulated";
}
export function payoutsMode(): Mode {
  const ready = process.env.RAZORPAYX_ACCOUNT_NUMBER && process.env.RAZORPAYX_FUND_ACCOUNT_ID && process.env.RAZORPAYX_SIMULATE !== "true";
  return paymentsMode() === "test" && ready ? "test" : "simulated";
}

export class PaymentError extends Error {
  constructor(
    message: string,
    readonly httpStatus = 0,
  ) {
    super(message);
  }
}

/* ---------------- Signatures ---------------- */

function hmacMatches(message: string, signature: string, secret: string) {
  const expected = Buffer.from(createHmac("sha256", secret).update(message).digest("hex"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Checkout returns HMAC(order_id|payment_id) signed with the key secret. */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  return Boolean(secret) && hmacMatches(`${orderId}|${paymentId}`, signature, secret!);
}

/** Webhooks are signed over the raw body with their own secret. Never re-serialise the JSON first. */
export function verifyWebhookSignature(rawBody: string, signature: string | null) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  return Boolean(secret && signature) && hmacMatches(rawBody, signature!, secret!);
}

/* ---------------- HTTP + call log ---------------- */

interface CallInfo {
  action: string;
  milestoneId?: string;
  idempotencyKey?: string;
  idempotencyHeader?: string;
}
type Ids = Record<string, string | undefined>;

async function log(info: CallInfo, method: string, path: string, r: { httpStatus: number; ok: boolean; mode: Mode; status?: string; ids?: Ids; error?: string }) {
  await db.paymentCall.create({
    data: {
      milestoneId: info.milestoneId,
      action: info.action,
      method,
      path,
      idempotencyKey: info.idempotencyKey,
      httpStatus: r.httpStatus,
      ok: r.ok,
      mode: r.mode,
      status: r.status,
      error: r.error,
      ids: Object.fromEntries(Object.entries(r.ids ?? {}).filter(([, v]) => v)),
    },
  });
}

async function call<T extends { id: string; status?: string }>(method: "GET" | "POST", path: string, body: unknown, info: CallInfo, ids: (b: T) => Ids): Promise<T> {
  assertTestKey(process.env.RAZORPAY_KEY_ID);
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  let status = 0;
  let json: (T & { error?: { description?: string } }) | null = null;
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        ...(info.idempotencyHeader && info.idempotencyKey ? { [info.idempotencyHeader]: info.idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    json = await res.json();
  } catch (e) {
    // Unknown outcome. Retrying later is safe because the idempotency key stays the same.
    await log(info, method, path, { httpStatus: status, ok: false, mode: "test", error: String(e) });
    throw new PaymentError(`Razorpay did not answer (${info.action}). Try again; it can't happen twice.`, status);
  }
  const ok = status >= 200 && status < 300 && Boolean(json?.id);
  const error = ok ? undefined : (json?.error?.description ?? `HTTP ${status}`);
  await log(info, method, path, { httpStatus: status, ok, mode: "test", status: json?.status, ids: ok ? ids(json!) : {}, error });
  if (!ok) throw new PaymentError(`Razorpay ${info.action} failed: ${error}`, status);
  return json!;
}

const simId = (prefix: string) => `SIM_${prefix}_${randomBytes(7).toString("hex")}`;

async function simulate(info: CallInfo, path: string, prefix: string, status: string) {
  const id = simId(prefix);
  await log(info, "POST", path, { httpStatus: 200, ok: true, mode: "simulated", status, ids: { [prefix]: id } });
  return { id, status, mode: "simulated" as Mode };
}

/* ---------------- Operations ---------------- */

export interface Movement {
  id: string;
  status: string;
  mode: Mode;
}

export async function createOrder(p: { amountPaise: number; receipt: string; milestoneId?: string }): Promise<Movement> {
  const info = { action: "create_order", milestoneId: p.milestoneId };
  if (paymentsMode() === "simulated") return simulate(info, "/orders", "order", "created");
  const o = await call<{ id: string; status: string }>("POST", "/orders", { amount: p.amountPaise, currency: "INR", receipt: p.receipt.slice(0, 40) }, info, (b) => ({ order: b.id }));
  return { id: o.id, status: o.status, mode: "test" };
}

interface RazorpayPayment {
  id: string;
  status: string;
  order_id: string;
  amount: number;
  currency: string;
}

/**
 * Confirms with Razorpay that this payment is for this order and amount, and
 * captures it if the account doesn't capture automatically. Only a captured
 * payment can be refunded later.
 */
export async function confirmPayment(p: { orderId: string; paymentId: string; amountPaise: number; milestoneId?: string }): Promise<Movement> {
  const ids = (b: RazorpayPayment) => ({ order: b.order_id, payment: b.id });
  const path = `/payments/${encodeURIComponent(p.paymentId)}`;
  let pay = await call<RazorpayPayment>("GET", path, undefined, { action: "fetch_payment", milestoneId: p.milestoneId }, ids);
  if (pay.order_id !== p.orderId || pay.amount !== p.amountPaise || pay.currency !== "INR") throw new PaymentError("This payment doesn't match the milestone's order and amount");
  if (pay.status === "authorized") {
    pay = await call<RazorpayPayment>("POST", `${path}/capture`, { amount: p.amountPaise, currency: "INR" }, { action: "capture", milestoneId: p.milestoneId }, ids);
  }
  if (pay.status !== "captured") throw new PaymentError(`The payment is "${pay.status}", not captured`);
  return { id: pay.id, status: pay.status, mode: "test" };
}

/** Stand-in for Checkout when no keys are set. */
export async function simulatePayment(p: { milestoneId?: string }): Promise<Movement> {
  if (paymentsMode() !== "simulated") throw new PaymentError("Razorpay keys are set, so payments go through Checkout");
  return simulate({ action: "payment", milestoneId: p.milestoneId }, "/checkout (simulated)", "payment", "captured");
}

/** Pays the freelancer. The same key on a retry can't pay twice. */
export async function payout(p: { amountPaise: number; key: string; milestoneId?: string }): Promise<Movement> {
  const info = { action: "payout", milestoneId: p.milestoneId, idempotencyKey: p.key, idempotencyHeader: "X-Payout-Idempotency" };
  if (payoutsMode() === "simulated") return simulate(info, "/payouts", "payout", "processed");
  const r = await call<{ id: string; status: string }>(
    "POST",
    "/payouts",
    {
      account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
      fund_account_id: process.env.RAZORPAYX_FUND_ACCOUNT_ID,
      amount: p.amountPaise,
      currency: "INR",
      mode: process.env.RAZORPAYX_PAYOUT_MODE || "IMPS",
      purpose: "payout",
      queue_if_low_balance: false,
      reference_id: p.key.slice(0, 40),
      narration: "ProofPay milestone",
    },
    info,
    (b) => ({ payout: b.id }),
  );
  return { id: r.id, status: r.status, mode: "test" };
}

/** Refunds the client, in full or in part. */
export async function refund(p: { paymentId: string; amountPaise: number; key: string; milestoneId?: string }): Promise<Movement> {
  const info = { action: "refund", milestoneId: p.milestoneId, idempotencyKey: p.key, idempotencyHeader: "X-Refund-Idempotency" };
  const path = `/payments/${encodeURIComponent(p.paymentId)}/refund`;
  if (paymentsMode() === "simulated" || p.paymentId.startsWith("SIM_")) return simulate(info, path, "refund", "processed");
  const r = await call<{ id: string; status: string }>("POST", path, { amount: p.amountPaise, speed: "normal" }, info, (b) => ({ payment: p.paymentId, refund: b.id }));
  return { id: r.id, status: r.status, mode: "test" };
}
