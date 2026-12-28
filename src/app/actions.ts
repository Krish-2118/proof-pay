"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { clearSession, requireUser, setSession } from "@/server/auth";
import { db } from "@/server/db";
import * as wf from "@/server/workflow";
import * as claims from "@/server/claims";
import * as progress from "@/server/progress";
import { skipWait as skip } from "@/server/deadlines";
import { LimitReached, RetryLater, reviewerEnabled } from "@/lib/reviewer";
import { SignableMilestoneSchema } from "@/server/contract-types";
import { GithubError } from "@/server/checks/github";
import { PaymentError } from "@/lib/payments";
import { seedDemo } from "@/server/seed-data";

export type ActionResult = { ok: boolean; error?: string; message?: string; data?: Record<string, string> };

/** Turn expected failures into messages; let real bugs surface. */
async function run(fn: () => Promise<ActionResult | void>, paths: string[] = []): Promise<ActionResult> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).slice(0, 3).join("; ") };
    if (e instanceof wf.WorkflowError || e instanceof PaymentError || e instanceof GithubError) return { ok: false, error: e.message };
    throw e;
  } finally {
    // Also after an error: a failed step may still have changed something.
    for (const p of paths) revalidatePath(p);
  }
}

const jobPath = (jobId: string) => `/jobs/${jobId}`;
const msPath = (jobId: string, milestoneId: string) => `/jobs/${jobId}/milestones/${milestoneId}`;
/** Pages that show a milestone. */
async function pathsOf(milestoneId: string) {
  const m = await db.milestone.findUnique({ where: { id: milestoneId }, select: { jobId: true } });
  return m ? [jobPath(m.jobId), msPath(m.jobId, milestoneId), "/dashboard", "/review"] : [];
}

/* ---------- Session ---------- */

export async function loginAs(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return;
  await setSession(user.id);
  redirect(user.role === "REVIEWER" ? "/review" : "/dashboard");
}

export async function logout() {
  await clearSession();
  redirect("/login");
}

export async function resetDemo(): Promise<ActionResult> {
  await requireUser();
  if (process.env.ALLOW_DEMO_RESET === "false") return { ok: false, error: "Demo reset is disabled on this deployment" };
  await seedDemo(db);
  await clearSession();
  redirect("/login?reset=1");
}

/* ---------- 1. Agree ---------- */

const NewJob = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(20, "Describe the job in at least 20 characters").max(6000),
  budget: z.coerce.number().min(100, "The budget must be at least ₹100").max(1_000_000),
  milestones: z.coerce.number().int().min(1).max(6),
  freelancerId: z.string().min(1),
});

export async function createJob(_: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  let jobId = "";
  let source = "";
  const r = await run(async () => {
    const input = NewJob.parse(Object.fromEntries(form));
    ({ jobId, source } = await wf.createJob(user, { title: input.title, description: input.description, budgetPaise: Math.round(input.budget * 100), milestoneCount: input.milestones, freelancerId: input.freelancerId }));
  }, ["/dashboard"]);
  if (!r.ok) return r;
  redirect(`${jobPath(jobId)}?drafted=${source}`);
}

export async function saveContract(jobId: string, milestones: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => {
    await wf.saveContract(user, jobId, z.array(SignableMilestoneSchema).min(1).max(12).parse(milestones));
    return { ok: true, message: "Saved. Both of you need to approve this version." };
  }, [jobPath(jobId)]);
}

export async function approveContract(jobId: string, seenHash: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.approveContract(user, jobId, String(seenHash)), [jobPath(jobId), "/dashboard"]);
}

/* ---------- 2. Hold ---------- */

export async function startPayment(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => {
    const { orderId, amountPaise } = await wf.startPayment(user, milestoneId);
    return { ok: true, data: { orderId, amountPaise: String(amountPaise) } };
  });
}

const CheckoutResult = z.object({ orderId: z.string().max(100), paymentId: z.string().max(100), signature: z.string().max(200) });

export async function completePayment(milestoneId: string, result: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.completePayment(user, milestoneId, CheckoutResult.parse(result)), await pathsOf(milestoneId));
}

export async function simulatePayment(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.completeSimulatedPayment(user, milestoneId), await pathsOf(milestoneId));
}

/* ---------- 3 to 6. Submit, check, decide, settle ---------- */

