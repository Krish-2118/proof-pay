"use server";

import * as payments from "@/lib/payments";
import type { ActionResult } from "@/app/actions";
import { requireUser } from "@/server/auth";
import { spikeEnabled } from "./enabled";

/** Day 1 test page. Not linked to any milestone, and off in production. */
const HELD = 400_000;
const REFUND = 80_000;
const PAYOUT = 320_000;

async function step(fn: () => Promise<Record<string, string>>): Promise<ActionResult> {
  await requireUser();
  if (!spikeEnabled()) return { ok: false, error: "The test page is off on this server" };
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof payments.PaymentError) return { ok: false, error: e.message };
    throw e;
  }
}
const show = (name: string, m: payments.Movement) => ({ [name]: `${m.id} (${m.status}, ${m.mode})` });

export async function spikeOrder() {
  return step(async () => {
    const o = await payments.createOrder({ amountPaise: HELD, receipt: `spike-${Date.now()}` });
    return { orderId: o.id, amountPaise: String(HELD) };
  });
}
export async function spikeSimulatedPayment() {
  return step(async () => {
    const p = await payments.simulatePayment({});
    return { paymentId: p.id, ...show("Payment", p) };
  });
}
export async function spikeVerify(r: { orderId: string; paymentId: string; signature: string }) {
  return step(async () => {
    if (!payments.verifyPaymentSignature(String(r.orderId), String(r.paymentId), String(r.signature))) throw new payments.PaymentError("The signature is wrong");
    const p = await payments.confirmPayment({ orderId: r.orderId, paymentId: r.paymentId, amountPaise: HELD });
    return { paymentId: p.id, Order: r.orderId, ...show("Payment", p) };
  });
}
export async function spikeRefund(paymentId: string) {
  return step(async () => show("Refund", await payments.refund({ paymentId: String(paymentId), amountPaise: REFUND, key: `refund-spike-${paymentId}` })));
}
export async function spikePayout(paymentId: string) {
  return step(async () => show("Payout", await payments.payout({ amountPaise: PAYOUT, key: `payout-spike-${paymentId}`.slice(0, 36) })));
}
