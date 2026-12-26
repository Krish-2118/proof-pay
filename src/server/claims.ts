import "server-only";
import { z } from "zod";
import { db } from "./db";
import type { SessionUser } from "./auth";
import type { Prisma } from "@/generated/prisma/client";
import { claimable, reviewScope, reviewTotal, type Base, type ReviewItem, type Side } from "@/lib/claims";
import { decide } from "@/lib/decide";
import { inr } from "@/lib/format";
import { reviewerEnabled, suggestOutcome, type AskGemini } from "@/lib/reviewer";
import { DAY, fail, milestoneFor } from "./access";
import { targetFiles } from "./contract-types";
import { REVIEW_DAYS, reviewClock, settle, submittedFiles } from "./workflow";

/**
 * HUMAN_REVIEW: someone claims, the other side replies, Gemini suggests, a person decides.
 *
 * - Each side has one claim. It can cover many items, each with a reason and proof.
 * - The reviewer can change only the items under review.
 * - If the reviewer misses the deadline, the rules' original decision stands.
 *   Serious problems, and cases the rules couldn't settle, always wait for a person.
 */

const text = (what: string, min: number) => z.string().trim().min(min, `${what} needs at least ${min} characters`).max(2000);
const link = z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Links must start with https://" }).max(500)]).default("");
export const ClaimSchema = z
  .object({
    items: z.array(z.object({ itemId: z.string().max(50), reason: text("Each reason", 10), proof: text("The proof for each item", 15), link })).max(12),
    serious: z.object({ reason: text("The serious problem", 10), proof: text("The proof", 15), link }).nullable(),
  })
  .refine((c) => c.items.length > 0 || c.serious, "Pick at least one item")
  .refine((c) => new Set(c.items.map((i) => i.itemId)).size === c.items.length, "Each item can be in your claim once");
export type ClaimInput = z.infer<typeof ClaimSchema>;

const include = {
  job: { include: { client: true, freelancer: true } },
  items: { orderBy: { position: "asc" }, include: { suggestion: true } },
  submissions: { orderBy: { round: "desc" }, take: 1, include: { results: { include: { evidence: true } } } },
  decisions: { orderBy: { createdAt: "desc" } },
  disputes: { orderBy: { createdAt: "asc" }, include: { openedBy: true, items: true } },
} satisfies Prisma.MilestoneInclude;
type Tx = Prisma.TransactionClient;
type Loaded = Prisma.MilestoneGetPayload<{ include: typeof include }>;

const load = async (tx: Tx, id: string): Promise<Loaded> => (await tx.milestone.findUnique({ where: { id }, include })) ?? fail("Milestone not found");
/** Locks the row, so a claim, a reply, a decision and a settlement can't pass each other. */
async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Milestone" WHERE id = ${id} FOR UPDATE`;
  return load(tx, id);
}

/** Everything the pages and the rules need to know about a review. */
export function reviewState(m: Loaded, now = new Date()) {
  const results = m.submissions[0]?.results ?? [];
  const items: ReviewItem[] = m.items.map((i) => ({ id: i.id, text: i.text, required: i.required, check: i.check, amountPaise: i.amountPaise, status: results.find((r) => r.itemId === i.id)?.status ?? "UNSURE" }));
  const original = m.decisions.find((d) => d.decidedBy === "rules" && (d.action === "RELEASE" || d.action === "PARTIAL")) ?? null;
  const base: Base = original && { refundedIds: original.itemIds as string[] };
  const claims = m.disputes.filter((d) => d.openedById);
  const scope = reviewScope(items, base, claims.map((d) => ({ serious: d.serious, itemIds: d.items.map((i) => i.itemId) })));
  const heard = claims.length > 0 && claims.every((d) => d.repliedAt);
  return { items, original, base, claims, scope, ready: heard || !m.replyUntil || m.replyUntil <= now };
}

export const loadReview = (milestoneId: string) => load(db, milestoneId);
export const isReady = async (milestoneId: string) => reviewState(await loadReview(milestoneId)).ready;

/** What a side can still claim, and why not when it can't. */
export function claimOptions(m: Loaded, side: Side, approved: Set<string>, now = new Date()) {
  const { items, base, claims } = reviewState(m, now);
  const none = (why: string) => ({ itemIds: [] as string[], serious: false, why });
  if (m.settleStartedAt || (m.status !== "CLIENT_REVIEW" && m.status !== "HUMAN_REVIEW")) return none("Only a decision under review can be contested");
  if (claims.some((d) => d.openedById === (side === "CLIENT" ? m.job.clientId : m.job.freelancerId))) return none("You have already used your one claim here");
  const until = m.status === "CLIENT_REVIEW" ? m.reviewEndsAt : m.replyUntil;
  if (until && until <= now) return none("The time to contest is over");
  return { itemIds: claimable(side, items, base).filter((id) => side === "FREELANCER" || !approved.has(id)), serious: true, why: "" };
}

