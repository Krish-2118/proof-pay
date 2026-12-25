"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/actions";

interface CheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface CheckoutOptions {
  key: string;
  order_id: string;
  amount: string;
  currency: "INR";
  name: string;
  description: string;
  handler: (r: CheckoutResponse) => void;
  modal: { ondismiss: () => void };
}
declare global {
  interface Window {
    Razorpay?: new (o: CheckoutOptions) => { open: () => void };
  }
}

function loadCheckout() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      reject(new Error("Razorpay Checkout didn't load. Check your connection and try again."));
    };
    document.head.append(s);
  });
}

/**
 * Opens Razorpay Checkout. The server creates the order, so the browser can't
 * change the amount, and nothing counts until the server has verified the
 * signature Checkout returns.
 */
export function RazorpayCheckout({
  keyId,
  label,
  description,
  start,
  complete,
}: {
  keyId: string;
  label: string;
  description: string;
  start: () => Promise<ActionResult>;
  complete: (r: { orderId: string; paymentId: string; signature: string }) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();

  const pay = () =>
    begin(async () => {
      setError(null);
      try {
        const [order] = await Promise.all([start(), loadCheckout()]);
        if (!order.ok || !order.data) throw new Error(order.error ?? "Could not start the payment");
        const { orderId, amountPaise } = order.data;
        const paid = await new Promise<CheckoutResponse | null>((resolve) =>
          new window.Razorpay!({ key: keyId, order_id: orderId, amount: amountPaise, currency: "INR", name: "ProofPay (test mode)", description, handler: resolve, modal: { ondismiss: () => resolve(null) } }).open(),
        );
        if (!paid) return;
        const r = await complete({ orderId: paid.razorpay_order_id, paymentId: paid.razorpay_payment_id, signature: paid.razorpay_signature });
        if (!r.ok) throw new Error(r.error ?? "The payment could not be verified");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
      <button type="button" className="btn btn-accent" disabled={pending} aria-busy={pending} onClick={pay}>
        {pending ? "Waiting for payment…" : label}
      </button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </div>
  );
}
