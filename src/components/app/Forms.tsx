"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { createJob, priceChangeOrder, requestChange, type ActionResult } from "@/app/actions";
import { FormMessage } from "./ActionButton";

const initial: ActionResult = { ok: true };

function Submit({ children, pendingLabel, className = "btn" }: { children: React.ReactNode; pendingLabel: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}

export function NewJobForm({ freelancers, geminiEnabled }: { freelancers: { id: string; name: string }[]; geminiEnabled: boolean }) {
  const [state, action] = useActionState(createJob, initial);
  return (
    <form action={action} className="stack">
      <label className="field">
        <span>Job title</span>
        <input className="input" name="title" required minLength={3} maxLength={120} defaultValue="Coffee shop website" />
      </label>
      <label className="field">
        <span>Job description</span>
        <textarea
          className="textarea"
          name="description"
          required
          minLength={20}
          rows={6}
          defaultValue="A small website for a coffee shop with a menu and an ordering page. Orders are saved in a database, an empty cart can't check out, and it works on phones."
        />
      </label>
      <div className="form-row">
        <label className="field">
          <span>Budget (₹)</span>
          <input className="input" name="budget" type="number" min={100} step="1" required defaultValue={4000} />
        </label>
        <label className="field">
          <span>Milestones</span>
          <input className="input" name="milestones" type="number" min={1} max={6} required defaultValue={1} />
        </label>
        <label className="field">
          <span>Freelancer</span>
          <select className="select" name="freelancerId" required>
            {freelancers.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="actions">
        <Submit pendingLabel={geminiEnabled ? "Gemini is drafting…" : "Drafting…"}>Draft the checklist</Submit>
        <span className="notice">{geminiEnabled ? "Gemini drafts it. You both edit and approve it next." : "No GEMINI_API_KEY is set, so a built-in template drafts it."}</span>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function ChangeRequestForm({ jobId }: { jobId: string }) {
  const [state, action] = useActionState(requestChange.bind(null, jobId), initial);
  return (
    <form action={action} className="stack" style={{ gap: 10 }}>
      <label className="field">
        <span>New request</span>
        <input className="input" name="request" required minLength={5} placeholder="Can you add discount codes?" />
      </label>
      <div className="actions">
        <Submit pendingLabel="Checking…">Ask</Submit>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function PriceForm({ changeOrderId, jobId, amount }: { changeOrderId: string; jobId: string; amount: number }) {
  const [state, action] = useActionState(priceChangeOrder.bind(null, changeOrderId, jobId), initial);
  return (
    <form action={action} className="actions">
      <label className="field" style={{ width: 140 }}>
        <span>Price (₹)</span>
        <input className="input" name="amount" type="number" min={1} step="0.01" defaultValue={amount / 100} />
      </label>
      <div style={{ alignSelf: "flex-end" }}>
        <Submit pendingLabel="Saving…" className="btn btn-outline btn-sm">
          Change price
        </Submit>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
