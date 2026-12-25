import "server-only";
import { db } from "./db";
import type { SessionUser } from "./auth";
import type { MilestoneStatus, Prisma, Submission } from "@/generated/prisma/client";
import { decide, type Decision as Verdict } from "@/lib/decide";
import { inr } from "@/lib/format";
import * as payments from "@/lib/payments";
import { RetryLater, answerQuestion, draftChecklist, scopeCheck } from "@/lib/reviewer";
import { SignableMilestoneSchema, milestoneTotal, scaleToTotal, targetFiles, type DraftMilestone } from "./contract-types";
import { contractHash } from "./contract-hash";
import * as github from "./checks/github";
import { runSample } from "./checks/sample-runner";
import type { TestRun } from "./checks/types";
import { COFFEE_TESTS, SAMPLES } from "./demo/coffee-shop";

/**
 * Moves a milestone through its states:
 *
 *   DRAFT > AGREED > FUNDED > CHECKING > FIX_NEEDED | CLIENT_REVIEW | HUMAN_REVIEW > SETTLED
 *
 * lib/decide.ts decides, lib/payments.ts moves money, and this file connects
 * them. Every state change is a conditional update ("only if it's still in the
 * state I expect"), so two requests at once can't both win.
 */

export class WorkflowError extends Error {}
function fail(message: string): never {
  throw new WorkflowError(message);
}

const DAY = 86_400_000;
export const REVIEW_DAYS = 3;
export const MAX_ROUNDS = 2;
/** After this long, missing results count as unsure and a person decides. */
const CHECKS_GIVE_UP_MS = 30 * 60_000;
const LEASE_MS = 60_000;
/** Longer than the lease: files, a run and several Gemini answers can all be slow. */
const COLLECT_LEASE_MS = 5 * 60_000;

/* ---------------- Permissions ---------------- */

type Party = "CLIENT" | "FREELANCER" | "REVIEWER";

export function partyOf(job: { clientId: string; freelancerId: string }, user: SessionUser): Party | null {
  if (user.id === job.clientId) return "CLIENT";
  if (user.id === job.freelancerId) return "FREELANCER";
  return user.role === "REVIEWER" ? "REVIEWER" : null;
}

function assertParty(job: { clientId: string; freelancerId: string }, user: SessionUser, allowed: Party[]) {
  const party = partyOf(job, user);
  if (!party || !allowed.includes(party)) fail("You are not allowed to do that here");
  return party;
}

async function jobFor(jobId: string, user: SessionUser, allowed: Party[]) {
  const job = (await db.job.findUnique({ where: { id: jobId } })) ?? fail("Job not found");
  return { job, party: assertParty(job, user, allowed) };
}

async function milestoneFor(milestoneId: string, user: SessionUser, allowed: Party[]) {
  const milestone = (await db.milestone.findUnique({ where: { id: milestoneId }, include: { job: true } })) ?? fail("Milestone not found");
  return { milestone, party: assertParty(milestone.job, user, allowed) };
}

/* ---------------- 1. Agree ---------------- */

const milestoneData = (m: DraftMilestone, position: number) =>
  ({
    position,
    title: m.title,
    deadlineDays: m.deadlineDays,
    testCode: m.testCode,
    amountPaise: milestoneTotal(m),
    items: { create: m.items.map((it, i) => ({ ...it, question: it.check === "AI" ? it.question : "", position: i + 1 })) },
  }) satisfies Prisma.MilestoneCreateWithoutJobInput;

export async function createJob(user: SessionUser, input: { title: string; description: string; budgetPaise: number; milestoneCount: number; freelancerId: string }) {
  if (user.role !== "CLIENT") fail("Only a client can post a job");
  const freelancer = (await db.user.findFirst({ where: { id: input.freelancerId, role: "FREELANCER" } })) ?? fail("Pick a freelancer");
  const { source, milestones } = await draftChecklist(input);
  const job = await db.job.create({
    data: { title: input.title, description: input.description, clientId: user.id, freelancerId: freelancer.id, milestones: { create: milestones.map((m, i) => milestoneData(m, i + 1)) } },
  });
  return { jobId: job.id, source };
}

