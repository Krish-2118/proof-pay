"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fileClaim, replyToClaim, resolveReview, type ActionResult } from "@/app/actions";
import { inr } from "@/lib/format";

/** Runs a server action, keeps what was typed if it fails, and refreshes the page if it works. */
function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (action: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      try {
        const r = await action();
        if (r.ok) router.refresh();
        else setError(r.error ?? "Something went wrong");
      } catch {
        setError("Couldn't reach the server. Nothing you typed is lost; try again.");
      }
    });
  return { pending, error, send };
}

function Problem({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="error" style={{ margin: 0 }}>
      {error}
    </p>
  ) : null;
}

type Point = { reason: string; proof: string; link: string };
const empty: Point = { reason: "", proof: "", link: "" };

function PointFields({ value, onChange, name }: { value: Point; onChange: (p: Point) => void; name: string }) {
  return (
    <div className="stack" style={{ gap: 10, margin: "10px 0 4px" }}>
      <label className="field">
        <span>What&apos;s wrong</span>
        <textarea className="textarea" style={{ minHeight: 64 }} required minLength={10} maxLength={2000} value={value.reason} onChange={(e) => onChange({ ...value, reason: e.target.value })} aria-label={`What's wrong with ${name}`} />
      </label>
      <label className="field">
        <span>Proof: steps someone else can follow, or what your link shows</span>
        <textarea className="textarea" style={{ minHeight: 64 }} required minLength={15} maxLength={2000} value={value.proof} onChange={(e) => onChange({ ...value, proof: e.target.value })} aria-label={`Proof for ${name}`} />
      </label>
      <label className="field">
        <span>Link to a screenshot or video (optional)</span>
        <input className="input" type="url" pattern="https://.*" placeholder="https://" maxLength={500} value={value.link} onChange={(e) => onChange({ ...value, link: e.target.value })} aria-label={`Link for ${name}`} />
      </label>
    </div>
  );
}

/** One claim, any number of items, each with its own reason and proof. */
export function ClaimForm({ milestoneId, items }: { milestoneId: string; items: { id: string; text: string; amountPaise: number; result: string; approved: string }[] }) {
  const { pending, error, send } = useSend();
  const [picked, setPicked] = useState<Record<string, Point>>({});
  const [serious, setSerious] = useState<Point | null>(null);
  const count = Object.keys(picked).length;
  const total = items.filter((i) => picked[i.id]).reduce((n, i) => n + i.amountPaise, 0);

  return (
    <form
      className="stack"
      style={{ gap: 14 }}
      onSubmit={(e) => {
        e.preventDefault();
        send(() => fileClaim(milestoneId, { items: Object.entries(picked).map(([itemId, p]) => ({ itemId, ...p })), serious }));
      }}
    >
      <p className="notice" style={{ margin: 0 }}>
        You get one claim, so tick everything you disagree with. Items you leave out keep their result.
      </p>
      {items.length === 0 && <p className="notice" style={{ margin: 0 }}>Every item already goes your way, so you can only report a serious problem.</p>}
      {items.map((i) => (
        <div key={i.id} className="muted-box">
          <label className="row-between" style={{ gap: 12, cursor: "pointer" }}>
            <span style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <input
                type="checkbox"
                style={{ marginTop: 5 }}
                checked={Boolean(picked[i.id])}
                onChange={(e) =>
                  setPicked((all) => {
                    const next = { ...all };
                    if (e.target.checked) next[i.id] = empty;
                    else delete next[i.id];
                    return next;
                  })
                }
              />
              <span>
                <span style={{ fontWeight: 600 }}>{i.text}</span>
                <span className="notice" style={{ display: "block" }}>
                  {i.result}
                </span>
                {i.approved && (
                  <span className="notice" style={{ display: "block" }}>
                    {i.approved}
                  </span>
                )}
              </span>
            </span>
            <span className="mono-xs">{inr(i.amountPaise)}</span>
          </label>
          {picked[i.id] && <PointFields name={i.text} value={picked[i.id]} onChange={(p) => setPicked((all) => ({ ...all, [i.id]: p }))} />}
        </div>
      ))}

      <div className="muted-box">
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
          <input type="checkbox" style={{ marginTop: 5 }} checked={Boolean(serious)} onChange={(e) => setSerious(e.target.checked ? empty : null)} />
          <span>
            <span style={{ fontWeight: 600 }}>Report a serious problem</span>
            <span className="notice" style={{ display: "block" }}>
              Only for things like a leaked password or stolen code. The reviewer then looks at the whole milestone.
            </span>
          </span>
        </label>
        {serious && <PointFields name="the serious problem" value={serious} onChange={setSerious} />}
      </div>

      <div className="actions">
        <button type="submit" className="btn" disabled={pending || (!count && !serious)} aria-busy={pending}>
          {pending ? "Sending…" : "Send claim"}
        </button>
        <span className="notice" aria-live="polite">
          {serious ? "The whole milestone goes under review" : count ? `${count} ${count === 1 ? "item" : "items"}, ${inr(total)} in question` : "Nothing picked yet"}
        </span>
      </div>
      <Problem error={error} />
    </form>
  );
}

