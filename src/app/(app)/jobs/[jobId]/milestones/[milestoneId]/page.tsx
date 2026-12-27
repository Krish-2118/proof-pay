import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { partyOf, samplesFor } from "@/server/workflow";
import { approvedItems, claimOptions, loadReview, needSuggestion, reviewState } from "@/server/claims";
import { demoControls } from "@/server/deadlines";
import { githubEnabled } from "@/server/checks/github";
import { paymentsMode } from "@/lib/payments";
import { MILESTONE_STATUS, ACTION, dateTime, inr } from "@/lib/format";
import { RazorpayCheckout } from "@/components/app/RazorpayCheckout";
import { ChecksPoller } from "@/components/app/ChecksPoller";
import { SubmitForm } from "@/components/app/SubmitForm";
import { ActionButton } from "@/components/app/ActionButton";
import { ClaimForm, ReplyForm, ReviewForm } from "@/components/app/ClaimForms";
import { ClaimList, SuggestionList } from "@/components/app/ClaimList";
import { ProgressBoard } from "@/components/app/ProgressBoard";
import { suggestedPay } from "@/lib/claims";
import { reviewerEnabled } from "@/lib/reviewer";
import { DecisionTrail } from "@/components/app/DecisionTrail";
import { Reports } from "@/components/app/Reports";
import { askForSuggestions, completePayment, retrySettlement, simulatePayment, skipWait, startPayment } from "@/app/actions";

/** Without the image itself: the page only needs the link. */
const SHOT = { select: { id: true, itemId: true, width: true } };

export const metadata: Metadata = { title: "Milestone" };

