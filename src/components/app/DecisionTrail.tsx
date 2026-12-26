import { ACTION, checkedBy, dateTime, inr } from "@/lib/format";
import { Shots, type Shot } from "./Shots";

interface TrailProps {
  milestone: {
    position: number;
    title: string;
    amountPaise: number;
    items: { id: string; text: string; required: boolean; check: string; target: string; question: string; amountPaise: number }[];
  };
  submission: {
    round: number;
    screenshots: Shot[];
    results: { itemId: string; status: string; suggestion: string; evidence: { summary: string; detail: string; location: string } | null }[];
  } | null;
  decision: { action: string; releasePaise: number; refundPaise: number; itemIds: unknown; reason: string; decidedBy: string; idempotencyKey: string | null; createdAt: Date } | null;
  ledger: { id: string; type: string; amountPaise: number; razorpayId: string; mode: string; providerStatus: string; createdAt: Date }[];
  deciderName: string;
}

const COLOR: Record<string, string> = { PASS: "var(--accent)", FAIL: "var(--bad)", UNSURE: "var(--pink)" };
const LEDGER: Record<string, string> = { HELD: "Held", RELEASED: "Released to the freelancer", REFUNDED: "Refunded to the client" };
const line = { borderColor: "var(--pline)" };

/** Checklist → evidence → decision → payment, for one milestone. */
export function DecisionTrail({ milestone, submission, decision, ledger, deciderName }: TrailProps) {
  const settled = Boolean(decision?.idempotencyKey);
  const moves = decision && decision.releasePaise + decision.refundPaise > 0;
  const refunded = new Set(decision?.action === "PARTIAL" && decision.decidedBy === "rules" ? (decision.itemIds as string[]) : []);

  return (
    <div className="panel">
      <div className="mono-sm pmute row-between" style={{ paddingBottom: 24 }}>
        <span>
          Milestone {milestone.position} · {milestone.title}
          {submission ? ` · round ${submission.round}` : ""}
        </span>
        <span className="pink">{decision ? ACTION[decision.action].label : "No decision yet"}</span>
      </div>

      <div className="table-scroll">
        <table className="table" style={{ color: "var(--pink)", minWidth: 720 }}>
          <thead>
            <tr>
              {["Checklist item", "Evidence", "Worth"].map((h) => (
                <th key={h} style={{ color: "var(--pmute)", ...line }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {milestone.items.map((it) => {
              const r = submission?.results.find((x) => x.itemId === it.id);
              const ev = r?.evidence;
              return (
                <tr key={it.id}>
                  <td style={{ ...line, width: "34%" }}>
                    <div style={{ fontWeight: 600 }}>{it.text}</div>
                    <div className="mono-xs pmute">
                      {it.required ? "Required" : "Optional"} · {checkedBy(it)}
                    </div>
                  </td>
                  <td style={line}>
                    <div className="mono-xs" style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>
                      {r ? <span style={{ color: COLOR[r.status], fontWeight: 600 }}>{r.status}</span> : <span className="pmute">Not checked yet</span>}
                      {ev && <div>{ev.summary}</div>}
                      {ev?.detail && <div style={{ whiteSpace: "pre-wrap" }}>{ev.detail}</div>}
                      {ev?.location && <div className="pmute">{ev.location}</div>}
                      <Shots shots={submission?.screenshots.filter((s) => s.itemId === it.id) ?? []} itemText={it.text} failed={r?.status === "FAIL"} />
                      {r?.suggestion && <div className="pmute" style={{ marginTop: 6 }}>Suggestion, doesn&apos;t affect payment: {r.suggestion}</div>}
                    </div>
                  </td>
                  <td style={line} className="mono-xs">
                    {inr(it.amountPaise)}
                    {refunded.has(it.id) && <div style={{ color: "var(--bad)" }}>{settled ? "refunded" : "to be refunded"}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="trail-grid" style={{ marginTop: 28 }}>
        <div className="trail-col">
          <div className="trail-k">Decision</div>
          <div className="trail-v">{!decision ? "Waiting for a submission" : moves ? `${inr(decision.releasePaise)} released, ${inr(decision.refundPaise)} refunded` : "No money moves"}</div>
          {decision && (
            <div className="trail-s">
              {decision.reason}
              <br />
              By {deciderName}, {dateTime(decision.createdAt)}
            </div>
          )}
        </div>
        <div className="trail-col" style={{ paddingRight: 0 }}>
          <div className="trail-k">Payment</div>
          {ledger.length === 0 && <div className="trail-v">Nothing held yet</div>}
          {ledger.map((l) => (
            <div key={l.id} style={{ marginTop: 10 }}>
              <div className="trail-v" style={{ marginTop: 0 }}>
                {LEDGER[l.type]}: {inr(l.amountPaise)}
              </div>
              <div className="trail-s mono-xs" style={{ overflowWrap: "anywhere" }}>
                {l.razorpayId} · {l.mode === "simulated" ? "simulated" : l.providerStatus} · {dateTime(l.createdAt)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