/** Locks the job row, so an edit and an approval can't pass each other. */
async function lockJob(tx: Prisma.TransactionClient, jobId: string) {
  await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${jobId} FOR UPDATE`;
  return tx.job.findUniqueOrThrow({ where: { id: jobId } });
}

const contractMilestones = (tx: Prisma.TransactionClient, jobId: string) =>
  tx.milestone.findMany({ where: { jobId, changeOrderId: null }, orderBy: { position: "asc" }, include: { items: { orderBy: { position: "asc" } } } });

export async function saveContract(user: SessionUser, jobId: string, milestones: DraftMilestone[]) {
  await jobFor(jobId, user, ["CLIENT", "FREELANCER"]);
  await db.$transaction(async (tx) => {
    const job = await lockJob(tx, jobId);
    if (job.status !== "DRAFT") fail("The checklist is locked. Ask for a change instead.");
    await tx.milestone.deleteMany({ where: { jobId } });
    for (const [i, m] of milestones.entries()) await tx.milestone.create({ data: { jobId, ...milestoneData(m, i + 1) } });
    // Any edit clears both approvals.
    await tx.approval.deleteMany({ where: { jobId, changeOrderId: null } });
  });
}

/** `seenHash` is the version on the approver's screen, so nobody signs an edit they haven't read. */
export async function approveContract(user: SessionUser, jobId: string, seenHash: string) {
  const { party } = await jobFor(jobId, user, ["CLIENT", "FREELANCER"]);
  await db.$transaction(async (tx) => {
    const job = await lockJob(tx, jobId);
    if (job.status !== "DRAFT") fail("This checklist is already locked");
    const milestones = await contractMilestones(tx, jobId);
    const hash = contractHash(milestones);
    if (hash !== seenHash) fail("The checklist changed since you opened it. Reload and read the new version.");
    for (const m of milestones) {
      const check = SignableMilestoneSchema.safeParse(m);
      if (!check.success) fail(`"${m.title}" can't be signed yet: ${check.error.issues[0].message}`);
    }
    await tx.approval.deleteMany({ where: { jobId, changeOrderId: null, userId: user.id } });
    await tx.approval.create({ data: { jobId, userId: user.id, role: party as "CLIENT" | "FREELANCER", contractHash: hash } });
    const roles = new Set((await tx.approval.findMany({ where: { jobId, changeOrderId: null, contractHash: hash } })).map((a) => a.role));
    if (roles.has("CLIENT") && roles.has("FREELANCER")) {
      await tx.job.update({ where: { id: jobId }, data: { status: "AGREED" } });
      await tx.milestone.updateMany({ where: { jobId, status: "DRAFT" }, data: { status: "AGREED" } });
    }
  });
}

/* ---------------- 2. Hold ---------------- */

export async function startPayment(user: SessionUser, milestoneId: string) {
  const { milestone } = await milestoneFor(milestoneId, user, ["CLIENT"]);
  if (milestone.status !== "AGREED") fail("This milestone isn't waiting for a payment");
  const mode = payments.paymentsMode();
  const existing = await db.payment.findUnique({ where: { milestoneId } });
  if (existing?.mode === mode) return { orderId: existing.razorpayOrderId, amountPaise: existing.amountPaise, mode };

  const order = await payments.createOrder({ milestoneId, amountPaise: milestone.amountPaise, receipt: milestoneId });
  const data = { mode, amountPaise: milestone.amountPaise, razorpayOrderId: order.id };
  if (existing) {
    // Keys were added after a simulated order was made. An unpaid order can be replaced.
    await db.payment.updateMany({ where: { id: existing.id, status: "CREATED" }, data });
  } else {
    await db.payment.createMany({ data: [{ milestoneId, ...data }], skipDuplicates: true });
  }
  const row = await db.payment.findUniqueOrThrow({ where: { milestoneId } });
  return { orderId: row.razorpayOrderId, amountPaise: row.amountPaise, mode };
}

/**
 * Records a captured payment: payment, milestone and HELD ledger entry change
 * together or not at all. The browser callback and the webhook both end up
 * here, in any order. Only the first one does anything.
 */
async function recordHeld(tx: Prisma.TransactionClient, p: { orderId: string; paymentId: string; mode: payments.Mode }) {
  const won = await tx.payment.updateMany({ where: { razorpayOrderId: p.orderId, status: "CREATED" }, data: { status: "CAPTURED", razorpayPaymentId: p.paymentId } });
  if (won.count !== 1) return false;
  const pay = await tx.payment.findUniqueOrThrow({ where: { razorpayOrderId: p.orderId }, include: { milestone: true } });
  const moved = await tx.milestone.updateMany({
    where: { id: pay.milestoneId, status: "AGREED" },
    data: { status: "FUNDED", deadlineAt: new Date(Date.now() + pay.milestone.deadlineDays * DAY) },
  });
  if (moved.count !== 1) throw new WorkflowError("This milestone isn't waiting for a payment");
  await tx.ledgerEntry.create({ data: { milestoneId: pay.milestoneId, type: "HELD", amountPaise: pay.amountPaise, razorpayId: p.paymentId, mode: p.mode, providerStatus: "captured" } });
  return true;
}

export async function completePayment(user: SessionUser, milestoneId: string, r: { orderId: string; paymentId: string; signature: string }) {
  await milestoneFor(milestoneId, user, ["CLIENT"]);
  const pay = await db.payment.findUnique({ where: { milestoneId } });
  if (!pay || pay.razorpayOrderId !== r.orderId) fail("Unknown order for this milestone");
  if (!payments.verifyPaymentSignature(r.orderId, r.paymentId, r.signature)) fail("The payment signature is wrong, so nothing was recorded");
  if (pay.status === "CAPTURED") return; // The webhook got here first.
  await payments.confirmPayment({ milestoneId, orderId: r.orderId, paymentId: r.paymentId, amountPaise: pay.amountPaise });
  await db.$transaction((tx) => recordHeld(tx, { orderId: r.orderId, paymentId: r.paymentId, mode: "test" }));
}