export default async function MilestonePage({ params }: PageProps<"/jobs/[jobId]/milestones/[milestoneId]">) {
  const { jobId, milestoneId } = await params;
  const user = await requireUser();
  const [m, users] = await Promise.all([
    db.milestone.findUnique({
      where: { id: milestoneId },
      include: {
        job: true,
        items: { orderBy: { position: "asc" }, include: { updates: { orderBy: { createdAt: "desc" }, include: { screenshots: SHOT, feedback: { orderBy: { createdAt: "asc" }, include: { user: true } } } } } },
        ledger: { orderBy: { createdAt: "asc" } },
        decisions: { orderBy: { createdAt: "desc" } },
        calls: { orderBy: { createdAt: "asc" } },
        submissions: { orderBy: { round: "desc" }, include: { screenshots: SHOT, results: { include: { evidence: true } } } },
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
  const passedCount = latest?.results.filter((r) => r.status === "PASS").length ?? 0;
  const reversed = m.ledger.filter((l) => ["reversed", "failed", "rejected", "cancelled"].includes(l.providerStatus));
  const used = new Set(m.submissions.map((s) => s.commitSha));
  const samples = samplesFor(m).filter((s) => !used.has(s.commitSha));
  const amount = inr(m.amountPaise);

  // Claims and the review.
  const review = await loadReview(m.id);
  const rs = reviewState(review);
  const underReview = m.status === "CLIENT_REVIEW" || m.status === "HUMAN_REVIEW";
  const approved = underReview ? await approvedItems(m.id) : new Set<string>();
  const claim = underReview && party !== "REVIEWER" ? claimOptions(review, party, approved) : null;
  const claimItems = m.items
    .filter((i) => claim?.itemIds.includes(i.id))
    .map((i) => {
      const status = rs.items.find((x) => x.id === i.id)?.status;
      const good = i.updates.find((u) => u.feedback.some((f) => f.kind === "LOOKS_GOOD"));
      return {
        id: i.id,
        text: i.text,
        amountPaise: i.amountPaise,
        result: status === "PASS" ? "Passed, so it is paid" : status === "FAIL" ? "Failed" : "The checks couldn't tell",
        approved: party === "CLIENT" && good ? `You said an earlier version${good.commitSha ? ` (${good.commitSha.slice(0, 7)})` : ""} looked good. Say what changed since.` : "",
      };
    });
  const locked = party === "CLIENT" ? m.items.filter((i) => approved.has(i.id)) : [];
  const toAnswer = party === "REVIEWER" ? undefined : rs.claims.find((d) => d.openedById !== user.id && !d.repliedAt);
  const showProgress = m.items.some((i) => i.updates.length) || ["FUNDED", "FIX_NEEDED"].includes(m.status);
  const wantsSuggestions = needSuggestion(review).length > 0;

  const heading: Record<string, string> = {
    DRAFT: "The checklist isn't locked yet",
    AGREED: party === "CLIENT" ? "Pay for this milestone" : "Waiting for the client to pay",
    FUNDED: party === "FREELANCER" ? "Submit your work" : "Money held. Waiting for the work",
    CHECKING: "Checking the work",
    FIX_NEEDED: party === "FREELANCER" ? "Fix what failed and submit once more" : "Waiting for one fix round",
    CLIENT_REVIEW: "Decided. 3 days to contest",
    HUMAN_REVIEW: !rs.ready ? "Under review. Both sides can be heard" : party === "REVIEWER" ? "Decide this case" : "A reviewer is deciding",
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
                      {i.text} ({inr(i.amountPaise)}). <span className="notice">{(latest?.results.find((r) => r.itemId === i.id)?.evidence?.detail || latest?.results.find((r) => r.itemId === i.id)?.evidence?.summary)?.replaceAll("\n", "; ")}</span>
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
                <div className="stack" style={{ marginTop: 12 }}>
                  {claim && !claim.why ? <ClaimForm milestoneId={m.id} items={claimItems} /> : <p className="notice">{claim?.why}</p>}
                  {locked.length > 0 && <p className="notice">Not listed, because you marked them as good at this exact version: {locked.map((i) => i.text).join(", ")}.</p>}
                </div>
              </details>
            )}
          </>
        )}

        {!stuck && m.status === "HUMAN_REVIEW" && (
          <>
            <ClaimList disputes={review.disputes.filter((d) => d.status === "OPEN")} items={m.items} />
            {!rs.ready && m.replyUntil && (
              <p className="notice" style={{ margin: 0 }}>
                Each side can claim once and reply until {dateTime(m.replyUntil)}. The reviewer decides after that, or as soon as every claim has a reply.
              </p>
            )}
            {toAnswer && !rs.ready && (
              <div className="stack" style={{ gap: 10 }}>
                <h3 className="card-title" style={{ fontSize: 17 }}>
                  Reply to {toAnswer.openedBy?.name}
                </h3>
                <ReplyForm milestoneId={m.id} disputeId={toAnswer.id} serious={toAnswer.serious} items={toAnswer.items.map((c) => ({ itemId: c.itemId, text: m.items.find((i) => i.id === c.itemId)?.text ?? "" }))} />
              </div>
            )}
            {claim && !claim.why && !rs.ready && (
              <details className="disclosure">
                <summary>{rs.base ? "Make your own claim" : "Tell the reviewer your side"}</summary>
                <div style={{ marginTop: 12 }}>
                  <ClaimForm milestoneId={m.id} items={claimItems} />
                </div>
              </details>
            )}
            {rs.ready && <SuggestionList items={review.items} />}
            {party === "REVIEWER" && rs.ready && (
              <>
                {wantsSuggestions && reviewerEnabled() && (
                  <div>
                    <ActionButton action={askForSuggestions.bind(null, m.id)} className="btn btn-outline btn-sm" pendingLabel="Asking Gemini…">
                      Ask Gemini for a suggestion
                    </ActionButton>
                  </div>
                )}
                <ReviewForm
                  key={review.items.map((i) => i.suggestion?.verdict).join()}
                  milestoneId={m.id}
                  rows={rs.items.map((i) => ({ id: i.id, text: i.text ?? "", amountPaise: i.amountPaise, open: rs.scope.open.includes(i.id), pays: rs.scope.pays[i.id], suggested: suggestedPay(review.items.find((x) => x.id === i.id)?.suggestion?.verdict ?? "", i.amountPaise) }))}
                />
              </>
            )}
            <p className="notice" style={{ margin: 0 }}>
              {amount} stays held until this is decided.{" "}
              {m.reviewDueAt && rs.original && !rs.claims.some((d) => d.serious)
                ? `If the reviewer hasn't decided by ${dateTime(m.reviewDueAt)}, the original result stands: ${inr(rs.original.releasePaise)} to the freelancer and ${inr(rs.original.refundPaise)} to the client.`
                : "Only a person can settle this one."}
            </p>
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

        {!stuck && demoControls() && (["FUNDED", "FIX_NEEDED", "CLIENT_REVIEW"].includes(m.status) || (m.status === "HUMAN_REVIEW" && (!rs.ready || (rs.original && !rs.claims.some((d) => d.serious))))) && (
          <div className="muted-box row-between" style={{ alignItems: "center" }}>
            <span className="notice">Demo: {m.status === "CLIENT_REVIEW" ? "skip the 3-day wait." : m.status !== "HUMAN_REVIEW" ? "pretend the deadline has passed." : rs.ready ? "pretend the reviewer missed the deadline." : "pretend the time to reply is over."}</span>
            <ActionButton action={skipWait.bind(null, m.id)} className="btn btn-outline btn-sm" pendingLabel="Skipping…">
              {m.status === "CLIENT_REVIEW" || (m.status === "HUMAN_REVIEW" && !rs.ready) ? "Skip the wait" : "Pass the deadline"}
            </ActionButton>
          </div>
        )}
      </section>

      {showProgress && (
        <ProgressBoard milestoneId={m.id} jobId={jobId} items={m.items} side={party} canShare={!stuck && ["FUNDED", "FIX_NEEDED"].includes(m.status)} canRespond={!stuck && ["FUNDED", "FIX_NEEDED", "CHECKING"].includes(m.status)} defaultRepo={latest?.source === "github" ? latest.repoUrl : ""} />
      )}

      {/* ---------- Decision page ---------- */}
      <section aria-labelledby="trail-h" className="stack">
        <h2 id="trail-h" className="card-title" style={{ fontSize: 26 }}>
          {m.status === "SETTLED" ? "Why the money went where it went" : "Checklist and evidence"}
        </h2>
        <DecisionTrail milestone={m} submission={latest} decision={decision} ledger={m.ledger} deciderName={decision ? nameOf(decision.decidedBy) : ""} />

        <Reports saved={latest?.reports} />

        {m.status === "SETTLED" && rs.claims.length > 0 && (
          <details className="card disclosure">
            <summary>Claims ({rs.claims.length})</summary>
            <div className="stack" style={{ marginTop: 12 }}>
              <ClaimList disputes={rs.claims} items={m.items} />
              <SuggestionList items={review.items} />
            </div>
          </details>
        )}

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
