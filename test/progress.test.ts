/** Progress on single items and client feedback, against a real Postgres (TEST_DATABASE_URL). GitHub is faked. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLoop } from "./loop";

describe.skipIf(!process.env.DATABASE_URL)("progress, item by item", async () => {
  const loop = await openLoop();
  if (!loop) return;
  const { db, client, freelancer, reviewerUser, milestone, get, submit, itemIds } = loop;
  const progress = await import("@/server/progress");
  const github = await import("@/server/checks/github");
  const demo = { demoUrl: "https://demo.example.com" };
  const code = { repoUrl: "https://github.com/a/b", commit: "main" };
  const updates = (itemId: string) => db.itemUpdate.findMany({ where: { itemId }, orderBy: { createdAt: "asc" }, include: { feedback: true } });
  const say = (user: typeof client, updateId: string, kind: "LOOKS_GOOD" | "NEEDS_CHANGE" | "QUESTION" | "ANSWER", text = "") => progress.giveFeedback(user, updateId, { kind, text });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GITHUB_CHECKS_REPO;
    delete process.env.GITHUB_CHECKS_TOKEN;
  });

  it("sharing progress uses no round and moves no money", async () => {
    const id = await milestone();
    const [order] = await itemIds(id);
    for (let i = 0; i < 3; i++) await progress.shareUpdate(freelancer, id, { itemId: order, ...demo, note: `Version ${i}` });
    expect(await get(id)).toMatchObject({ status: "FUNDED", submissions: [], decisions: [], ledger: [{ type: "HELD" }] });
    await submit(id, "broken"); // still round 1
    expect((await get(id)).submissions).toMatchObject([{ round: 1 }]);
  });

  it("a shared commit runs only the agreed tests, on GitHub, and Gemini isn't asked", async () => {
    Object.assign(process.env, { GITHUB_CHECKS_REPO: "o/checks", GITHUB_CHECKS_TOKEN: "test" });
    vi.spyOn(github, "resolveCommit").mockResolvedValue("a".repeat(40));
    const start = vi.spyOn(github, "startRun").mockResolvedValue({ runId: "7", runUrl: "https://github.com/o/checks/actions/runs/7" });
    const fetchRun = vi.spyOn(github, "fetchRun").mockResolvedValue("running");
    const id = await milestone();
    const [order, , , design] = await itemIds(id);
    await progress.shareUpdate(freelancer, id, { itemId: order, ...code });
    await progress.shareUpdate(freelancer, id, { itemId: design, ...code });
    expect(start).toHaveBeenCalledTimes(1);

    expect(await progress.refreshUpdates(client, id)).toBe("waiting");
    fetchRun.mockResolvedValue({ run: { loadError: null, results: [{ name: "test_order_is_saved", passed: false, ms: 3, error: "Expected 1 order, got 0" }] }, shots: [] });
    expect(await progress.refreshUpdates(client, id)).toBe("done");
    expect(await updates(order)).toMatchObject([{ checkStatus: "FAIL", checkDetail: "Expected 1 order, got 0" }]);
    expect(await updates(design)).toMatchObject([{ commitSha: "a".repeat(40), checkStatus: null, runId: null }]);
    expect((await get(id)).status).toBe("FUNDED");
  });

  it("a shared page gets screenshots that only the people on the job can open", async () => {
    Object.assign(process.env, { GITHUB_CHECKS_REPO: "o/checks", GITHUB_CHECKS_TOKEN: "test" });
    vi.spyOn(github, "resolveCommit").mockResolvedValue("c".repeat(40));
    const start = vi.spyOn(github, "startRun").mockResolvedValue({ runId: "9", runUrl: "https://github.com/o/checks/actions/runs/9" });
    const id = await milestone();
    const [order, , mobile] = await itemIds(id);
    await progress.shareUpdate(freelancer, id, { itemId: mobile, ...code });
    expect(start.mock.calls[0][0].items).toMatchObject([{ id: mobile, check: "BROWSER" }]);
    const image = new Uint8Array([0xff, 0xd8, 0xff, 7]);
    vi.spyOn(github, "fetchRun").mockResolvedValue({ run: { loadError: null, results: [{ name: `browser:${mobile}`, passed: false, ms: 3, error: "Phone (375 px): the page is 900 px wide" }] }, shots: [mobile, order, "not-an-item"].map((itemId) => ({ itemId, width: 375, image })) });
    expect(await progress.refreshUpdates(client, id)).toBe("done");
    const [u] = await db.itemUpdate.findMany({ where: { itemId: mobile }, include: { screenshots: true } });
    expect(u).toMatchObject({ checkStatus: "FAIL", checkDetail: "Phone (375 px): the page is 900 px wide", screenshots: [{ itemId: mobile, width: 375 }] });

    const auth = await import("@/server/auth");
    const { GET } = await import("@/app/api/screenshots/[id]/route");
    const open = async (user: typeof client | null, shot = u.screenshots[0].id) => {
      vi.spyOn(auth, "currentUser").mockResolvedValue(user);
      return GET(new Request("http://x"), { params: Promise.resolve({ id: shot }) });
    };
    for (const user of [client, freelancer, reviewerUser]) expect((await open(user)).status).toBe(200);
    const res = await open(client);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(image);
    expect((await open(null)).status).toBe(404);
    expect((await open({ ...client, id: "someone-else" })).status).toBe(404);
    expect((await open(client, "wrong")).status).toBe(404);
  });

  it("a run that never finishes becomes unsure instead of waiting forever", async () => {
    vi.spyOn(github, "fetchRun").mockResolvedValue("running");
    const id = await milestone();
    const [order] = await itemIds(id);
    await db.itemUpdate.create({ data: { itemId: order, commitSha: "b".repeat(40), runId: "8" } });
    expect(await progress.refreshUpdates(freelancer, id, new Date(Date.now() + 31 * 60_000))).toBe("done");
    expect(await updates(order)).toMatchObject([{ checkStatus: "UNSURE" }]);
  });

  it("the client gives feedback on the newest version, and “Looks good” is final for it", async () => {
    const id = await milestone();
    const [order] = await itemIds(id);
    await progress.shareUpdate(freelancer, id, { itemId: order, ...demo });
    const [v1] = await updates(order);
    await expect(say(client, v1.id, "NEEDS_CHANGE")).rejects.toThrow(/few words/);
    await say(client, v1.id, "QUESTION", "Can I order twice?");
    await say(freelancer, v1.id, "ANSWER", "Yes, as often as you like");
    await say(client, v1.id, "NEEDS_CHANGE", "The button is hard to find");
    await progress.shareUpdate(freelancer, id, { itemId: order, ...demo });
    const v2 = (await updates(order))[1];
    await expect(say(client, v1.id, "LOOKS_GOOD")).rejects.toThrow(/newer version/);
    const both = await Promise.allSettled([say(client, v2.id, "LOOKS_GOOD"), say(client, v2.id, "LOOKS_GOOD")]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(say(client, v2.id, "NEEDS_CHANGE", "Changed my mind")).rejects.toThrow(/already marked/);
    expect(await get(id)).toMatchObject({ status: "FUNDED", ledger: [{ type: "HELD", amountPaise: 400000 }] });
  });

  it("only the right people can share, and only real links are accepted", async () => {
    const id = await milestone();
    const [order] = await itemIds(id);
    await expect(progress.shareUpdate(client, id, { itemId: order, ...demo })).rejects.toThrow(/not allowed/);
    await expect(progress.shareUpdate(freelancer, id, { itemId: order })).rejects.toThrow(/demo link or a GitHub commit/);
    await expect(progress.shareUpdate(freelancer, id, { itemId: order, demoUrl: "javascript:alert(1)" })).rejects.toThrow(/https/);
    await expect(progress.shareUpdate(freelancer, id, { itemId: "other", ...demo })).rejects.toThrow(/isn't in this milestone/);
    await progress.shareUpdate(freelancer, id, { itemId: order, ...demo });
    const [u] = await updates(order);
    await expect(say(freelancer, u.id, "LOOKS_GOOD")).rejects.toThrow(/client gives feedback/);
    await expect(say(reviewerUser, u.id, "LOOKS_GOOD")).rejects.toThrow(/not allowed/);
    const unpaid = await milestone({ funded: false });
    await expect(progress.shareUpdate(freelancer, unpaid, { itemId: (await itemIds(unpaid))[0], ...demo })).rejects.toThrow(/money is held/);
  });
});