/** Only works when no Razorpay keys are set. payments.ts refuses otherwise. */
export async function completeSimulatedPayment(user: SessionUser, milestoneId: string) {
  const { orderId } = await startPayment(user, milestoneId);
  const p = await payments.simulatePayment({ milestoneId });
  await db.$transaction((tx) => recordHeld(tx, { orderId, paymentId: p.id, mode: "simulated" }));
}

const WebhookEntities = (payload: unknown) => {
  const p = payload as { payment?: { entity?: Record<string, unknown> }; refund?: { entity?: Record<string, unknown> }; payout?: { entity?: Record<string, unknown> } } | undefined;
  return { payment: p?.payment?.entity, movement: p?.refund?.entity ?? p?.payout?.entity };
};

/**
 * Handles one verified webhook. The event ID is saved in the same transaction
 * as its effect: a repeat does nothing, and a crash lets Razorpay deliver it again.
 */
export async function handleWebhook(eventId: string, event: { event: string; payload?: unknown }): Promise<"handled" | "duplicate" | "ignored"> {
  return db.$transaction(async (tx) => {
    const first = await tx.webhookEvent.createMany({ data: [{ id: eventId, type: event.event.slice(0, 100) }], skipDuplicates: true });
    if (first.count === 0) return "duplicate";
    const { payment, movement } = WebhookEntities(event.payload);

    if (event.event === "payment.captured" && typeof payment?.order_id === "string" && typeof payment.id === "string") {
      const row = await tx.payment.findUnique({ where: { razorpayOrderId: payment.order_id } });
      if (!row || row.amountPaise !== payment.amount || payment.currency !== "INR") return "ignored";
      return (await recordHeld(tx, { orderId: payment.order_id, paymentId: payment.id, mode: "test" })) ? "handled" : "ignored";
    }
    if (/^(refund|payout)\./.test(event.event) && typeof movement?.id === "string" && typeof movement.status === "string") {
      // Webhooks can arrive out of order, so a finished status is never overwritten by an earlier one.
      const final = ["processed", "reversed", "failed", "rejected", "cancelled"];
      const n = await tx.ledgerEntry.updateMany({
        where: { razorpayId: movement.id, ...(final.includes(movement.status) ? {} : { providerStatus: { notIn: final } }) },
        data: { providerStatus: movement.status },
      });
      return n.count ? "handled" : "ignored";
    }
    return "ignored";
  });
}

/* ---------------- 3. Submit ---------------- */

export type SubmitInput = { kind: "github"; repoUrl: string; commit: string; note: string } | { kind: "sample"; key: string; note: string };

/** Bundled samples only fit the checklist they were written for. */
export const samplesFor = (m: { testCode: string }) => (m.testCode === COFFEE_TESTS ? SAMPLES : []);

export async function submitWork(user: SessionUser, milestoneId: string, input: SubmitInput) {
  const { milestone } = await milestoneFor(milestoneId, user, ["FREELANCER"]);
  if (milestone.status !== "FUNDED" && milestone.status !== "FIX_NEEDED") fail("You can submit once the money is held and nothing is being checked");

  let source: { source: string; repoUrl: string; commitSha: string };
  let repo = "";
  if (input.kind === "sample") {
    const s = samplesFor(milestone).find((x) => x.key === input.key) ?? fail("Unknown sample");
    source = { source: "sample", repoUrl: `sample:${s.key}`, commitSha: s.commitSha };
  } else {
    if (!github.githubEnabled()) fail("GitHub checks aren't set up on this server. Set GITHUB_CHECKS_REPO and GITHUB_CHECKS_TOKEN, or use a sample.");
    repo = github.parseRepoUrl(input.repoUrl) ?? fail("Enter a public repo link such as https://github.com/you/project");
    source = { source: "github", repoUrl: `https://github.com/${repo}`, commitSha: await github.resolveCommit(repo, input.commit.trim() || "HEAD") };
  }

  const from = milestone.status;
  const submission = await db.$transaction(async (tx) => {
    const claimed = await tx.milestone.updateMany({ where: { id: milestoneId, status: from, settleStartedAt: null, deadlineAt: { gt: new Date() } }, data: { status: "CHECKING" } });
    if (claimed.count !== 1) fail("The deadline has passed, or another submission is already being checked");
    const previous = await tx.submission.findMany({ where: { milestoneId } });
    if (previous.length >= MAX_ROUNDS) fail("Both rounds are used");
    if (previous.some((p) => p.commitSha === source.commitSha)) fail("That's the same commit as last time. Submit a new one.");
    return tx.submission.create({ data: { milestoneId, freelancerId: user.id, round: previous.length + 1, note: input.note, ...source } });
  });

  if (submission.source === "github") {
    try {
      const needsTests = await db.checklistItem.count({ where: { milestoneId, check: "TEST" } });
      if (needsTests) await db.submission.update({ where: { id: submission.id }, data: await github.startRun({ submissionId: submission.id, repo, commit: submission.commitSha, testCode: milestone.testCode }) });
    } catch (e) {
      // Nothing ran, so this doesn't use up a round.
      await db.$transaction([db.submission.delete({ where: { id: submission.id } }), db.milestone.updateMany({ where: { id: milestoneId, status: "CHECKING" }, data: { status: from } })]);
      throw e;
    }
  }
  await collectChecks(submission.id);
  return { submissionId: submission.id };
}