export function ReplyForm({ milestoneId, disputeId, items, serious }: { milestoneId: string; disputeId: string; items: { itemId: string; text: string }[]; serious: boolean }) {
  const { pending, error, send } = useSend();
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [other, setOther] = useState("");
  return (
    <form
      className="stack"
      style={{ gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        send(() => replyToClaim(milestoneId, disputeId, { items: replies, serious: other }));
      }}
    >
      {serious && (
        <label className="field">
          <span>Your answer to the serious problem</span>
          <textarea className="textarea" style={{ minHeight: 64 }} required minLength={3} maxLength={2000} value={other} onChange={(e) => setOther(e.target.value)} />
        </label>
      )}
      {items.map((i) => (
        <label key={i.itemId} className="field">
          <span>Your answer: {i.text}</span>
          <textarea className="textarea" style={{ minHeight: 64 }} required minLength={3} maxLength={2000} value={replies[i.itemId] ?? ""} onChange={(e) => setReplies((all) => ({ ...all, [i.itemId]: e.target.value }))} />
        </label>
      ))}
      <div className="actions">
        <button type="submit" className="btn" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send reply"}
        </button>
        <span className="notice">You can reply once. If you also want to claim, do that first.</span>
      </div>
      <Problem error={error} />
    </form>
  );
}

export interface ReviewRow {
  id: string;
  text: string;
  amountPaise: number;
  open: boolean;
  /** What the item pays now. null: the rules couldn't say. */
  pays: number | null;
  suggested: number | null;
}

/** The reviewer sets one amount per item under review. The rest is fixed. */
export function ReviewForm({ milestoneId, rows }: { milestoneId: string; rows: ReviewRow[] }) {
  const { pending, error, send } = useSend();
  const open = rows.filter((r) => r.open);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(open.map((r) => [r.id, r.pays === null ? "" : String(r.pays / 100)])));
  const [reason, setReason] = useState("");
  const paise = (r: ReviewRow) => (r.open ? (amounts[r.id]?.trim() ? Math.round(Number(amounts[r.id]) * 100) : NaN) : (r.pays ?? NaN));
  const release = rows.reduce((n, r) => n + paise(r), 0);
  const held = rows.reduce((n, r) => n + r.amountPaise, 0);
  const set = (id: string, v: number) => setAmounts((all) => ({ ...all, [id]: String(v / 100) }));

  return (
    <form
      className="stack"
      style={{ gap: 14 }}
      onSubmit={(e) => {
        e.preventDefault();
        send(() => resolveReview(milestoneId, Object.fromEntries(open.map((r) => [r.id, paise(r)])), reason));
      }}
    >
      {rows.map((r) => (
        <div key={r.id} className="row-between" style={{ gap: 12, alignItems: "center", borderTop: "1px solid var(--line)", paddingTop: 12 }}>
          <div style={{ flex: "1 1 220px" }}>
            <div style={{ fontWeight: 600 }}>{r.text}</div>
            <div className="notice">
              Worth {inr(r.amountPaise)}. {r.open ? (r.pays === null ? "The checks couldn't settle it" : `Pays ${inr(r.pays)} if you don't change it`) : "Not under review"}
            </div>
          </div>
          {r.open ? (
            <div className="actions">
              {r.suggested !== null && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => set(r.id, r.suggested!)}>
                  Use suggestion: {inr(r.suggested)}
                </button>
              )}
              <label className="field" style={{ width: 130 }}>
                <span className="visually-hidden">Rupees to the freelancer for {r.text}</span>
                <input className="input" type="number" required min={0} max={r.amountPaise / 100} step="0.01" placeholder="₹" value={amounts[r.id] ?? ""} onChange={(e) => setAmounts((all) => ({ ...all, [r.id]: e.target.value }))} />
              </label>
            </div>
          ) : (
            <span className="mono-xs">{inr(r.pays ?? 0)}</span>
          )}
        </div>
      ))}
      <p style={{ margin: 0, fontWeight: 600 }} aria-live="polite">
        {Number.isFinite(release) ? `${inr(release)} to the freelancer, ${inr(held - release)} back to the client` : "Enter an amount for every item under review"}
      </p>
      <label className="field">
        <span>Reason (both sides see this)</span>
        <textarea className="textarea" rows={3} required minLength={10} maxLength={1500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="actions">
        <button type="submit" className="btn" disabled={pending || !Number.isFinite(release)} aria-busy={pending}>
          {pending ? "Settling…" : "Decide and settle"}
        </button>
      </div>
      <Problem error={error} />
    </form>
  );
}
