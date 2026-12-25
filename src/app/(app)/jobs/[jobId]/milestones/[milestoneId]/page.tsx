import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { demoControls, partyOf, samplesFor } from "@/server/workflow";
import { githubEnabled } from "@/server/checks/github";
import { paymentsMode } from "@/lib/payments";
import { MILESTONE_STATUS, ACTION, dateTime, inr } from "@/lib/format";
import { RazorpayCheckout } from "@/components/app/RazorpayCheckout";
import { ChecksPoller } from "@/components/app/ChecksPoller";
import { SubmitForm } from "@/components/app/SubmitForm";
import { ActionButton } from "@/components/app/ActionButton";
import { ContestForm, ReviewForm } from "@/components/app/Forms";
import { DecisionTrail } from "@/components/app/DecisionTrail";
import { completePayment, retrySettlement, simulatePayment, skipWait, startPayment } from "@/app/actions";

export const metadata: Metadata = { title: "Milestone" };

export default async function MilestonePage({ params }: PageProps<"/jobs/[jobId]/milestones/[milestoneId]">) {
  const { jobId, milestoneId } = await params;
  const user = await requireUser();
  const [m, users] = await Promise.all([
    db.milestone.findUnique({
      where: { id: milestoneId },
      include: {
        job: true,
        items: { orderBy: { position: "asc" } },
        ledger: { orderBy: { createdAt: "asc" } },
        decisions: { orderBy: { createdAt: "desc" } },
        disputes: { orderBy: { createdAt: "desc" }, include: { openedBy: true, resolvedBy: true } },
        calls: { orderBy: { createdAt: "asc" } },
        submissions: { orderBy: { round: "desc" }, include: { results: { include: { evidence: true } } } },
      },
    }),
    db.user.findMany({ select: { id: true, name: true } }),
  ]);
  if (!m || m.jobId !== jobId) notFound();
  const party = partyOf(m.job, user);
  if (!party) notFound();

  const st = MILESTONE_STATUS[m.status];
  const latest = m.submissions[0] ?? null;
  const decision = m.decisions.find((d) => d.idempotencyKey) ?? m.decisions[0] ?? null;
  const nameOf = (id: string) => (id === "rules" ? "the payment rules" : (users.find((u) => u.id === id)?.name ?? "a former user"));
  const stuck = Boolean(m.settleStartedAt && !m.settledAt);
  const failed = m.items.filter((i) => latest?.results.some((r) => r.itemId === i.id && r.status === "FAIL"));
  const passedPaise = m.items.reduce((n, i) => n + (latest?.results.some((r) => r.itemId === i.id && r.status === "PASS") ? i.amountPaise : 0), 0);
  const passedCount = latest?.results.filter((r) => r.status === "PASS").length ?? 0;
  const reversed = m.ledger.filter((l) => ["reversed", "failed", "rejected", "cancelled"].includes(l.providerStatus));
  const used = new Set(m.submissions.map((s) => s.commitSha));
  const samples = samplesFor(m).filter((s) => !used.has(s.commitSha));
  const amount = inr(m.amountPaise);

  const heading: Record<string, string> = {
    DRAFT: "The checklist isn't locked yet",
    AGREED: party === "CLIENT" ? "Pay for this milestone" : "Waiting for the client to pay",
    FUNDED: party === "FREELANCER" ? "Submit your work" : "Money held. Waiting for the work",
    CHECKING: "Checking the work",
    FIX_NEEDED: party === "FREELANCER" ? "Fix what failed and submit once more" : "Waiting for one fix round",
    CLIENT_REVIEW: "Decided. 3 days to contest",
    HUMAN_REVIEW: party === "REVIEWER" ? "Decide this case" : "A reviewer is deciding",
    SETTLED: "Settled",
  };

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div>
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/dashboard">Jobs</Link>
          <span>/</span>
          <Link href={`/jobs/${jobId}`}>{m.job.title}</Link>
          <span>/</span>
          <span>Milestone {m.position}</span>
        </nav>
        <div className="milestone-head" style={{ marginTop: 10 }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              {m.title}
            </h1>
            <div className="actions" style={{ marginTop: 10 }}>
              <span className={`status ${st.tone}`}>{st.label}</span>
              {latest?.checksDoneAt && (
                <span className="mono-xs mute">
                  {passedCount} of {m.items.length} items pass
                </span>
              )}
            </div>
          </div>
          <div className="amount">{amount}</div>
        </div>
        <div className="progress" aria-label={`Progress: ${st.label}`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={st.step >= i ? "on" : ""} />
          ))}
        </div>
      </div>

      {/* ---------- What happens next ---------- */}
      <section className="card stack" aria-labelledby="next-h" style={{ gap: 14 }}>
        <h2 id="next-h" className="card-title">
          {stuck ? "The payment stopped halfway" : heading[m.status]}
        </h2>

        {stuck && (
          <>
            <p className="notice" style={{ margin: 0 }}>
              The decision is saved, but Razorpay hasn&apos;t confirmed every step. Trying again only does what&apos;s missing, so nobody is paid twice.
            </p>
            <div>
              <ActionButton action={retrySettlement.bind(null, m.id)} pendingLabel="Finishing…">
                Finish the payment
              </ActionButton>
            </div>
          </>
        )}

        {!stuck && m.status === "DRAFT" && (
          <p className="notice" style={{ margin: 0 }}>
            Both sides approve the checklist on the <Link href={`/jobs/${jobId}`}>job page</Link> first.
          </p>
        )}

        {m.status === "AGREED" && party === "CLIENT" && (
          <>
            <p className="notice" style={{ margin: 0 }}>
              ProofPay holds {amount} for this milestone only. The freelancer then has {m.deadlineDays} days. If nothing arrives, you get all of it back.
            </p>
            {paymentsMode() === "test" ? (
              <RazorpayCheckout keyId={process.env.RAZORPAY_KEY_ID!} label={`Pay ${amount}`} description={`${m.job.title}: ${m.title}`} start={startPayment.bind(null, m.id)} complete={completePayment.bind(null, m.id)} />
            ) : (
              <>
                <div>
                  <ActionButton action={simulatePayment.bind(null, m.id)} className="btn btn-accent" pendingLabel="Paying…">
                    Pay {amount} (simulated)
                  </ActionButton>
                </div>
                <span className="notice">No Razorpay test keys are set, so no payment window opens.</span>
              </>
            )}
          </>
        )}

        {!stuck && (m.status === "FUNDED" || m.status === "FIX_NEEDED") && (
          <>
            {m.status === "FIX_NEEDED" && (
              <div className="muted-box">
                <div style={{ fontWeight: 600 }}>Failed in round {latest?.round}. No money has moved.</div>
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {failed.map((i) => (
                    <li key={i.id}>
                      {i.text} ({inr(i.amountPaise)}). <span className="notice">{latest?.results.find((r) => r.itemId === i.id)?.evidence?.detail || latest?.results.find((r) => r.itemId === i.id)?.evidence?.summary}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {m.deadlineAt && (
              <p className="notice" style={{ margin: 0 }}>
                {m.status === "FUNDED" ? "Submit by" : "Resubmit by"} {dateTime(m.deadlineAt)}. {m.status === "FUNDED" ? `After that, ${amount} goes back to the client.` : "After that, the round 1 results decide."}
              </p>
            )}
            {party === "FREELANCER" && (
              <SubmitForm key={latest?.id ?? "first"} milestoneId={m.id} githubEnabled={githubEnabled()} samples={samples.map(({ key, label, outcome }) => ({ key, label, outcome }))} defaultRepo={latest?.source === "github" ? latest.repoUrl : ""} />
            )}
          </>
        )}

        {m.status === "CHECKING" && (
          <>
            <p className="notice" style={{ margin: 0 }} role="status">
              {latest?.waitingFor || "Collecting results"}. This page updates by itself.
              {latest?.runUrl && (
                <>
                  {" "}
                  <a href={latest.runUrl}>Watch the run on GitHub</a>
                </>
              )}
            </p>
            <ChecksPoller milestoneId={m.id} />
          </>
        )}

        {!stuck && m.status === "CLIENT_REVIEW" && decision && (
          <>
            <p style={{ margin: 0 }}>
              {inr(decision.releasePaise)} goes to the freelancer{decision.refundPaise ? ` and ${inr(decision.refundPaise)} back to the client` : ""}
              {m.reviewEndsAt ? ` on ${dateTime(m.reviewEndsAt)}` : ""}, unless someone contests it first.
            </p>
            {party !== "REVIEWER" && (
              <details className="disclosure">
                <summary>Contest this decision</summary>
                <div style={{ marginTop: 12 }}>
                  <ContestForm milestoneId={m.id} />
                </div>
              </details>
            )}
          </>
        )}

        {!stuck && m.status === "HUMAN_REVIEW" && (
          <>
            {m.disputes
              .filter((d) => d.status === "OPEN")
              .map((d) => (
                <div key={d.id} className="muted-box">
                  <div className="mono-xs mute">
                    {d.openedBy ? `Contested by ${d.openedBy.name}` : "Sent here by the payment rules"} · {dateTime(d.createdAt)}
                  </div>
                  <div style={{ marginTop: 4 }}>{d.reason}</div>
                </div>
              ))}
            {party === "REVIEWER" ? (
              <ReviewForm milestoneId={m.id} heldPaise={m.amountPaise} suggestedPaise={passedPaise} />
            ) : (
              <p className="notice" style={{ margin: 0 }}>
                {amount} stays held until then. You&apos;ll see the reviewer&apos;s written reason here.
              </p>
            )}
          </>
        )}

        {m.status === "SETTLED" && decision && (
          <p className="notice" style={{ margin: 0 }}>
            {inr(decision.releasePaise)} was released to the freelancer and {inr(decision.refundPaise)} refunded to the client. This can&apos;t happen twice.
          </p>
        )}
        {reversed.map((l) => (
          <p key={l.id} role="alert" className="error" style={{ margin: 0 }}>
            Razorpay reports {l.razorpayId} ({inr(l.amountPaise)}) as {l.providerStatus}. That money did not arrive, so handle it in the Razorpay dashboard.
          </p>
        ))}

        {!stuck && demoControls() && ["FUNDED", "FIX_NEEDED", "CLIENT_REVIEW"].includes(m.status) && (
          <div className="muted-box row-between" style={{ alignItems: "center" }}>
            <span className="notice">Demo: {m.status === "CLIENT_REVIEW" ? "skip the 3-day wait." : "pretend the deadline has passed."}</span>
            <ActionButton action={skipWait.bind(null, m.id)} className="btn btn-outline btn-sm" pendingLabel="Skipping…">
              {m.status === "CLIENT_REVIEW" ? "Skip the wait" : "Pass the deadline"}
            </ActionButton>
          </div>
        )}
      </section>

      {/* ---------- Decision page ---------- */}
      <section aria-labelledby="trail-h" className="stack">
        <h2 id="trail-h" className="card-title" style={{ fontSize: 26 }}>
          {m.status === "SETTLED" ? "Why the money went where it went" : "Checklist and evidence"}
        </h2>
        <DecisionTrail milestone={m} submission={latest} decision={decision} ledger={m.ledger} deciderName={decision ? nameOf(decision.decidedBy) : ""} />

        {m.submissions.length > 0 && (
          <details className="card disclosure">
            <summary>Submissions ({m.submissions.length})</summary>
            <ul style={{ margin: "12px 0 0", paddingLeft: 18 }}>
              {m.submissions.map((s) => (
                <li key={s.id} className="notice" style={{ overflowWrap: "anywhere" }}>
                  Round {s.round} · {dateTime(s.createdAt)} · {s.source === "sample" ? "demo sample" : <a href={`${s.repoUrl}/commit/${s.commitSha}`}>{s.repoUrl.replace("https://github.com/", "")}</a>} · <code>{s.commitSha.slice(0, 12)}</code>
                  {s.results.length > 0 && ` · ${s.results.filter((r) => r.status === "PASS").length} of ${m.items.length} pass`}
                  {s.note && ` · “${s.note}”`}
                </li>
              ))}
            </ul>
          </details>
        )}

        {m.decisions.length > 1 && (
          <details className="card disclosure">
            <summary>All decisions ({m.decisions.length})</summary>
            <ul style={{ margin: "12px 0 0", paddingLeft: 18 }}>
              {m.decisions.map((d) => (
                <li key={d.id} className="notice">
                  {dateTime(d.createdAt)} · {ACTION[d.action].label} by {nameOf(d.decidedBy)}: {d.reason}
                </li>
              ))}
            </ul>
          </details>
        )}

        {m.calls.length > 0 && (
          <details className="card disclosure">
            <summary>Razorpay calls ({m.calls.length})</summary>
            <div className="table-scroll" style={{ marginTop: 12 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Call</th>
                    <th>Result</th>
                    <th>IDs</th>
                  </tr>
                </thead>
                <tbody>
                  {m.calls.map((c) => (
                    <tr key={c.id}>
                      <td className="mono-xs">{dateTime(c.createdAt)}</td>
                      <td className="mono-xs" style={{ overflowWrap: "anywhere" }}>
                        {c.method} {c.path}
                        {c.idempotencyKey && <div className="mute">idempotency key {c.idempotencyKey}</div>}
                      </td>
                      <td className="mono-xs">
                        {c.mode === "simulated" ? "simulated" : <span className={c.ok ? "" : "bad-text"}>{c.httpStatus || "no answer"}</span>} {c.status ?? ""}
                        {c.error && <div className="bad-text">{c.error}</div>}
                      </td>
                      <td className="mono-xs" style={{ overflowWrap: "anywhere" }}>
                        {Object.values(c.ids as Record<string, string>).join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