/* ---------------- 4. Check ---------------- */

type ItemResult = { itemId: string; status: "PASS" | "FAIL" | "UNSURE"; suggestion?: string; evidence?: { kind: string; summary: string; detail?: string; location?: string } };

async function getTestRun(s: Submission, testCode: string): Promise<TestRun | "running" | null> {
  if (s.testRun) return s.testRun as unknown as TestRun;
  let run: TestRun | "running" | null;
  if (s.source === "sample") {
    run = await runSample(s.repoUrl.replace("sample:", ""), testCode).catch((e) => {
      console.error("[checks] sample run failed", e);
      return null;
    });
  } else {
    run = s.runId ? await github.fetchRun(s.runId) : null;
  }
  if (run && run !== "running") await db.submission.update({ where: { id: s.id }, data: { testRun: run as unknown as Prisma.InputJsonValue } });
  return run;
}

function testResult(item: { id: string; target: string }, run: TestRun | null): ItemResult {
  const r = run?.results.find((x) => x.name === item.target);
  if (r?.passed) return { itemId: item.id, status: "PASS", evidence: { kind: "test_output", summary: `${item.target} passed in ${r.ms} ms` } };
  if (r) return { itemId: item.id, status: "FAIL", evidence: { kind: "test_output", summary: `${item.target} failed`, detail: r.error ?? "", location: r.location ?? "" } };
  if (run?.loadError) return { itemId: item.id, status: "FAIL", evidence: { kind: "test_output", summary: "The project didn't load, so this test couldn't run", detail: run.loadError } };
  return { itemId: item.id, status: "UNSURE", evidence: { kind: "test_output", summary: run ? `${item.target} is missing from the results` : "The checks finished without usable results" } };
}

async function aiResult(s: Submission, item: { id: string; question: string; target: string }): Promise<ItemResult> {
  const wanted = targetFiles(item.target);
  let files: Record<string, string>;
  if (s.source === "sample") {
    const all = SAMPLES.find((x) => x.commitSha === s.commitSha)?.files ?? {};
    files = Object.fromEntries(wanted.filter((f) => Object.hasOwn(all, f)).map((f) => [f, all[f]]));
  } else {
    files = await github.fetchFiles(s.repoUrl.replace("https://github.com/", ""), s.commitSha, wanted);
  }
  // Whether a file exists is a fact, so Gemini isn't asked.
  if (Object.keys(files).length === 0) return { itemId: item.id, status: "FAIL", evidence: { kind: "file_check", summary: `${wanted.join(", ")} isn't in the submission` } };
  const a = await answerQuestion(item, s.commitSha, files);
  return {
    itemId: item.id,
    status: a.status,
    suggestion: a.suggestion,
    evidence: { kind: "ai_quote", summary: a.explanation || `Answered "${a.status.toLowerCase()}"`, detail: a.quote, location: a.file && a.line > 0 ? `${a.file}:${a.line}` : "" },
  };
}

/**
 * Collects results for a submission and, once everything is in, decides. Safe
 * to call as often as you like: pages poll it, and so does the deadline job.
 */