/** Items the client marked "Looks good" at exactly the commit that was submitted in the end. */
export async function approvedItems(milestoneId: string, tx: Tx = db) {
  const last = await tx.submission.findFirst({ where: { milestoneId }, orderBy: { round: "desc" } });
  if (!last) return new Set<string>();
  const updates = await tx.itemUpdate.findMany({ where: { item: { milestoneId }, commitSha: last.commitSha, feedback: { some: { kind: "LOOKS_GOOD" } } }, select: { itemId: true } });
  return new Set(updates.map((u) => u.itemId));
}

/** One claim per side, covering any number of items. Pauses the payment. */
export async function fileClaim(user: SessionUser, milestoneId: string, input: ClaimInput, now = new Date()) {
  const { party } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER"]);
  const claim = ClaimSchema.parse(input);
  await db.$transaction(async (tx) => {
    const m = await lock(tx, milestoneId);
    const approved = await approvedItems(milestoneId, tx);
    const can = claimOptions(m, party as Side, approved, now);
    if (can.why) fail(can.why);
    for (const { itemId } of claim.items) {
      if (can.itemIds.includes(itemId)) continue;
      const name = m.items.find((i) => i.id === itemId)?.text ?? fail("That item isn't in this milestone");
      fail(approved.has(itemId) && party === "CLIENT" ? `You marked “${name}” as good at this exact commit, so it can't be contested` : `“${name}” already goes your way, or isn't in question`);
    }

    const names = claim.items.map((c) => m.items.find((i) => i.id === c.itemId)!.text);
    const reason = [claim.serious && `Serious problem: ${claim.serious.reason}`, names.length && `Contests: ${names.join("; ")}`].filter(Boolean).join(". ");
    await tx.dispute.create({
      data: { milestoneId, openedById: user.id, reason, serious: Boolean(claim.serious), proof: claim.serious?.proof ?? "", link: claim.serious?.link ?? "", items: { create: claim.items } },
    });
    // The other side always gets the full time to reply, and never less than the 3 days it had to contest.
    await tx.milestone.update({ where: { id: milestoneId }, data: { status: "HUMAN_REVIEW", ...reviewClock(now, m.status === "CLIENT_REVIEW" ? m.reviewEndsAt : m.replyUntil) } });
    if (m.status === "CLIENT_REVIEW") {
      const v = decide({ items: [], results: [], round: 0, submitted: true, deadlinePassed: false, contested: true });
      await tx.decision.create({ data: { milestoneId, submissionId: m.submissions[0]?.id, action: v.action, releasePaise: v.release, refundPaise: v.refund, itemIds: claim.items.map((i) => i.itemId), reason: `Contested by ${user.name}. ${reason}`.slice(0, 2000), decidedBy: "rules" } });
    }
  });
}

export const ReplySchema = z.object({ items: z.record(z.string(), text("Each reply", 3)), serious: z.string().trim().max(2000).default("") });

/** The other side answers every point of a claim at once. */
export async function replyToClaim(user: SessionUser, disputeId: string, input: z.input<typeof ReplySchema>, now = new Date()) {
  const reply = ReplySchema.parse(input);
  const found = (await db.dispute.findUnique({ where: { id: disputeId } })) ?? fail("Claim not found");
  await milestoneFor(found.milestoneId, user, ["CLIENT", "FREELANCER"]);
  await db.$transaction(async (tx) => {
    const m = await lock(tx, found.milestoneId);
    const d = m.disputes.find((x) => x.id === disputeId);
    if (!d?.openedById) fail("Claim not found");
    if (d.openedById === user.id) fail("The other side replies to your claim");
    if (m.status !== "HUMAN_REVIEW" || m.settleStartedAt || (m.replyUntil && m.replyUntil <= now)) fail("The time to reply is over");
    if (d.repliedAt) fail("You have already replied to this claim");
    if (d.items.some((i) => !reply.items[i.itemId]) || (d.serious && reply.serious.length < 3)) fail("Reply to every point");
    for (const i of d.items) await tx.claimItem.update({ where: { id: i.id }, data: { reply: reply.items[i.itemId] } });
    await tx.dispute.update({ where: { id: disputeId }, data: { repliedAt: now, reply: reply.serious } });
    // Everyone has been heard, so the reviewer's clock starts now.
    if (m.disputes.every((x) => !x.openedById || x.id === disputeId || x.repliedAt)) {
      await tx.milestone.update({ where: { id: m.id }, data: { reviewDueAt: new Date(now.getTime() + REVIEW_DAYS * DAY) } });
    }
  });
  return found.milestoneId;
}

