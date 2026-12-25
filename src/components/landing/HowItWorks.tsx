"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./motion";

const STEPS = [
  {
    name: "Agree",
    title: "Both sides sign one checklist.",
    body: "Gemini drafts it from the job description. Client and freelancer edit it and give every item a price. When both approve, it locks.",
    money: "Nothing yet",
    rule: "Any edit clears both approvals",
  },
  {
    name: "Hold",
    title: "The client pays for this milestone only.",
    body: "The payment goes through Razorpay Checkout in test mode, and ProofPay records it as held.",
    money: "Held",
    rule: "Counts only after the server verifies Razorpay's signature",
  },
  {
    name: "Submit",
    title: "The freelancer submits one exact commit.",
    body: "Not a link that can change later. If nothing arrives by the deadline, the client gets everything back.",
    money: "Held",
    rule: "The commit hash is saved",
  },
  {
    name: "Check",
    title: "Tests first, then fixed questions.",
    body: "The agreed tests run in GitHub Actions on a throwaway machine. Gemini answers only the agreed questions that tests can't cover, and has to quote the code.",
    money: "Held",
    rule: "A quote that isn't in the file counts as unsure",
  },
  {
    name: "Fix",
    title: "One round to fix what failed.",
    body: "Failed items go back to the freelancer with the evidence. No money moves in round 1.",
    money: "Held",
    rule: "Two rounds at most, then a person decides",
  },
  {
    name: "Settle",
    title: "Released in full, in part, or refunded.",
    body: "Either side has 3 days to contest. After that the money moves, and the page shows why.",
    money: "Released and refunded, always adding up to what was held",
    rule: "A milestone settles once, even if someone clicks twice",
  },
];

export function HowItWorks() {
  const reduced = useReducedMotion();
  const [st, setSt] = useState({ t: 0, step: 0, hold: 0 });
  const { step } = st;
  const detail = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (reduced) return;
    // Advance every 7 ticks unless the visitor recently picked a step.
    const id = setInterval(() => {
      if (document.hidden) return;
      setSt((s) => {
        const t = s.t + 1;
        return { ...s, t, step: t % 7 === 0 && t > s.hold ? (s.step + 1) % STEPS.length : s.step };
      });
    }, 650);
    return () => clearInterval(id);
  }, [reduced]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!reduced) detail.current?.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "cubic-bezier(.16,1,.3,1)" });
  }, [step, reduced]);

  const s = STEPS[step];
  return (
    <div data-reveal className="how-grid">
      <div className="how-steps">
        {STEPS.map((x, i) => {
          const on = i === step;
          return (
            <button
              key={x.name}
              type="button"
              aria-pressed={on}
              className="how-step"
              style={{ color: on ? "var(--ink)" : "var(--mute)" }}
              onClick={() => setSt((x) => ({ ...x, step: i, hold: x.t + 20 }))}
            >
              <span className="how-mark" style={{ transform: on ? "scaleX(1)" : "scaleX(0)" }} />
              <span className="mono-num">{String(i + 1).padStart(2, "0")}</span>
              <span>{x.name}</span>
            </button>
          );
        })}
      </div>
      <div style={{ flex: "1.5 1 360px", minWidth: 0 }}>
        <div className="step-track">
          <div className="step-bar" style={{ transform: `scaleX(${(step + 1) / STEPS.length})` }} />
        </div>
        <div ref={detail} className="step-detail">
          <h3 className="h3">{s.title}</h3>
          <p className="lead-sm">{s.body}</p>
          <dl className="kv">
            <dt>Money</dt>
            <dd>{s.money}</dd>
            <dt>Rule</dt>
            <dd>{s.rule}</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}