export async function collectChecks(submissionId: string, now = new Date()): Promise<"done" | "waiting"> {
  const leased = await db.submission.updateMany({
    where: { id: submissionId, milestone: { status: "CHECKING" }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + COLLECT_LEASE_MS) },
  });
  const s = await db.submission.findUniqueOrThrow({ where: { id: submissionId }, include: { milestone: { include: { items: { orderBy: { position: "asc" } } } } } });
  if (leased.count !== 1) return s.milestone.status === "CHECKING" ? "waiting" : "done";

  const wait = async (waitingFor: string, retryMs = 0) => {
    await db.submission.update({ where: { id: s.id }, data: { waitingFor, leaseUntil: retryMs ? new Date(Date.now() + retryMs) : null } });
    return "waiting" as const;
  };
  const giveUp = now.getTime() - s.createdAt.getTime() > CHECKS_GIVE_UP_MS;

  try {
    if (!s.checksDoneAt) {
      const { items } = s.milestone;
      let run: TestRun | null = null;
      if (items.some((i) => i.check === "TEST")) {
        try {
          const r = await getTestRun(s, s.milestone.testCode);
          if (r === "running" && !giveUp) return await wait("GitHub Actions is running the tests");
          run = r === "running" ? null : r;
        } catch (e) {
          if (!(e instanceof github.GithubError)) throw e;
          if (!giveUp) return await wait(e.message, LEASE_MS);
        }
      }

      const earlier = await db.checkResult.findMany({ where: { submission: { milestoneId: s.milestoneId, round: { lt: s.round } }, status: "PASS" }, include: { evidence: true } });
      const results: ItemResult[] = [];
      for (const item of items) {
        if (item.check === "TEST") {
          results.push(testResult(item, run)); // Tests rerun in full every round.
          continue;
        }
        const passed = earlier.find((r) => r.itemId === item.id);
        if (passed) {
          // Passed stays passed: Gemini isn't asked again in round 2.
          results.push({ itemId: item.id, status: "PASS", evidence: { kind: "ai_quote", summary: `Passed in round 1. ${passed.evidence?.summary ?? ""}`.trim(), detail: passed.evidence?.detail, location: passed.evidence?.location } });
          continue;
        }
        try {
          results.push(await aiResult(s, item));
        } catch (e) {
          if (!(e instanceof RetryLater || e instanceof github.GithubError)) console.error("[checks] question failed", e);
          if (!giveUp) return await wait(e instanceof RetryLater ? "Gemini is busy. Asking again shortly" : "The question couldn't be asked yet. Trying again shortly", LEASE_MS);
          results.push({ itemId: item.id, status: "UNSURE", evidence: { kind: "ai_quote", summary: "Gemini didn't answer in time, so a person has to" } });
        }
      }
      await db.$transaction(async (tx) => {
        for (const r of results) {
          await tx.checkResult.create({ data: { submissionId: s.id, itemId: r.itemId, status: r.status, suggestion: r.suggestion ?? "", evidence: r.evidence ? { create: r.evidence } : undefined } });
        }
        await tx.submission.update({ where: { id: s.id }, data: { checksDoneAt: new Date(), waitingFor: "" } });
      });
    }
    await decideMilestone(s.milestoneId, { from: "CHECKING", now });
    return "done";
  } catch (e) {
    await wait("Something went wrong while checking. Trying again shortly", LEASE_MS);
    throw e;
  }
}

/* ---------------- 5. Decide ---------------- */

/** Gathers the facts, asks decide(), saves the Decision and moves the milestone. */
async function decideMilestone(milestoneId: string, p: { from: MilestoneStatus; now?: Date; contested?: { by: SessionUser; reason: string } }) {
  const now = p.now ?? new Date();
  const m = await db.milestone.findUniqueOrThrow({ where: { id: milestoneId }, include: { items: { orderBy: { position: "asc" } }, submissions: { orderBy: { round: "desc" }, take: 1, include: { results: { include: { evidence: true } } } } } });
  const s = m.submissions[0];
  const verdict = decide({
    items: m.items.map((i) => ({ id: i.id, required: i.required, check: i.check === "AI" ? "ai" : "test", amount: i.amountPaise })),
    results: (s?.results ?? []).map((r) => ({ id: r.itemId, status: r.status.toLowerCase() as "pass" | "fail" | "unsure", evidence: r.evidence?.summary })),
    round: s?.round ?? 0,
    submitted: Boolean(s),
    deadlinePassed: Boolean(m.deadlineAt && m.deadlineAt <= now),
    contested: Boolean(p.contested),
  });
  const reason = p.contested ? `Contested by ${p.contested.by.name}: ${p.contested.reason}` : explain(verdict, m.items, s);
  const next: Partial<Record<Verdict["action"], Prisma.MilestoneUpdateManyMutationInput>> = {
    FIX_NEEDED: { status: "FIX_NEEDED" },
    HUMAN_REVIEW: { status: "HUMAN_REVIEW" },
    RELEASE: { status: "CLIENT_REVIEW", reviewEndsAt: new Date(now.getTime() + REVIEW_DAYS * DAY) },
    PARTIAL: { status: "CLIENT_REVIEW", reviewEndsAt: new Date(now.getTime() + REVIEW_DAYS * DAY) },
  };

  const decision = await db.$transaction(async (tx) => {
    // Money hasn't started moving and nothing changed since we looked. A refund stays put; settle() claims it.
    const moved = await tx.milestone.updateMany({ where: { id: milestoneId, status: p.from, settleStartedAt: null }, data: next[verdict.action] ?? { status: p.from } });
    if (moved.count !== 1) fail("This milestone has already moved on. Reload the page.");
    if (verdict.action === "HUMAN_REVIEW") await tx.dispute.create({ data: { milestoneId, openedById: p.contested?.by.id, reason: p.contested?.reason ?? reason } });
    return tx.decision.create({
      data: { milestoneId, submissionId: s?.id, action: verdict.action, releasePaise: verdict.release, refundPaise: verdict.refund, itemIds: verdict.items, reason, decidedBy: "rules" },
    });
  });
  if (verdict.action === "REFUND") await settle(milestoneId, decision.id, p.from);
}