/** Open items that are claimed or unclear, and have no suggestion yet. */
export function needSuggestion(m: Loaded, now = new Date()) {
  const { items, base, claims, scope, ready } = reviewState(m, now);
  if (m.status !== "HUMAN_REVIEW" || m.settleStartedAt || !ready || !m.submissions[0]) return [];
  return m.items.filter((item) => {
    const claimed = claims.some((d) => d.items.some((c) => c.itemId === item.id));
    const unclear = !base && items.find((i) => i.id === item.id)!.status !== "PASS";
    return !item.suggestion && scope.open.includes(item.id) && (claimed || unclear);
  });
}

/** Asks Gemini about each open item that is claimed or unclear, once. Advice only: it's never used to move money. */
export async function suggestIfReady(milestoneId: string, now = new Date(), ask?: AskGemini) {
  if (!ask && !reviewerEnabled()) return 0;
  const m = await loadReview(milestoneId);
  const { claims } = reviewState(m, now);
  let saved = 0;
  for (const item of needSuggestion(m, now)) {
    const s = m.submissions[0];
    const statements = claims.flatMap((d) => d.items.filter((c) => c.itemId === item.id).map((c) => ({ by: d.openedById === m.job.clientId ? "client" : "freelancer", reason: c.reason, proof: [c.proof, c.link].filter(Boolean).join("\n"), reply: c.reply })));
    const r = s.results.find((x) => x.itemId === item.id);
    const outcome = await suggestOutcome(
      {
        item: { text: item.text, check: item.check, question: item.question },
        result: { status: r?.status ?? "UNSURE", evidence: [r?.evidence?.summary, r?.evidence?.detail, r?.evidence?.location].filter(Boolean).join("\n") },
        files: item.check === "AI" ? await submittedFiles(s, targetFiles(item.target)) : {},
        statements,
      },
      ask,
    );
    await db.suggestion.upsert({ where: { itemId: item.id }, create: { itemId: item.id, ...outcome }, update: {} });
    saved++;
  }
  return saved;
}

/** The reviewer sets an amount for each item under review, with one written reason. */
export async function resolveReview(user: SessionUser, milestoneId: string, amounts: Record<string, number>, reason: string, now = new Date()) {
  if (user.role !== "REVIEWER") fail("Only a reviewer can decide this");
  if (reason.trim().length < 10) fail("Write a reason. Both sides will see it.");
  const decision = await db.$transaction(async (tx) => {
    const m = await lock(tx, milestoneId);
    if (m.status !== "HUMAN_REVIEW") fail("This milestone isn't waiting for a reviewer");
    if (m.settleStartedAt) fail("A decision is already being settled. Finish that settlement instead.");
    const { items, scope, ready } = reviewState(m, now);
    if (!ready) fail("Both sides can still be heard. Decide once every claim has a reply, or the time to reply is over.");
    let releasePaise: number;
    try {
      releasePaise = reviewTotal(items, scope, amounts);
    } catch (e) {
      fail((e as Error).message);
    }
    const refundPaise = m.amountPaise - releasePaise;
    if ([releasePaise, refundPaise].some((x) => x > 0 && x < 100)) fail("Razorpay can't move less than ₹1");
    await tx.milestone.update({ where: { id: milestoneId }, data: { replyUntil: now } }); // nobody can add a claim to a decided case
    const cut = items.filter((i) => (scope.open.includes(i.id) ? amounts[i.id] : scope.pays[i.id]!) < i.amountPaise);
    const each = items.filter((i) => scope.open.includes(i.id)).map((i) => `${i.text}: ${inr(amounts[i.id])} of ${inr(i.amountPaise)}`);
    return tx.decision.create({
      data: {
        milestoneId,
        submissionId: m.submissions[0]?.id,
        action: refundPaise === 0 ? "RELEASE" : releasePaise === 0 ? "REFUND" : "PARTIAL",
        releasePaise,
        refundPaise,
        itemIds: cut.map((i) => i.id),
        reason: `${reason.trim().slice(0, 1500)} (${each.join("; ")})`,
        decidedBy: user.id,
      },
    });
  });
  await settle(milestoneId, decision.id, "HUMAN_REVIEW");
}

/** The reviewer missed the deadline, so what the rules decided before the claim stands. */
export async function keepOriginalDecision(milestoneId: string, now = new Date()) {
  const decision = await db.$transaction(async (tx) => {
    const m = await lock(tx, milestoneId);
    const { original, claims } = reviewState(m, now);
    if (m.status !== "HUMAN_REVIEW" || m.settleStartedAt || !m.reviewDueAt || m.reviewDueAt > now) fail("This review isn't overdue");
    if (!original || claims.some((d) => d.serious)) fail("Only a person can decide this one");
    const { submissionId, action, releasePaise, refundPaise } = original;
    return tx.decision.create({ data: { milestoneId, submissionId, action, releasePaise, refundPaise, itemIds: original.itemIds as string[], reason: `The reviewer didn't decide in time, so the original result stands. ${original.reason}`, decidedBy: "rules" } });
  });
  await settle(milestoneId, decision.id, "HUMAN_REVIEW");
}
