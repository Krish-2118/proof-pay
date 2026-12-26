"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveContract } from "@/app/actions";
import { inr } from "@/lib/format";
import type { DraftItem, DraftMilestone } from "@/server/contract-types";

const blankItem = (): DraftItem => ({ text: "", required: true, check: "TEST", target: "test_", question: "", amountPaise: 10000 });
const STEPS_HELP = 'fits the screen\nsee "Place order"\nclick "Place order"\nsee "Thank you"';
/** A sensible start when the kind of check changes. What was typed stays if it could still fit. */
const switchCheck = (it: DraftItem, check: DraftItem["check"]) => {
  it.check = check;
  if (check === "BROWSER") Object.assign(it, { target: "/", question: "fits the screen" });
  else if (it.question.startsWith("fits the screen")) it.question = "";
};
const worth = (m: DraftMilestone) => m.items.reduce((n, i) => n + (i.amountPaise || 0), 0);

/** Both sides edit the checklist here while it is a draft. Saving clears earlier approvals. */
export function ContractEditor({ jobId, initial }: { jobId: string; initial: DraftMilestone[] }) {
  const router = useRouter();
  const [ms, setMs] = useState<DraftMilestone[]>(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const update = (fn: (draft: DraftMilestone[]) => void) => {
    setMs((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
    setDirty(true);
    setMessage(null);
  };
  const total = ms.reduce((n, m) => n + worth(m), 0);

  return (
    <div className="stack">
      {ms.map((m, mi) => (
        <div key={mi} className="card">
          <div className="form-row">
            <label className="field" style={{ flex: "3 1 240px" }}>
              <span>Milestone {mi + 1} title</span>
              <input className="input" value={m.title} onChange={(e) => update((d) => void (d[mi].title = e.target.value))} />
            </label>
            <label className="field">
              <span>Days to deliver</span>
              <input className="input" type="number" min={1} max={90} value={m.deadlineDays} onChange={(e) => update((d) => void (d[mi].deadlineDays = Math.round(Number(e.target.value))))} />
            </label>
            <div className="field">
              <span>Worth</span>
              <strong style={{ padding: "10px 0" }}>{inr(worth(m))}</strong>
            </div>
            <div style={{ flex: "0 0 auto" }}>
              <button type="button" className="btn btn-outline btn-sm" disabled={ms.length === 1} onClick={() => update((d) => void d.splice(mi, 1))}>
                Remove milestone
              </button>
            </div>
          </div>

          <div className="table-scroll" style={{ marginTop: 16 }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ minWidth: 240 }}>Checklist item</th>
                  <th>Required</th>
                  <th>Checked by</th>
                  <th style={{ minWidth: 170 }}>Test name, page, or files to read</th>
                  <th>Worth (₹)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {m.items.map((it, i) => (
                  <tr key={i}>
                    <td>
                      <input className="input" aria-label="Checklist item" value={it.text} onChange={(e) => update((d) => void (d[mi].items[i].text = e.target.value))} />
                      {it.check === "BROWSER" && (
                        <textarea
                          className="textarea"
                          style={{ marginTop: 6, minHeight: 92 }}
                          aria-label="Browser steps, one per line"
                          title='Steps you can use: fits the screen, see "...", don&apos;t see "...", click "...", type "..." into "...", open "/page"'
                          placeholder={STEPS_HELP}
                          value={it.question}
                          onChange={(e) => update((d) => void (d[mi].items[i].question = e.target.value))}
                        />
                      )}
                      {it.check === "AI" && (
                        <input
                          className="input"
                          style={{ marginTop: 6 }}
                          aria-label="Fixed question for Gemini"
                          placeholder="One question Gemini can answer pass, fail or unsure"
                          value={it.question}
                          onChange={(e) => update((d) => void (d[mi].items[i].question = e.target.value))}
                        />
                      )}
                    </td>
                    <td>
                      <select className="select" aria-label="Required" value={it.required ? "yes" : "no"} onChange={(e) => update((d) => void (d[mi].items[i].required = e.target.value === "yes"))}>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </td>
                    <td>
                      <select className="select" aria-label="Checked by" value={it.check} onChange={(e) => update((d) => switchCheck(d[mi].items[i], e.target.value as DraftItem["check"]))}>
                        <option value="TEST">Test</option>
                        <option value="BROWSER">Browser</option>
                        <option value="AI">Gemini</option>
                      </select>
                    </td>
                    <td>
                      <input className="input code" aria-label="Test name, page or files" value={it.target} onChange={(e) => update((d) => void (d[mi].items[i].target = e.target.value))} />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="number"
                        min={1}
                        step="0.01"
                        aria-label="Worth in rupees"
                        value={it.amountPaise / 100}
                        onChange={(e) => update((d) => void (d[mi].items[i].amountPaise = Math.round(Number(e.target.value) * 100)))}
                        style={{ width: 110 }}
                      />
                    </td>
                    <td>
                      <button type="button" className="btn btn-outline btn-sm" aria-label={`Remove item ${i + 1}`} disabled={m.items.length === 1} onClick={() => update((d) => void d[mi].items.splice(i, 1))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 10 }} onClick={() => update((d) => void d[mi].items.push(blankItem()))}>
            Add item
          </button>

          {m.items.some((it) => it.check === "BROWSER") && (
            <p className="notice" style={{ margin: "12px 0 0" }}>
              Browser checks open the page in real Chrome on a phone, tablet and laptop screen, and keep a screenshot of each. Write one step per line: <code>fits the screen</code>, <code>see &quot;Thank you&quot;</code>, <code>don&apos;t see &quot;Error&quot;</code>, <code>click &quot;Place order&quot;</code>, <code>type &quot;Asha&quot; into &quot;Name&quot;</code> or <code>open &quot;/cart&quot;</code>. A project with a start script must listen on the <code>PORT</code> it is given; anything else is opened as plain files.
            </p>
          )}

          <details className="disclosure" style={{ marginTop: 16 }}>
            <summary>Tests for this milestone</summary>
            <p className="notice">
              These run against the submitted commit in GitHub Actions, and the freelancer can&apos;t change them once locked. Use <code>test(name, fn)</code> and <code>assert</code>, and load the project with a relative path such as <code>require(&quot;../app.js&quot;)</code>.
            </p>
            <textarea className="textarea code" spellCheck={false} aria-label={`Tests for milestone ${mi + 1}`} value={m.testCode} onChange={(e) => update((d) => void (d[mi].testCode = e.target.value))} />
          </details>
        </div>
      ))}

      <div className="actions">
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => update((d) => void d.push({ title: `Milestone ${d.length + 1}`, deadlineDays: 7, testCode: "", items: [blankItem()] }))}
        >
          Add milestone
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending || !dirty}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await saveContract(jobId, ms);
              if (!r.ok) setError(r.error ?? "Could not save");
              else {
                setMessage(r.message ?? "Saved");
                setDirty(false);
                router.refresh();
              }
            })
          }
        >
          {pending ? "Saving…" : "Save checklist"}
        </button>
        <span className="notice">Total {inr(total)}{dirty ? " · unsaved changes" : ""}</span>
      </div>
      {error && (
        <p role="alert" className="error" style={{ margin: 0 }}>
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="notice" style={{ margin: 0 }}>
          {message}
        </p>
      )}
    </div>
  );
}