function explain(v: Verdict, items: { id: string; text: string; amountPaise: number }[], s?: { round: number }) {
  const named = items.filter((i) => v.items.includes(i.id));
  const list = named.map((i) => i.text).join("; ");
  if (v.action === "RELEASE") return `All ${items.length} checklist items passed.`;
  if (v.action === "REFUND") return "Nothing was submitted before the deadline, so the client gets everything back.";
  if (v.action === "FIX_NEEDED") return `Failed in round ${s?.round ?? 1}: ${list}. No money moves; one fix round is left.`;
  if (v.action === "PARTIAL") return `Passed items are paid. Refunded: ${named.map((i) => `${i.text} (${inr(i.amountPaise)})`).join("; ")}.`;
  return `The rules don't take money away here on their own. Needs a person: ${list}.`;
}

export async function contest(user: SessionUser, milestoneId: string, reason: string) {
  const { milestone } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER"]);
  if (milestone.status !== "CLIENT_REVIEW") fail("Only a decision in its 3-day review can be contested");
  if (milestone.reviewEndsAt && milestone.reviewEndsAt <= new Date()) fail("The 3 days to contest are over");
  if (reason.trim().length < 5) fail("Say briefly why you contest this");
  await decideMilestone(milestoneId, { from: "CLIENT_REVIEW", contested: { by: user, reason: reason.trim().slice(0, 2000) } });
}

/** A person sets the amounts, with a written reason. Together they must equal what is held. */
export async function resolveReview(user: SessionUser, milestoneId: string, releasePaise: number, reason: string) {
  if (user.role !== "REVIEWER") fail("Only a reviewer can decide this");
  const m = (await db.milestone.findUnique({ where: { id: milestoneId }, include: { submissions: { orderBy: { round: "desc" }, take: 1 } } })) ?? fail("Milestone not found");
  if (m.status !== "HUMAN_REVIEW") fail("This milestone isn't waiting for a reviewer");
  if (m.settleStartedAt) fail("A decision is already being settled. Finish that settlement instead.");
  if (reason.trim().length < 10) fail("Write a reason. Both sides will see it.");
  const refundPaise = m.amountPaise - releasePaise;
  if (!Number.isInteger(releasePaise) || releasePaise < 0 || refundPaise < 0) fail(`The release must be between ₹0 and ${inr(m.amountPaise)}`);
  if ([releasePaise, refundPaise].some((x) => x > 0 && x < 100)) fail("Razorpay can't move less than ₹1");
  const decision = await db.decision.create({
    data: {
      milestoneId,
      submissionId: m.submissions[0]?.id,
      action: refundPaise === 0 ? "RELEASE" : releasePaise === 0 ? "REFUND" : "PARTIAL",
      releasePaise,
      refundPaise,
      itemIds: [],
      reason: reason.trim().slice(0, 2000),
      decidedBy: user.id,
    },
  });
  await settle(milestoneId, decision.id, "HUMAN_REVIEW");
}

/* ---------------- 6. Settle ---------------- */

/**
 * Moves the money, once.
 *
 * 1. Claim the milestone and stamp ONE decision with the idempotency key. Both
 *    are saved before Razorpay is called. From here nobody can contest.
 * 2. Pay out, then refund. Each step is skipped if the ledger already has it.
 * 3. Mark the milestone settled.
 *
 * If anything fails halfway, running it again picks up the same decision, the
 * same keys and only the missing step.
 */
