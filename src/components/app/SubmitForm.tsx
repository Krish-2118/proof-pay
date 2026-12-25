"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitWork } from "@/app/actions";

/** The freelancer hands in one exact commit, or a bundled sample in the demo. */
export function SubmitForm({ milestoneId, githubEnabled, samples, defaultRepo }: { milestoneId: string; githubEnabled: boolean; samples: { key: string; label: string; outcome: string }[]; defaultRepo: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<"github" | "sample">(githubEnabled || !samples.length ? "github" : "sample");
  const [key, setKey] = useState(samples[0]?.key ?? "");
  const [repoUrl, setRepoUrl] = useState(defaultRepo);
  const [commit, setCommit] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="stack"
      style={{ gap: 14 }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await submitWork(milestoneId, kind === "sample" ? { kind, key, note } : { kind, repoUrl, commit, note });
          if (!r.ok) setError(r.error ?? "Could not submit");
          else router.refresh();
        });
      }}
    >
      {samples.length > 0 && (
        <fieldset className="actions" style={{ border: 0, margin: 0, padding: 0, gap: 20 }}>
          <legend className="visually-hidden">What to submit</legend>
          <label className="actions" style={{ gap: 6 }}>
            <input type="radio" name="kind" checked={kind === "sample"} onChange={() => setKind("sample")} /> Demo sample
          </label>
          <label className="actions" style={{ gap: 6 }}>
            <input type="radio" name="kind" checked={kind === "github"} onChange={() => setKind("github")} /> GitHub commit
          </label>
        </fieldset>
      )}

      {kind === "sample" ? (
        <label className="field">
          <span>Sample</span>
          <select className="select" value={key} onChange={(e) => setKey(e.target.value)} aria-describedby="sample-outcome">
            {samples.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <span id="sample-outcome" className="notice">
            {samples.find((s) => s.key === key)?.outcome}
          </span>
        </label>
      ) : (
        <div className="form-row">
          <label className="field" style={{ flex: "2 1 260px" }}>
            <span>Public GitHub repo</span>
            <input className="input" type="url" required placeholder="https://github.com/you/project" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
          </label>
          <label className="field">
            <span>Commit</span>
            <input className="input code" required placeholder="commit hash or branch" value={commit} onChange={(e) => setCommit(e.target.value)} />
          </label>
        </div>
      )}
      {kind === "github" && !githubEnabled && <span className="notice">GitHub checks aren&apos;t set up on this server yet. The README explains how.</span>}

      <label className="field">
        <span>Note to the client (optional)</span>
        <input className="input" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="actions">
        <button type="submit" className="btn" disabled={pending || (kind === "github" && !githubEnabled)} aria-busy={pending}>
          {pending ? "Submitting…" : "Submit for checking"}
        </button>
      </div>
      {error && (
        <p role="alert" className="error" style={{ margin: 0 }}>
          {error}
        </p>
      )}
    </form>
  );
}
