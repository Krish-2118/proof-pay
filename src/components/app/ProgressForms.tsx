"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { giveFeedback, shareUpdate, type ActionResult } from "@/app/actions";

function useSend(after: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (action: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      try {
        const r = await action();
        if (!r.ok) return setError(r.error ?? "Something went wrong");
        after();
        router.refresh();
      } catch {
        setError("Couldn't reach the server. Nothing you typed is lost; try again.");
      }
    });
  const problem = error && (
    <p role="alert" className="error" style={{ margin: 0 }}>
      {error}
    </p>
  );
  return { pending, problem, send };
}

/** The freelancer shares one finished item: a commit, a demo link, or both. */
export function UpdateForm({ milestoneId, itemId, itemText, defaultRepo }: { milestoneId: string; itemId: string; itemText: string; defaultRepo: string }) {
  const [demoUrl, setDemoUrl] = useState("");
  const [repoUrl, setRepoUrl] = useState(defaultRepo);
  const [commit, setCommit] = useState("");
  const [note, setNote] = useState("");
  const { pending, problem, send } = useSend(() => {
    setNote("");
    setCommit("");
  });
  return (
    <form
      className="stack"
      style={{ gap: 12, marginTop: 12 }}
      aria-label={`Share progress on ${itemText}`}
      onSubmit={(e) => {
        e.preventDefault();
        send(() => shareUpdate(milestoneId, { itemId, note, demoUrl, repoUrl: commit ? repoUrl : "", commit }));
      }}
    >
      <label className="field">
        <span>Demo link the client can open</span>
        <input className="input" type="url" pattern="https://.*" placeholder="https://" value={demoUrl} onChange={(e) => setDemoUrl(e.target.value)} />
      </label>
      <div className="form-row">
        <label className="field" style={{ flex: "2 1 240px" }}>
          <span>Public GitHub repo</span>
          <input className="input" type="url" placeholder="https://github.com/you/project" required={Boolean(commit)} value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
        </label>
        <label className="field">
          <span>Commit</span>
          <input className="input code" placeholder="commit hash or branch" value={commit} onChange={(e) => setCommit(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>What to look at (optional)</span>
        <input className="input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="actions">
        <button type="submit" className="btn btn-sm" disabled={pending || (!demoUrl && !commit)} aria-busy={pending}>
          {pending ? "Sharing…" : "Share with the client"}
        </button>
        <span className="notice">Add a demo link, a commit, or both. This doesn&apos;t use up a round.</span>
      </div>
      {problem}
    </form>
  );
}

/** Three buttons for the client, one box for the freelancer's answer. */
export function FeedbackForm({ milestoneId, updateId, itemText, side, jobId }: { milestoneId: string; updateId: string; itemText: string; side: "CLIENT" | "FREELANCER"; jobId: string }) {
  const [kind, setKind] = useState<"NEEDS_CHANGE" | "QUESTION" | null>(null);
  const [text, setText] = useState("");
  const { pending, problem, send } = useSend(() => {
    setText("");
    setKind(null);
  });
  const box = (label: string, button: string, k: string) => (
    <form
      className="stack"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        send(() => giveFeedback(milestoneId, updateId, k, text));
      }}
    >
      <label className="field">
        <span>{label}</span>
        <textarea className="textarea" style={{ minHeight: 64 }} required minLength={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="actions">
        <button type="submit" className="btn btn-sm" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : button}
        </button>
        {side === "CLIENT" && (
          <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => setKind(null)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );

  if (side === "FREELANCER")
    return (
      <div className="stack" style={{ gap: 8 }}>
        {box("Answer the client", "Send answer", "ANSWER")}
        {problem}
      </div>
    );
  return (
    <div className="stack" style={{ gap: 10 }}>
      {kind === null ? (
        <div className="actions" role="group" aria-label={`Your opinion on ${itemText}`}>
          <button type="button" className="btn btn-accent btn-sm" disabled={pending} aria-busy={pending} onClick={() => send(() => giveFeedback(milestoneId, updateId, "LOOKS_GOOD", ""))}>
            Looks good
          </button>
          <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => setKind("NEEDS_CHANGE")}>
            Needs a change
          </button>
          <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => setKind("QUESTION")}>
            Ask a question
          </button>
        </div>
      ) : (
        box(kind === "QUESTION" ? "Your question" : "What should change?", kind === "QUESTION" ? "Ask" : "Send", kind)
      )}
      <span className="notice">
        {kind === "NEEDS_CHANGE" ? (
          <>
            This doesn&apos;t cut the payment. If it isn&apos;t on the checklist, <a href={`/jobs/${jobId}#co-h`}>ask for it as a new request</a>.
          </>
        ) : (
          "“Looks good” is final for this version of the code."
        )}
      </span>
      {problem}
    </div>
  );
}