export async function settle(milestoneId: string, decisionId: string | null, from: MilestoneStatus | null) {
  const now = new Date();
  const settleKey = `settle-${milestoneId}`;
  const decision = await db.$transaction(async (tx) => {
    const claimed = await tx.milestone.updateMany({
      where: {
        id: milestoneId,
        settledAt: null,
        AND: [{ OR: [{ settlingUntil: null }, { settlingUntil: { lt: now } }] }, { OR: [...(from ? [{ settleStartedAt: null, status: from }] : []), { settleStartedAt: { not: null } }] }],
      },
      data: { settlingUntil: new Date(now.getTime() + LEASE_MS) },
    });
    if (claimed.count !== 1) fail("This milestone is already settled, or is being settled right now");
    const chosen = await tx.decision.findUnique({ where: { idempotencyKey: settleKey } });
    if (chosen) return chosen;
    await tx.milestone.update({ where: { id: milestoneId }, data: { settleStartedAt: now } });
    return tx.decision.update({ where: { id: decisionId ?? fail("No decision to settle"), milestoneId }, data: { idempotencyKey: settleKey } });
  });

  try {
    const ledger = await db.ledgerEntry.findMany({ where: { milestoneId } });
    const held = ledger.find((l) => l.type === "HELD") ?? fail("No money is held for this milestone");
    if (decision.releasePaise + decision.refundPaise !== held.amountPaise) fail("Release and refund must add up to the amount held");

    const record = (type: "RELEASED" | "REFUNDED", amountPaise: number, r: payments.Movement) =>
      db.ledgerEntry.create({ data: { milestoneId, type, amountPaise, razorpayId: r.id, mode: r.mode, providerStatus: r.status } });
    if (decision.releasePaise > 0 && !ledger.some((l) => l.type === "RELEASED")) {
      await record("RELEASED", decision.releasePaise, await payments.payout({ milestoneId, amountPaise: decision.releasePaise, key: `payout-${milestoneId}` }));
    }
    if (decision.refundPaise > 0 && !ledger.some((l) => l.type === "REFUNDED")) {
      await record("REFUNDED", decision.refundPaise, await payments.refund({ milestoneId, paymentId: held.razorpayId, amountPaise: decision.refundPaise, key: `refund-${milestoneId}` }));
    }

    const m = await db.$transaction(async (tx) => {
      const who = decision.decidedBy === "rules" ? null : decision.decidedBy;
      await tx.dispute.updateMany({ where: { milestoneId, status: "OPEN" }, data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: who, resolution: `${inr(decision.releasePaise)} released, ${inr(decision.refundPaise)} refunded. ${decision.reason}` } });
      return tx.milestone.update({ where: { id: milestoneId }, data: { status: "SETTLED", settledAt: new Date(), settlingUntil: null } });
    });
    await maybeCompleteJob(m.jobId);
  } catch (e) {
    await db.milestone.updateMany({ where: { id: milestoneId, settledAt: null }, data: { settlingUntil: null } });
    throw e;
  }
}

/** Finishes a settlement that stopped halfway, for example because Razorpay was down. */
export async function retrySettlement(user: SessionUser, milestoneId: string) {
  const { milestone } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER", "REVIEWER"]);
  if (!milestone.settleStartedAt || milestone.settledAt) fail("There's no unfinished settlement here");
  await settle(milestoneId, null, null);
}

async function maybeCompleteJob(jobId: string) {
  const open = await db.milestone.count({ where: { jobId, status: { not: "SETTLED" } } });
  const drafts = await db.changeOrder.count({ where: { jobId, status: "DRAFT" } });
  if (open === 0 && drafts === 0) await db.job.update({ where: { id: jobId }, data: { status: "COMPLETE" } });
}

/* ---------------- Deadlines ---------------- */

/** Does whatever time has made due. One stuck milestone never blocks the others. */
export async function processDeadlines(onlyMilestoneId?: string, now = new Date()) {
  const due = await db.milestone.findMany({
    where: {
      id: onlyMilestoneId,
      settledAt: null,
      OR: [
        { settleStartedAt: { not: null } },
        { status: { in: ["FUNDED", "FIX_NEEDED"] }, deadlineAt: { lte: now } },
        { status: "CLIENT_REVIEW", reviewEndsAt: { lte: now } },
        { status: "CHECKING" },
      ],
    },
    include: { decisions: { orderBy: { createdAt: "desc" }, take: 1 }, submissions: { orderBy: { round: "desc" }, take: 1 } },
    take: 50,
  });
  const done: string[] = [];
  const errors: { milestoneId: string; error: string }[] = [];
  for (const m of due) {
    try {
      if (m.settleStartedAt) await settle(m.id, null, null);
      else if (m.status === "CHECKING") {
        if (!m.submissions[0] || (await collectChecks(m.submissions[0].id, now)) === "waiting") continue;
      } else if (m.status === "CLIENT_REVIEW") await settle(m.id, m.decisions[0]?.id ?? null, "CLIENT_REVIEW");
      else await decideMilestone(m.id, { from: m.status, now });
      done.push(m.id);
    } catch (e) {
      errors.push({ milestoneId: m.id, error: (e as Error).message });
    }
  }
  return { done, errors };
}

export const demoControls = () => process.env.ALLOW_DEMO_RESET !== "false";

/** Demo button: pretend the deadline or the 3-day review has passed, then run the normal job. */
export async function skipWait(user: SessionUser, milestoneId: string) {
  if (!demoControls()) fail("Demo controls are off on this server");
  const { milestone } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER", "REVIEWER"]);
  const past = new Date(Date.now() - 1000);
  if (milestone.status === "CLIENT_REVIEW") await db.milestone.updateMany({ where: { id: milestoneId, status: "CLIENT_REVIEW" }, data: { reviewEndsAt: past } });
  else if (milestone.status === "FUNDED" || milestone.status === "FIX_NEEDED") await db.milestone.updateMany({ where: { id: milestoneId, status: milestone.status }, data: { deadlineAt: past } });
  else fail("Nothing to skip right now");
  const { errors } = await processDeadlines(milestoneId);
  if (errors.length) fail(errors[0].error);
}

