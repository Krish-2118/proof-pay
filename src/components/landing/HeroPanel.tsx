"use client";

import { Pulse, useTicker } from "./motion";

const ITEMS = [
  { text: "Order is saved in the database", worth: 1500, short: "saved" },
  { text: "Empty cart can't check out", worth: 1000, short: "cart" },
  { text: "Works on mobile", worth: 800, short: "mobile" },
  { text: "Matches the agreed design", worth: 700, short: "design" },
];
const ROUNDS = [
  { pass: [1, 0, 0, 1], evidence: "empty cart returned 201, expected 400\nfixed width of 960px is wider than a 375px phone", result: "Fix needed", log: "No money moves. The freelancer gets one fix round." },
  { pass: [1, 1, 0, 1], evidence: "fixed width of 960px is wider than a 375px phone", result: "Settled in part", log: "₹3,200 released to the freelancer. ₹800 refunded to the client." },
];

/** The worked example from the build strategy, played as two rounds. */
export function HeroPanel() {
  const { t, still } = useTicker(650);
  const T = still ? 19 : t % 22;
  const round = T < 10 ? 0 : 1;
  const local = T - round * 10;
  const R = ROUNDS[round];
  const done = local >= 6;
  const settled = round === 1 && done;
  const status = local === 0 ? `Round ${round + 1}: commit received` : done ? R.result : `Round ${round + 1}: checking`;
  const digits = settled ? "3200" : "0000";

  return (
    <div className="panel hero-panel">
      <div className="mono-sm pmute">
        <div>Coffee shop website · Ordering · ₹4,000 held</div>
        <div className="hero-status" aria-live={still ? "off" : undefined}>
          <Pulse still={still} />
          <span>{status}</span>
        </div>
      </div>

      <div className="hero-amount">
        <div className="odometer" role="img" aria-label={settled ? "₹3,200 released" : "₹0 released"}>
          <span className="accent-text">₹</span>
          {digits.split("").map((ch, i) => (
            <span key={i} className="odo-col" aria-hidden="true">
              <span className="odo-strip" style={{ transform: `translateY(-${ch}0%)`, opacity: settled || i === 3 ? 1 : 0.22 }}>
                {"0123456789".split("").map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          ))}
        </div>
        <span className="mono-sm pmute">released</span>
      </div>

      <div className="seg-grid" style={{ gridTemplateColumns: ITEMS.map((i) => `minmax(0,${i.worth}fr)`).join(" ") }}>
        {ITEMS.map((it, i) => (
          <div key={it.short} style={{ minWidth: 0 }}>
            <div className="bar">
              <div className="bar-hatch" style={{ opacity: settled && !R.pass[i] ? 0.9 : 0 }} />
              <div className="bar-fill" style={{ transform: `scaleX(${settled && R.pass[i] ? 1 : 0})` }} />
            </div>
            <div className="seg-note">
              <span className="pink">₹{it.worth.toLocaleString("en-IN")}</span> {it.short}
            </div>
          </div>
        ))}
      </div>

      <div className="hero-title-wrap">
        <div className="hero-ms-title">Round {round + 1} of 2</div>
        <div className="mono-xs pmute">R required · O optional</div>
      </div>

      {ITEMS.map((it, i) => {
        const shown = local >= i + 1;
        const running = local === i;
        return (
          <div key={it.short} className="check-row">
            <span className="mono-kind">{i < 2 ? "R" : "O"}</span>
            <span style={{ opacity: shown || running ? 1 : 0.45, transition: "opacity .4s" }}>{it.text}</span>
            <span className="check-state" style={{ color: shown ? (R.pass[i] ? "var(--accent)" : "var(--bad)") : running ? "var(--pink)" : "var(--pmute)" }}>
              {shown ? (R.pass[i] ? "PASS" : "FAIL") : running ? "RUNNING" : "QUEUED"}
            </span>
          </div>
        );
      })}

      <div className="hero-log">
        <div style={{ color: local >= 4 ? "var(--bad)" : "var(--pmute)", minHeight: 58, transition: "color .3s", whiteSpace: "pre-line" }}>{local >= 4 ? R.evidence : "Evidence appears here as checks finish."}</div>
        <div className="pmute" style={{ marginTop: 6, minHeight: 58 }}>
          {done ? R.log : "Waiting for the results."}
        </div>
      </div>
    </div>
  );
}
