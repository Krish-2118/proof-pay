import "server-only";
import { z } from "zod";
import { db } from "./db";
import type { SessionUser } from "./auth";
import { fail, milestoneFor } from "./access";
import * as github from "./checks/github";
import { needsRun, runResult, shotsOf } from "./workflow";

/**
 * Work in progress, item by item. The freelancer shares a commit, a demo link or
 * both; the client says what they think without reading code. Nothing here moves
 * money or uses up a round. Only the agreed tests and browser steps run, never Gemini.
 */

export const MAX_UPDATES = 40;
const GIVE_UP_MS = 30 * 60_000;
const https = z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Demo links must start with https://" }).max(500)]).default("");

export const UpdateSchema = z
  .object({
    itemId: z.string().max(50),
    note: z.string().trim().max(1000).default(""),
    demoUrl: https,
    repoUrl: z.string().trim().max(300).default(""),
    commit: z.string().trim().max(200).default(""),
  })
  .refine((u) => u.demoUrl || u.repoUrl, "Add a demo link or a GitHub commit");

export const FeedbackSchema = z
  .object({ kind: z.enum(["LOOKS_GOOD", "NEEDS_CHANGE", "QUESTION", "ANSWER"]), text: z.string().trim().max(1000).default("") })
  .refine((f) => f.kind === "LOOKS_GOOD" || f.text.length >= 3, "Write a few words");

export async function shareUpdate(user: SessionUser, milestoneId: string, input: z.input<typeof UpdateSchema>) {
  const u = UpdateSchema.parse(input);
  const { milestone: m } = await milestoneFor(milestoneId, user, ["FREELANCER"]);
  if (m.status !== "FUNDED" && m.status !== "FIX_NEEDED") fail("You can share progress while the money is held and you're still working");
  const item = (await db.checklistItem.findFirst({ where: { id: u.itemId, milestoneId } })) ?? fail("That item isn't in this milestone");
  if ((await db.itemUpdate.count({ where: { item: { milestoneId } } })) >= MAX_UPDATES) fail(`This milestone already has ${MAX_UPDATES} updates. Submit the work instead.`);

  let code = { repoUrl: "", commitSha: "" };
  let repo = "";
  if (u.repoUrl) {
    repo = github.parseRepoUrl(u.repoUrl) ?? fail("Enter a public repo link such as https://github.com/you/project");
    code = { repoUrl: `https://github.com/${repo}`, commitSha: await github.resolveCommit(repo, u.commit || "HEAD") };
  }
  const update = await db.itemUpdate.create({ data: { itemId: item.id, note: u.note, demoUrl: u.demoUrl, ...code } });
  if (!code.commitSha || !needsRun(item) || !github.githubEnabled()) return;
  try {
    await db.itemUpdate.update({ where: { id: update.id }, data: await github.startRun({ submissionId: `update-${update.id}`, repo, commit: code.commitSha, testCode: m.testCode, items: [item] }) });
  } catch (e) {
    if (!(e instanceof github.GithubError)) throw e;
    await db.itemUpdate.update({ where: { id: update.id }, data: { checkStatus: "UNSURE", checkDetail: e.message } }); // the update itself is still worth sharing
  }
}

export async function refreshUpdates(user: SessionUser, milestoneId: string, now = new Date()): Promise<"done" | "waiting"> {
  const { milestone } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER", "REVIEWER"]);
  const open = await db.itemUpdate.findMany({ where: { item: { milestoneId: milestone.id }, runId: { not: null }, checkStatus: null }, include: { item: true } });
  let waiting = false;
  for (const u of open) {
    const late = now.getTime() - u.createdAt.getTime() > GIVE_UP_MS;
    let run: Awaited<ReturnType<typeof github.fetchRun>> = "running";
    try {
      run = await github.fetchRun(u.runId!);
    } catch (e) {
      if (!(e instanceof github.GithubError)) throw e;
    }
    if (run === "running" && !late) {
      waiting = true;
      continue;
    }
    const done = run === "running" ? { run: null, shots: [] } : run;
    const r = runResult(u.item, done.run);
    await db.$transaction([
      db.itemUpdate.updateMany({ where: { id: u.id, checkStatus: null }, data: { checkStatus: r.status, checkDetail: r.evidence?.detail || (r.status === "PASS" ? "" : (r.evidence?.summary ?? "")) } }),
      db.screenshot.createMany({ data: shotsOf(done.shots, [u.item]).map((x) => ({ ...x, updateId: u.id })), skipDuplicates: true }),
    ]);
  }
  return waiting ? "waiting" : "done";
}

export async function giveFeedback(user: SessionUser, updateId: string, input: z.input<typeof FeedbackSchema>) {
  const f = FeedbackSchema.parse(input);
  const update = (await db.itemUpdate.findUnique({ where: { id: updateId }, include: { item: true } })) ?? fail("Update not found");
  const { milestone: m, party } = await milestoneFor(update.item.milestoneId, user, ["CLIENT", "FREELANCER"]);
  if ((party === "FREELANCER") !== (f.kind === "ANSWER")) fail(party === "FREELANCER" ? "The client gives feedback; you can answer it" : "Pick one of the three buttons");
  if (!["FUNDED", "FIX_NEEDED", "CHECKING"].includes(m.status)) fail("Feedback is closed. If something is wrong, contest the decision instead.");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ItemUpdate" WHERE id = ${updateId} FOR UPDATE`;
    if (party === "CLIENT") {
      const newest = await tx.itemUpdate.findFirst({ where: { itemId: update.itemId }, orderBy: { createdAt: "desc" } });
      if (newest?.id !== updateId) fail("There's a newer version of this item. Give feedback on that one.");
      if (await tx.itemFeedback.count({ where: { updateId, kind: "LOOKS_GOOD" } })) fail("You already marked this version as good");
    }
    await tx.itemFeedback.create({ data: { updateId, userId: user.id, kind: f.kind, text: f.text } });
  });
}
