import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth";
import { loadJob, partyOf } from "@/server/workflow";
import { JOB_STATUS, MILESTONE_STATUS, checkedBy, dateTime, inr } from "@/lib/format";
import { ContractEditor } from "@/components/app/ContractEditor";
import { ActionButton } from "@/components/app/ActionButton";
import { ChangeRequestForm, PriceForm } from "@/components/app/Forms";
import { approveChangeOrder, approveContract, rejectChangeOrder } from "@/app/actions";
import { contractHash } from "@/server/contract-hash";
import type { DraftMilestone } from "@/server/contract-types";

export const metadata: Metadata = { title: "Job" };

export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[jobId]">) {
  const { jobId } = await params;
  const { drafted } = await searchParams;
  const user = await requireUser();
  const job = await loadJob(jobId);
  if (!job) notFound();
  const party = partyOf(job, user);
  if (!party) notFound();

  const contractMs = job.milestones.filter((m) => !m.changeOrderId);
  const contractApprovals = job.approvals.filter((a) => !a.changeOrderId);
  const total = job.milestones.reduce((n, m) => n + m.amountPaise, 0);
  const released = job.milestones.flatMap((m) => m.ledger).reduce((n, l) => n + (l.type === "RELEASED" ? l.amountPaise : 0), 0);
  const js = JOB_STATUS[job.status];
  const isParty = party === "CLIENT" || party === "FREELANCER";
  const iApproved = contractApprovals.some((a) => a.userId === user.id);

  const initial: DraftMilestone[] = contractMs.map((m) => ({
    title: m.title,
    deadlineDays: m.deadlineDays,
    testCode: m.testCode,
    items: m.items.map(({ text, required, check, target, question, amountPaise }) => ({ text, required, check, target, question, amountPaise })),
  }));
  const hash = contractHash(contractMs);

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div>
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/dashboard">Jobs</Link>
          <span>/</span>
          <span>{job.title}</span>
        </nav>
        <div className="milestone-head" style={{ marginTop: 10 }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              {job.title}
            </h1>
            <div className="actions" style={{ marginTop: 10 }}>
              <span className={`status ${js.tone}`}>{js.label}</span>
              <span className="mono-xs mute">
                Client {job.client.name} · Freelancer {job.freelancer.name}
              </span>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="amount">{inr(total)}</div>
            <div className="mono-xs mute">{inr(released)} released</div>
          </div>
        </div>
        <p className="lead-sm" style={{ maxWidth: "80ch" }}>
          {job.description}
        </p>
      </div>

      {/* ---------- Contract ---------- */}
      <section aria-labelledby="contract-h" className="stack">
        <div className="row-between" style={{ alignItems: "flex-end" }}>
          <div>
            <h2 id="contract-h" className="card-title" style={{ fontSize: 26 }}>
              {job.status === "DRAFT" ? "Agree the checklist" : "Checklist locked"}
            </h2>
          </div>
          <div className="actions">
            {["CLIENT", "FREELANCER"].map((role) => {
              const a = contractApprovals.find((x) => x.role === role);
              return (
                <span key={role} className={`status ${a ? "ok" : ""}`} title={a ? `Approved ${dateTime(a.createdAt)} · hash ${a.contractHash.slice(0, 10)}` : "Not approved yet"}>
                  {role.toLowerCase()} {a ? "approved" : "pending"}
                </span>
              );
            })}
          </div>
        </div>

        {job.status === "DRAFT" ? (
          <>
            {drafted && (
              <div className="muted-box notice" role="status">
                {drafted === "template" ? "Gemini wasn't available, so this draft comes from a built-in template." : "Draft ready."} Read every item and test, change what you disagree with, then approve. Any edit clears both approvals.
              </div>
            )}
            {isParty && <ContractEditor key={hash} jobId={job.id} initial={initial} />}
            {isParty && (
              <div className="card row-between" style={{ alignItems: "center" }}>
                <span className="notice">
                  {iApproved ? "You approved this version. Waiting for the other side." : "Approve this exact version: items, amounts, deadlines and tests. Once both of you do, it locks."}
                </span>
                <ActionButton action={approveContract.bind(null, job.id, hash)} disabled={iApproved} pendingLabel="Approving…">
                  {iApproved ? "Approved" : "Approve checklist"}
                </ActionButton>
              </div>
            )}
          </>
        ) : (
          <div className="stack">
            {contractApprovals.length > 0 && (
              <div className="mono-xs mute">
                Signed:{" "}
                {contractApprovals.map((a) => `${a.user.name} (${a.role.toLowerCase()}) ${dateTime(a.createdAt)}`).join(" · ")} · version{" "}
                {contractApprovals[0].contractHash.slice(0, 12)}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ---------- Milestones ---------- */}
      <section aria-labelledby="ms-h" className="stack">
        <div>
          <h2 id="ms-h" className="card-title" style={{ fontSize: 26 }}>
            Milestones
          </h2>
        </div>
        {job.milestones.map((m) => {
          const st = MILESTONE_STATUS[m.status];
          const entry = (type: string) => m.ledger.find((l) => l.type === type)?.amountPaise ?? 0;
          return (
            <div key={m.id} className="card">
              <div className="milestone-head">
                <div>
                  <div className="mono-xs mute">
                    Milestone {m.position}
                    {m.changeOrderId ? " · from change order" : ""}
                  </div>
                  <h3 className="card-title" style={{ marginTop: 4 }}>
                    <Link href={`/jobs/${job.id}/milestones/${m.id}`}>{m.title}</Link>
                  </h3>
                  <div className="actions" style={{ marginTop: 8 }}>
                    <span className={`status ${st.tone}`}>{st.label}</span>
                    {entry("HELD") > 0 && (
                      <span className="mono-xs mute">
                        {m.status === "SETTLED" ? `${inr(entry("RELEASED"))} released · ${inr(entry("REFUNDED"))} refunded` : `${inr(entry("HELD"))} held`}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="amount">{inr(m.amountPaise)}</div>
                  <Link href={`/jobs/${job.id}/milestones/${m.id}`} className="btn btn-outline btn-sm" style={{ marginTop: 6 }}>
                    {m.status === "SETTLED" ? "See why" : "Open milestone"}
                  </Link>
                </div>
              </div>
              <div className="progress" aria-label={`Progress: ${st.label}`}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <span key={i} className={st.step >= i ? "on" : ""} />
                ))}
              </div>
              <div className="crit-list" style={{ marginTop: 14 }}>
                {m.items.map((c) => (
                  <ItemRow key={c.id} item={c} />
                ))}
              </div>
            </div>
          );
        })}
      </section>

      {/* ---------- Change orders ---------- */}
      {job.status !== "DRAFT" && (
        <section aria-labelledby="co-h" className="stack">
          <div>
            <h2 id="co-h" className="card-title" style={{ fontSize: 26 }}>
              Change requests
            </h2>
          </div>
          {party === "CLIENT" && (
            <div className="card">
              <p className="notice" style={{ marginTop: 0 }}>
                Ask for something new. If the locked checklist already covers it, nothing changes. If not, it gets its own price, checklist and payment.
              </p>
              <ChangeRequestForm jobId={job.id} />
            </div>
          )}
          {job.changeOrders.length === 0 && <p className="notice">No change requests yet.</p>}
          {job.changeOrders.map((co, i) => {
            const draft = co.draft as unknown as DraftMilestone | null;
            const approved = (role: string) => co.approvals.find((a) => a.role === role);
            const mine = co.approvals.some((a) => a.userId === user.id);
            const tone = co.status === "APPROVED" ? "ok" : co.status === "DRAFT" ? "warn" : co.status === "REJECTED" ? "bad" : "info";
            return (
              <div key={co.id} className="card">
                <div className="milestone-head">
                  <div>
                    <div className="mono-xs mute">
                      Request {job.changeOrders.length - i} · {dateTime(co.createdAt)}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 18, marginTop: 4 }}>&ldquo;{co.request}&rdquo;</div>
                    <div className="actions" style={{ marginTop: 8 }}>
                      <span className={`status ${tone}`}>{co.status.replace("_", " ").toLowerCase()}</span>
                      <span className="mono-xs">{co.verdict}</span>
                    </div>
                  </div>
                  {co.status !== "IN_SCOPE" && <div className="amount">{inr(co.amountPaise)}</div>}
                </div>
                {draft && co.status !== "IN_SCOPE" && (
                  <div className="muted-box" style={{ marginTop: 14 }}>
                    <div style={{ fontWeight: 600 }}>{co.title}</div>
                    <div className="crit-list" style={{ marginTop: 8 }}>
                      {draft.items.map((c, j) => (
                        <ItemRow key={j} item={c} />
                      ))}
                    </div>
                    <details className="disclosure" style={{ marginTop: 10 }}>
                      <summary>Drafted tests</summary>
                      <pre className="evidence" style={{ whiteSpace: "pre" , overflowX: "auto" }}>{draft.testCode}</pre>
                    </details>
                  </div>
                )}
                {co.status === "DRAFT" && isParty && (
                  <div className="row-between" style={{ marginTop: 14, alignItems: "flex-end" }}>
                    <PriceForm changeOrderId={co.id} jobId={job.id} amount={co.amountPaise} />
                    <div className="actions">
                      <span className="mono-xs mute">
                        client {approved("CLIENT") ? "✓" : "…"} · freelancer {approved("FREELANCER") ? "✓" : "…"}
                      </span>
                      <ActionButton action={rejectChangeOrder.bind(null, co.id, job.id)} className="btn btn-outline btn-sm">
                        Reject
                      </ActionButton>
                      <ActionButton action={approveChangeOrder.bind(null, co.id, job.id, draft ? contractHash([draft]) : "")} className="btn btn-sm" disabled={mine}>
                        {mine ? "Approved" : "Approve"}
                      </ActionButton>
                    </div>
                  </div>
                )}
                {co.status === "APPROVED" && co.milestone && (
                  <p className="notice" style={{ marginBottom: 0 }}>
                    Became{" "}
                    <Link href={`/jobs/${job.id}/milestones/${co.milestone.id}`}>
                      milestone {co.milestone.position}: {co.milestone.title}
                    </Link>
                    , paid for separately.
                  </p>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

function ItemRow({ item }: { item: { text: string; required: boolean; check: string; target: string; question: string; amountPaise: number } }) {
  return (
    <div className="crit">
      <span className={`kind ${item.required ? "M" : ""}`} title={item.required ? "Required" : "Optional"}>
        {item.required ? "R" : "O"}
      </span>
      <div>
        <div>{item.text}</div>
        <div className="mono-xs mute">
          {item.required ? "Required" : "Optional"} · {checkedBy(item)}
        </div>
      </div>
      <span className="mono-xs mute">{inr(item.amountPaise)}</span>
    </div>
  );
}