/* ---------------- Change requests ---------------- */

export async function requestChange(user: SessionUser, jobId: string, request: string) {
  const { job } = await jobFor(jobId, user, ["CLIENT"]);
  if (job.status === "DRAFT") fail("Edit the checklist directly until it's locked");
  if (request.trim().length < 5) fail("Describe the request");
  const items = await db.checklistItem.findMany({ where: { milestone: { jobId } }, include: { milestone: true } });
  const r = await scopeCheck(request.trim(), job, items.map((i) => ({ text: i.text, milestone: i.milestone.title })));
  const co = await db.changeOrder.create({
    data: {
      jobId,
      request: request.trim(),
      status: r.inScope ? "IN_SCOPE" : "DRAFT",
      verdict: r.verdict,
      title: r.milestone?.title ?? "",
      amountPaise: r.milestone ? milestoneTotal(r.milestone) : 0,
      draft: (r.milestone as unknown as Prisma.InputJsonValue) ?? undefined,
    },
  });
  if (!r.inScope && job.status === "COMPLETE") await db.job.update({ where: { id: jobId }, data: { status: "AGREED" } });
  return co.id;
}

/** Locks the change request, so a new price and an approval can't pass each other. */
async function lockChangeOrder(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "ChangeOrder" WHERE id = ${id} FOR UPDATE`;
  const co = await tx.changeOrder.findUniqueOrThrow({ where: { id } });
  if (co.status !== "DRAFT") fail("This change request is already decided");
  return co;
}

async function changeOrderParty(user: SessionUser, id: string) {
  const co = (await db.changeOrder.findUnique({ where: { id } })) ?? fail("Change request not found");
  return (await jobFor(co.jobId, user, ["CLIENT", "FREELANCER"])).party as "CLIENT" | "FREELANCER";
}

export async function priceChangeOrder(user: SessionUser, id: string, amountPaise: number) {
  await changeOrderParty(user, id);
  await db.$transaction(async (tx) => {
    const co = await lockChangeOrder(tx, id);
    const draft = co.draft as unknown as DraftMilestone;
    if (!Number.isInteger(amountPaise) || amountPaise < draft.items.length * 100) fail(`The price must be at least ${inr(draft.items.length * 100)}`);
    const [scaled] = scaleToTotal([draft], amountPaise);
    await tx.changeOrder.update({ where: { id }, data: { amountPaise, draft: scaled as unknown as Prisma.InputJsonValue } });
    await tx.approval.deleteMany({ where: { changeOrderId: id } });
  });
}

export async function approveChangeOrder(user: SessionUser, id: string, seenHash: string) {
  const role = await changeOrderParty(user, id);
  await db.$transaction(async (tx) => {
    const co = await lockChangeOrder(tx, id);
    const draft = co.draft as unknown as DraftMilestone;
    const hash = contractHash([draft]);
    if (hash !== seenHash) fail("The change request was edited since you opened it. Reload and read it again.");
    await tx.approval.deleteMany({ where: { changeOrderId: id, userId: user.id } });
    await tx.approval.create({ data: { jobId: co.jobId, changeOrderId: id, userId: user.id, role, contractHash: hash } });
    const roles = new Set((await tx.approval.findMany({ where: { changeOrderId: id, contractHash: hash } })).map((a) => a.role));
    if (!(roles.has("CLIENT") && roles.has("FREELANCER"))) return;

    await lockJob(tx, co.jobId);
    const last = await tx.milestone.aggregate({ where: { jobId: co.jobId }, _max: { position: true } });
    await tx.changeOrder.update({ where: { id }, data: { status: "APPROVED" } });
    await tx.milestone.create({ data: { jobId: co.jobId, changeOrderId: id, status: "AGREED", ...milestoneData(draft, (last._max.position ?? 0) + 1) } });
    await tx.job.update({ where: { id: co.jobId }, data: { status: "AGREED" } });
  });
}

export async function rejectChangeOrder(user: SessionUser, id: string) {
  await changeOrderParty(user, id);
  const jobId = await db.$transaction(async (tx) => {
    await lockChangeOrder(tx, id);
    return (await tx.changeOrder.update({ where: { id }, data: { status: "REJECTED" } })).jobId;
  });
  await maybeCompleteJob(jobId);
}

/* ---------------- Loading ---------------- */

export async function loadJob(jobId: string) {
  return db.job.findUnique({
    where: { id: jobId },
    include: {
      client: true,
      freelancer: true,
      approvals: { include: { user: true }, orderBy: { createdAt: "asc" } },
      changeOrders: { include: { approvals: true, milestone: true }, orderBy: { createdAt: "desc" } },
      milestones: { orderBy: { position: "asc" }, include: { items: { orderBy: { position: "asc" } }, ledger: true } },
    },
  });
}
