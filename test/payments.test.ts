import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: Record<string, unknown>[] = [];
vi.mock("@/server/db", () => ({ db: { paymentCall: { create: async ({ data }: { data: Record<string, unknown> }) => void calls.push(data) } } }));
import * as payments from "@/lib/payments";
import { register } from "@/instrumentation";

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const sent = (f: ReturnType<typeof reply>, n = 0) => {
  const [url, init] = f.mock.calls[n] as unknown as [string, RequestInit];
  return { url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
};

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "key-secret");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "hook-secret");
  vi.stubEnv("RAZORPAYX_ACCOUNT_NUMBER", "2323230000000000");
  vi.stubEnv("RAZORPAYX_FUND_ACCOUNT_ID", "fa_1");
  vi.stubEnv("RAZORPAYX_SIMULATE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("test keys only", () => {
  it("won't start, or call Razorpay, with a live key", async () => {
    const f = reply(200, { id: "x" });
    vi.stubGlobal("fetch", f);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await register();
    expect(exit).not.toHaveBeenCalled();
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_abc");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/live/));
    exit.mockRestore();
    error.mockRestore();
    await expect(payments.createOrder({ amountPaise: 100, receipt: "r" })).rejects.toThrow(/live/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("signatures", () => {
  const sign = (m: string, s: string) => createHmac("sha256", s).update(m).digest("hex");
  it("accepts only a payment signed for this order", () => {
    const good = sign("order_1|pay_1", "key-secret");
    expect(payments.verifyPaymentSignature("order_1", "pay_1", good)).toBe(true);
    expect(payments.verifyPaymentSignature("order_2", "pay_1", good)).toBe(false);
    expect(payments.verifyPaymentSignature("order_1", "pay_1", "")).toBe(false);
  });
  it("checks webhooks over the raw body, with their own secret", () => {
    const body = '{"event": "payment.captured"}';
    expect(payments.verifyWebhookSignature(body, sign(body, "hook-secret"))).toBe(true);
    expect(payments.verifyWebhookSignature(JSON.stringify(JSON.parse(body)), sign(body, "hook-secret"))).toBe(false);
    expect(payments.verifyWebhookSignature(body, sign(body, "key-secret"))).toBe(false);
    expect(payments.verifyWebhookSignature(body, null)).toBe(false);
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "");
    expect(payments.verifyWebhookSignature(body, sign(body, ""))).toBe(false);
  });
});

describe("moving money", () => {
  it("sends the idempotency key with payouts and refunds, in paise", async () => {
    const f = reply(200, { id: "id_1", status: "processing" });
    vi.stubGlobal("fetch", f);
    await payments.payout({ amountPaise: 320000, key: "payout-m1" });
    await payments.refund({ paymentId: "pay_1", amountPaise: 80000, key: "refund-m1" });
    expect(sent(f, 0)).toMatchObject({ url: expect.stringMatching(/\/payouts$/), headers: { "X-Payout-Idempotency": "payout-m1" }, body: { amount: 320000, currency: "INR", fund_account_id: "fa_1" } });
    expect(sent(f, 1)).toMatchObject({ url: expect.stringMatching(/\/payments\/pay_1\/refund$/), headers: { "X-Refund-Idempotency": "refund-m1" }, body: { amount: 80000 } });
    expect(calls).toHaveLength(2);
  });
  it("reports a refusal, and logs it without the secret", async () => {
    vi.stubGlobal("fetch", reply(400, { error: { description: "IP not allowed" } }));
    await expect(payments.payout({ amountPaise: 100, key: "payout-m1" })).rejects.toThrow(/IP not allowed/);
    expect(calls[0]).toMatchObject({ ok: false, httpStatus: 400, error: "IP not allowed" });
    expect(JSON.stringify(calls)).not.toContain("key-secret");
  });
  it("simulates payouts alone, and says so", async () => {
    vi.stubEnv("RAZORPAYX_SIMULATE", "true");
    expect(payments.paymentsMode()).toBe("test");
    expect(await payments.payout({ amountPaise: 100, key: "payout-m1" })).toMatchObject({ mode: "simulated", id: expect.stringMatching(/^SIM_/) });
  });
  it("never simulates a payment while real test keys are set", async () => {
    await expect(payments.simulatePayment({})).rejects.toThrow(/Checkout/);
  });
  it("captures an authorized payment, and rejects one for another order or amount", async () => {
    const pay = { id: "pay_1", order_id: "order_1", amount: 400000, currency: "INR" };
    const f = vi.fn().mockResolvedValueOnce(Response.json({ ...pay, status: "authorized" })).mockResolvedValueOnce(Response.json({ ...pay, status: "captured" }));
    vi.stubGlobal("fetch", f);
    expect((await payments.confirmPayment({ orderId: "order_1", paymentId: "pay_1", amountPaise: 400000 })).status).toBe("captured");
    vi.stubGlobal("fetch", reply(200, { ...pay, status: "captured" }));
    await expect(payments.confirmPayment({ orderId: "order_9", paymentId: "pay_1", amountPaise: 400000 })).rejects.toThrow(/doesn't match/);
    await expect(payments.confirmPayment({ orderId: "order_1", paymentId: "pay_1", amountPaise: 1 })).rejects.toThrow(/doesn't match/);
  });
});
