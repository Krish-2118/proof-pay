import { dateTime, inr } from "@/lib/format";
import { ChecksPoller } from "./ChecksPoller";
import { OutsideLink } from "./ClaimList";
import { FeedbackForm, UpdateForm } from "./ProgressForms";
import { Shots, type Shot } from "./Shots";

interface Update {
  id: string;
  note: string;
  demoUrl: string;
  repoUrl: string;
  commitSha: string;
  runId: string | null;
  runUrl: string | null;
  checkStatus: string | null;
  checkDetail: string;
  createdAt: Date;
  screenshots: Shot[];
  feedback: { id: string; kind: string; text: string; createdAt: Date; user: { name: string } }[];
}
interface Props {
  milestoneId: string;
  jobId: string;
  /** Newest update first. */
  items: { id: string; text: string; check: string; amountPaise: number; updates: Update[] }[];
  side: "CLIENT" | "FREELANCER" | "REVIEWER";
  canShare: boolean;
  canRespond: boolean;
  defaultRepo: string;
}

const KIND: Record<string, string> = { LOOKS_GOOD: "Looks good", NEEDS_CHANGE: "Needs a change", QUESTION: "Question", ANSWER: "Answer" };

/** The newest thing said decides how an item looks. */
function state(u: Update | undefined, side: Props["side"]): { label: string; tone: string } {
  if (!u) return { label: "Not shared yet", tone: "" };
  if (u.feedback.some((f) => f.kind === "LOOKS_GOOD")) return { label: side === "CLIENT" ? "Looks good to you" : "Client: looks good", tone: "ok" };
  const last = u.feedback.at(-1);
  if (last?.kind === "NEEDS_CHANGE") return { label: "Change wanted", tone: "bad" };
  if (last?.kind === "QUESTION") return { label: "Question", tone: "warn" };
  return { label: side === "CLIENT" ? "Waiting for you" : "Waiting for the client", tone: "info" };
}

/** The check result in words a client understands, with no code. */
function result(check: string, u: Update) {
  if (check === "AI") return "Checked when the work is submitted.";
  if (!u.commitSha) return "No code shared yet, so it hasn't been tested.";
  if (!u.runId && !u.checkStatus) return "Tested when the work is submitted.";
  if (!u.checkStatus) return "Testing now. This takes about a minute.";
  if (check === "BROWSER") return { PASS: "Opened on a phone, tablet and laptop screen: working.", FAIL: "Opened on a phone, tablet and laptop screen: not working yet.", UNSURE: "The browser check couldn't run this time." }[u.checkStatus];
  return { PASS: "Tested: working.", FAIL: "Tested: not working yet.", UNSURE: "The test couldn't run this time." }[u.checkStatus];
}

function UpdateView({ u, check, text, side }: { u: Update; check: string; text: string; side: Props["side"] }) {
  return (
    <div>
      <div className="mono-xs mute">Shared {dateTime(u.createdAt)}</div>
      {u.note && <div style={{ marginTop: 4, overflowWrap: "anywhere" }}>{u.note}</div>}
      <div style={{ marginTop: 4 }}>{result(check, u)}</div>
      {u.demoUrl && (
        <div style={{ marginTop: 4 }}>
          <OutsideLink href={u.demoUrl}>Try the demo</OutsideLink>
        </div>
      )}
      <Shots shots={u.screenshots} itemText={text} failed={u.checkStatus === "FAIL"} />
      {/* Browser results are plain sentences. Test output is for people who read code. */}
      {(side !== "CLIENT" || check === "BROWSER") && u.checkStatus !== "PASS" && u.checkDetail && <div className="evidence">{u.checkDetail}</div>}
      {u.commitSha && (
        <div className="notice" style={{ marginTop: 4 }}>
          Version {side === "CLIENT" ? u.commitSha.slice(0, 7) : <OutsideLink href={`${u.repoUrl}/commit/${u.commitSha}`}>{u.commitSha.slice(0, 7)}</OutsideLink>}
          {u.runUrl && side !== "CLIENT" && (
            <>
              {" · "}
              <OutsideLink href={u.runUrl}>test run</OutsideLink>
            </>
          )}
        </div>
      )}
      {u.feedback.map((f) => (
        <div key={f.id} style={{ marginTop: 8 }}>
          <span className="mono-xs mute">
            {f.user.name} · {KIND[f.kind]} · {dateTime(f.createdAt)}
          </span>
          {f.text && <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{f.text}</div>}
        </div>
      ))}
    </div>
  );
}

export function ProgressBoard({ milestoneId, jobId, items, side, canShare, canRespond, defaultRepo }: Props) {
  const testing = items.some((i) => i.updates.some((u) => u.runId && !u.checkStatus));
  const good = items.filter((i) => i.updates[0]?.feedback.some((f) => f.kind === "LOOKS_GOOD")).length;
  return (
    <section className="card stack" aria-labelledby="progress-h" style={{ gap: 6 }}>
      <div className="row-between">
        <h2 id="progress-h" className="card-title">
          Progress, item by item
        </h2>
        <span className="mono-xs mute">
          {good} of {items.length} look good to the client
        </span>
      </div>
      <p className="notice" style={{ margin: 0 }}>
        For showing work and talking about it early. It never moves money; the final submission does that.
      </p>
      {testing && <ChecksPoller milestoneId={milestoneId} updates />}
      {items.map((i) => {
        const [newest, ...older] = i.updates;
        const s = state(newest, side);
        const approved = newest?.feedback.some((f) => f.kind === "LOOKS_GOOD");
        const asked = ["NEEDS_CHANGE", "QUESTION"].includes(newest?.feedback.at(-1)?.kind ?? "");
        return (
          <div key={i.id} className="stack" style={{ gap: 10, borderTop: "1px solid var(--line)", paddingTop: 14, marginTop: 8 }}>
            <div className="row-between">
              <span style={{ fontWeight: 600 }}>
                {i.text} <span className="mono-xs mute">{inr(i.amountPaise)}</span>
              </span>
              <span className={`status ${s.tone}`}>{s.label}</span>
            </div>
            {newest && <UpdateView u={newest} check={i.check} text={i.text} side={side} />}
            {newest && canRespond && side === "CLIENT" && !approved && <FeedbackForm key={newest.id} milestoneId={milestoneId} updateId={newest.id} itemText={i.text} side="CLIENT" jobId={jobId} />}
            {newest && canRespond && side === "FREELANCER" && asked && <FeedbackForm key={newest.id} milestoneId={milestoneId} updateId={newest.id} itemText={i.text} side="FREELANCER" jobId={jobId} />}
            {canShare && side === "FREELANCER" && (
              <details className="disclosure">
                <summary>{newest ? "Share a new version" : "Share this item"}</summary>
                <UpdateForm milestoneId={milestoneId} itemId={i.id} itemText={i.text} defaultRepo={i.updates.find((u) => u.repoUrl)?.repoUrl || defaultRepo} />
              </details>
            )}
            {older.length > 0 && (
              <details className="disclosure">
                <summary>Earlier versions ({older.length})</summary>
                <div className="stack" style={{ marginTop: 10 }}>
                  {older.map((u) => (
                    <UpdateView key={u.id} u={u} check={i.check} text={i.text} side={side} />
                  ))}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
