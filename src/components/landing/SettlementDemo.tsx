"use client";

import { useState } from "react";
import { decide, type Item, type Result } from "@/lib/decide";
import { inr } from "@/lib/format";

/** Runs the real decision function (src/lib/decide.ts) in the browser. */
const ITEMS: (Item & { text: string })[] = [
  { id: "saved", text: "Order is saved in the database", required: true, check: "test", amount: 150000 },
  { id: "empty", text: "Empty cart can't check out", required: true, check: "test", amount: 100000 },
  { id: "mobile", text: "Works on mobile", required: false, check: "test", amount: 80000 },
  { id: "design", text: "Matches the agreed design", required: false, check: "ai", amount: 70000 },
];
const TOTAL = ITEMS.reduce((n, i) => n + i.amount, 0);
type Status = Result["status"];
const NEXT: Record<Status, Status> = { pass: "fail", fail: "unsure", unsure: "pass" };
const COLOR: Record<Status, string> = { pass: "var(--accent)", fail: "var(--bad)", unsure: "var(--pink)" };

export function SettlementDemo() {
  const [status, setStatus] = useState<Record<string, Status>>({ saved: "pass", empty: "pass", mobile: "fail", design: "pass" });
  const [noEvidence, setNoEvidence] = useState<Record<string, boolean>>({});
  const [round, setRound] = useState(2);

  const d = decide({
    items: ITEMS,
    results: ITEMS.map((i) => ({ id: i.id, status: status[i.id], evidence: noEvidence[i.id] ? undefined : "shown" })),
    round,
    submitted: true,
    deadlinePassed: false,
    contested: false,
  });
  const names = ITEMS.filter((i) => d.items.includes(i.id)).map((i) => i.text).join("; ");
  const out = {
    RELEASE: { title: "Full release", tone: "var(--accent)", why: "Everything passed. The client has 3 days to contest, then all of it is released." },
    PARTIAL: { title: "Partial release", tone: "var(--accent)", why: `Passed items are paid. Refunded: ${names}.` },
    FIX_NEEDED: { title: "Fix needed", tone: "var(--pink)", why: `No money moves. One fix round for: ${names}.` },
    HUMAN_REVIEW: { title: "A person decides", tone: "var(--pink)", why: `The money stays held. Unclear or serious: ${names}.` },
    REFUND: { title: "Full refund", tone: "var(--bad)", why: "Nothing was submitted in time." },
  }[d.action];

  return (
    <div data-reveal className="panel engine">
      <div style={{ flex: "1.5 1 380px", minWidth: 0 }}>
        <div className="row-between mono-sm pmute" style={{ paddingBottom: 14, alignItems: "center" }}>
          <span>Click a result to change it</span>
          <span role="group" aria-label="Round" className="actions" style={{ gap: 6 }}>
            {[1, 2].map((r) => (
              <button key={r} type="button" className="ghost-btn" aria-pressed={round === r} style={round === r ? { color: "var(--panel)", background: "var(--accent)" } : undefined} onClick={() => setRound(r)}>
                Round {r}
              </button>
            ))}
          </span>
        </div>
        {ITEMS.map((i) => (
          <div key={i.id} className="engine-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, lineHeight: 1.35 }}>{i.text}</div>
              <div className="mono-xs pmute" style={{ marginTop: 3 }}>
                {i.required ? "Required" : "Optional"} · {inr(i.amount)} · {i.check === "ai" ? "checked by Gemini" : "checked by a test"}
              </div>
              {status[i.id] === "fail" && (
                <div className="ev-line">
                  <span style={{ color: noEvidence[i.id] ? "var(--bad)" : "var(--pink)" }}>{noEvidence[i.id] ? "No evidence, so it counts as unsure" : "Evidence shown"}</span>
                  <button type="button" className="ghost-btn" onClick={() => setNoEvidence((s) => ({ ...s, [i.id]: !s[i.id] }))}>
                    {noEvidence[i.id] ? "Add evidence" : "Remove evidence"}
                  </button>
                </div>
              )}
            </div>
            <button type="button" aria-label={`${i.text}: ${status[i.id]}. Change.`} className="flip-btn" style={{ background: COLOR[status[i.id]] }} onClick={() => setStatus((s) => ({ ...s, [i.id]: NEXT[s[i.id]] }))}>
              {status[i.id].toUpperCase()}
            </button>
          </div>
        ))}
      </div>
      <div className="engine-out" aria-live="polite">
        <div className="mono-sm pmute">decide(items, results, round)</div>
        <div style={{ marginTop: 20, fontSize: 20, fontWeight: 600, color: out.tone, transition: "color .3s" }}>{out.title}</div>
        <div className="engine-amt">{inr(d.release)}</div>
        <div className="bar bar-hatched" style={{ marginTop: 20 }}>
          <div className="bar-fill" style={{ transform: `scaleX(${d.release / TOTAL})` }} />
        </div>
        <div className="mono-sm pmute" style={{ marginTop: 10 }}>
          {d.release + d.refund === 0 ? `${inr(TOTAL)} stays held` : `${inr(d.refund)} back to the client`}
        </div>
        <p style={{ margin: "20px 0 0", fontSize: 15, lineHeight: 1.5, minHeight: 68 }}>{out.why}</p>
      </div>
    </div>
  );
}
