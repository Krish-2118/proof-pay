"use client";

import { useState, useTransition } from "react";
import { RazorpayCheckout } from "@/components/app/RazorpayCheckout";
import type { ActionResult } from "@/app/actions";
import { spikeOrder, spikePayout, spikeRefund, spikeSimulatedPayment, spikeVerify } from "./actions";

export function SpikeSteps({ keyId }: { keyId: string | null }) {
  const [paymentId, setPaymentId] = useState("");
  const [ids, setIds] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const keep = (r: ActionResult) => {
    setError(r.ok ? null : (r.error ?? "Failed"));
    const { paymentId: id, ...rest } = r.data ?? {};
    if (id) setPaymentId(id);
    setIds((old) => ({ ...old, ...rest }));
    return r;
  };
  const go = (fn: () => Promise<ActionResult>) => () => start(async () => void keep(await fn()));

  return (
    <div className="card stack">
      <div className="actions" style={{ alignItems: "flex-start" }}>
        {keyId ? (
          <RazorpayCheckout keyId={keyId} label="1. Pay ₹4,000" description="Day 1 test" start={spikeOrder} complete={async (r) => keep(await spikeVerify(r))} />
        ) : (
          <button type="button" className="btn btn-accent" disabled={pending} onClick={go(spikeSimulatedPayment)}>
            1. Pay ₹4,000 (simulated)
          </button>
        )}
        <button type="button" className="btn btn-outline" disabled={!paymentId || pending} onClick={go(() => spikeRefund(paymentId))}>
          2. Refund ₹800
        </button>
        <button type="button" className="btn btn-outline" disabled={!paymentId || pending} onClick={go(() => spikePayout(paymentId))}>
          3. Pay out ₹3,200
        </button>
      </div>
      <dl className="kv" aria-live="polite">
        {Object.entries(ids).map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd style={{ overflowWrap: "anywhere" }}>{v}</dd>
          </div>
        ))}
      </dl>
      {error && (
        <p role="alert" className="error" style={{ margin: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
