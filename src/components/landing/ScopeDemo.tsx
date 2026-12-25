"use client";

import { Pulse, useTicker } from "./motion";

export function ScopeDemo() {
  const { t, still } = useTicker(650);
  const p = still ? 14 : t % 16;
  const tr = p === 0 ? "none" : "opacity .5s, transform .7s cubic-bezier(.16,1,.3,1)";
  const on = (k: number, y = 10) => ({ opacity: p >= k ? 1 : 0, transform: p >= k ? "none" : `translateY(${y}px)`, transition: tr });

  return (
    <div data-reveal data-delay="120" className="panel scope-panel">
      <div className="mono-sm pmute row-between">
        <span>Coffee shop website · new request</span>
        <span className="pink" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Pulse still={still} />
          <span>Checking</span>
        </span>
      </div>
      <div className="eyebrow-dark" style={{ marginTop: 22 }}>
        Client
      </div>
      <div className="bubble">
        <span
          className="typed"
          style={{ clipPath: p >= 1 ? "inset(0 0 0 0)" : "inset(0 100% 0 0)", transition: p === 0 ? "none" : "clip-path 1.2s steps(26)" }}
        >
          Can you add discount codes?
        </span>
      </div>
      <div className="mono-sm" style={{ marginTop: 18, minHeight: 44, lineHeight: 1.6, color: p < 4 ? "var(--pmute)" : "var(--pink)", ...on(2) }}>
        {p < 4 ? "Comparing it with the locked checklist" : "No checklist item covers this, so it needs its own price."}
      </div>
      <div className="co-card" style={on(5, 18)}>
        <div className="row-between" style={{ alignItems: "baseline" }}>
          <div className="eyebrow-dark">Draft change request</div>
          <div className="co-amt">₹800</div>
        </div>
        <div style={{ fontSize: 19, fontWeight: 600, letterSpacing: "-.01em", marginTop: 10 }}>Discount codes</div>
        <div className="pmute" style={{ fontSize: 14, marginTop: 6 }}>
          Its own checklist, for both sides to approve.
        </div>
        <div className="co-auth" style={on(8, 6)}>
          <span className="sq" />
          <span>Approved by both · ₹800 held</span>
        </div>
      </div>
    </div>
  );
}
