import { dateTime, inr } from "@/lib/format";
import { suggestedPay } from "@/lib/claims";

export const VERDICT: Record<string, string> = { PAY: "Pay the freelancer for it", SPLIT: "Split it half and half", REFUND: "Refund the client for it", UNSURE: "No suggestion" };

/** Links come from users, so they open separately and get no information about this page. */
export function OutsideLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" style={{ overflowWrap: "anywhere" }}>
      {children}
    </a>
  );
}

function Said({ label, text }: { label: string; text: string }) {
  return (
    <div style={{ marginTop: 6 }}>
      <span className="mono-xs mute">{label}</span>
      <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</div>
    </div>
  );
}

interface ClaimListProps {
  disputes: { id: string; reason: string; serious: boolean; proof: string; link: string; reply: string; repliedAt: Date | null; createdAt: Date; openedBy: { name: string } | null; items: { id: string; itemId: string; reason: string; proof: string; link: string; reply: string }[] }[];
  items: { id: string; text: string; amountPaise: number }[];
}

/** Everything both sides said, item by item. */
export function ClaimList({ disputes, items }: ClaimListProps) {
  return disputes.map((d) => (
    <div key={d.id} className="muted-box">
      <div className="mono-xs mute">
        {d.openedBy ? `Claim by ${d.openedBy.name}` : "Sent here by the payment rules"} · {dateTime(d.createdAt)}
      </div>
      {!d.openedBy && <div style={{ marginTop: 4 }}>{d.reason}</div>}
      {d.serious && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontWeight: 600 }}>Serious problem: the whole milestone is under review</div>
          <Said label="What's wrong" text={d.reason.replace(/^Serious problem: /, "")} />
          <Said label="Proof" text={d.proof} />
          {d.link && <OutsideLink href={d.link}>{d.link}</OutsideLink>}
          {d.reply && <Said label="Reply" text={d.reply} />}
        </div>
      )}
      {d.items.map((c) => {
        const item = items.find((i) => i.id === c.itemId);
        return (
          <div key={c.id} style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <div className="row-between">
              <span style={{ fontWeight: 600 }}>{item?.text}</span>
              <span className="mono-xs">{inr(item?.amountPaise ?? 0)}</span>
            </div>
            <Said label="What's wrong" text={c.reason} />
            <Said label="Proof" text={c.proof} />
            {c.link && <OutsideLink href={c.link}>{c.link}</OutsideLink>}
            <Said label="Reply" text={c.reply || (d.repliedAt ? "" : "No reply yet")} />
          </div>
        );
      })}
    </div>
  ));
}

export function SuggestionList({ items }: { items: { id: string; text: string; amountPaise: number; suggestion: { verdict: string; explanation: string; quote: string; source: string } | null }[] }) {
  const with_ = items.filter((i) => i.suggestion);
  if (!with_.length) return null;
  return (
    <div className="muted-box">
      <div style={{ fontWeight: 600 }}>What Gemini suggests</div>
      <p className="notice" style={{ margin: "2px 0 0" }}>
        Advice only. It can be wrong, it can&apos;t open links, and the reviewer decides.
      </p>
      {with_.map((i) => {
        const pay = suggestedPay(i.suggestion!.verdict, i.amountPaise);
        return (
          <div key={i.id} style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <div className="row-between">
              <span style={{ fontWeight: 600 }}>{i.text}</span>
              <span className="mono-xs">{pay === null ? "" : `${inr(pay)} of ${inr(i.amountPaise)}`}</span>
            </div>
            <div>
              {VERDICT[i.suggestion!.verdict]}. {i.suggestion!.explanation}
            </div>
            {i.suggestion!.quote && <div className="evidence">{i.suggestion!.quote}</div>}
          </div>
        );
      })}
    </div>
  );
}