const note = z.string().max(2000).default("");
const Submit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sample"), key: z.string().max(50), note }),
  z.object({ kind: z.literal("github"), repoUrl: z.string().max(300), commit: z.string().max(200), note }),
]);

export async function submitWork(milestoneId: string, input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => void (await wf.submitWork(user, milestoneId, Submit.parse(input))), await pathsOf(milestoneId));
}

/** Polled by the milestone page while checks run. */
export async function refreshChecks(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => {
    const m = await db.milestone.findUnique({ where: { id: milestoneId }, include: { job: true, submissions: { orderBy: { round: "desc" }, take: 1 } } });
    if (!m || !wf.partyOf(m.job, user) || !m.submissions[0]) return { ok: false, error: "Milestone not found" };
    return { ok: true, data: { state: await wf.collectChecks(m.submissions[0].id) } };
  });
}

/* ---------- Progress on single items ---------- */

export async function shareUpdate(milestoneId: string, input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => progress.shareUpdate(user, milestoneId, progress.UpdateSchema.parse(input)), await pathsOf(milestoneId));
}

export async function giveFeedback(milestoneId: string, updateId: string, kind: unknown, text: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => progress.giveFeedback(user, String(updateId), progress.FeedbackSchema.parse({ kind, text })), await pathsOf(milestoneId));
}

/** Polled while a progress check runs on GitHub. */
export async function refreshUpdates(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => ({ ok: true, data: { state: await progress.refreshUpdates(user, milestoneId) } }));
}

/* ---------- Claims and reviews ---------- */

/** Gemini's advice is a bonus, so nobody waits for it: it runs once the reply is saved and answered. */
function suggestLater(milestoneId: string) {
  after(() =>
    claims.suggestIfReady(milestoneId).catch((e) => {
      if (!(e instanceof RetryLater)) console.error("[claims] suggestion failed", e);
    }),
  );
}

export async function fileClaim(milestoneId: string, input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => claims.fileClaim(user, milestoneId, claims.ClaimSchema.parse(input)), await pathsOf(milestoneId));
}

export async function replyToClaim(milestoneId: string, disputeId: string, input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => {
    suggestLater(await claims.replyToClaim(user, String(disputeId), claims.ReplySchema.parse(input)));
  }, await pathsOf(milestoneId));
}

export async function askForSuggestions(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (user.role !== "REVIEWER") return { ok: false, error: "Only the reviewer can ask" };
  if (!reviewerEnabled()) return { ok: false, error: "GEMINI_API_KEY isn't set on this server" };
  return run(async () => {
    try {
      await claims.suggestIfReady(milestoneId);
    } catch (e) {
      if (e instanceof LimitReached) return { ok: false, error: `${e.message} You can decide without it.` };
      if (e instanceof RetryLater) return { ok: false, error: "Gemini is busy. Try again in a minute, or decide without it." };
      throw e;
    }
  }, await pathsOf(milestoneId));
}

const Amounts = z.record(z.string().max(50), z.number().int().min(0));

export async function resolveReview(milestoneId: string, amountsPaise: unknown, reason: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => claims.resolveReview(user, milestoneId, Amounts.parse(amountsPaise), String(reason)), await pathsOf(milestoneId));
}

export async function retrySettlement(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.retrySettlement(user, milestoneId), await pathsOf(milestoneId));
}

export async function skipWait(milestoneId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => {
    await skip(user, milestoneId);
    suggestLater(milestoneId);
  }, await pathsOf(milestoneId));
}

/* ---------- Change requests ---------- */

export async function requestChange(jobId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  return run(async () => void (await wf.requestChange(user, jobId, String(form.get("request") ?? "").slice(0, 2000))), [jobPath(jobId)]);
}

export async function priceChangeOrder(id: string, jobId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.priceChangeOrder(user, id, Math.round(Number(form.get("amount")) * 100)), [jobPath(jobId)]);
}

export async function approveChangeOrder(id: string, jobId: string, seenHash: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.approveChangeOrder(user, id, String(seenHash)), [jobPath(jobId)]);
}

export async function rejectChangeOrder(id: string, jobId: string): Promise<ActionResult> {
  const user = await requireUser();
  return run(() => wf.rejectChangeOrder(user, id), [jobPath(jobId)]);
}
