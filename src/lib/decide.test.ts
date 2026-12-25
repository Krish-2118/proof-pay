import { describe, expect, it } from "vitest";
import { decide, type Item, type Result } from "./decide";

// The coffee shop example, in paise.
const items: Item[] = [
  { id: "saved", required: true, check: "test", amount: 150000 },
  { id: "empty", required: true, check: "test", amount: 100000 },
  { id: "mobile", required: false, check: "test", amount: 80000 },
  { id: "design", required: false, check: "ai", amount: 70000 },
];
const TOTAL = 400000;
const results = (bad: Record<string, "fail" | "unsure" | "no-evidence" | "missing"> = {}): Result[] =>
  items.flatMap((i): Result[] => {
    const b = bad[i.id];
    if (b === "missing") return [];
    if (b === "no-evidence") return [{ id: i.id, status: "fail" }];
    return [{ id: i.id, status: b ?? "pass", evidence: "shown" }];
  });
const run = (bad = {}, more: Partial<Parameters<typeof decide>[0]> = {}) => decide({ items, results: results(bad), round: 1, submitted: true, deadlinePassed: false, contested: false, ...more });

describe("payment rules table", () => {
  it("everything passes: the full amount is released", () => {
    expect(run()).toEqual({ action: "RELEASE", release: TOTAL, refund: 0, items: [] });
  });
  it("something fails in round 1: no money moves, one fix round", () => {
    expect(run({ mobile: "fail" })).toEqual({ action: "FIX_NEEDED", release: 0, refund: 0, items: ["mobile"] });
  });
  it("only optional tests fail in round 2: ₹3,200 paid, ₹800 refunded", () => {
    expect(run({ mobile: "fail" }, { round: 2 })).toEqual({ action: "PARTIAL", release: 320000, refund: 80000, items: ["mobile"] });
  });
  it("a required item fails in round 2: a person decides", () => {
    expect(run({ empty: "fail" }, { round: 2 }).action).toBe("HUMAN_REVIEW");
    expect(run({ empty: "fail", mobile: "fail" }, { round: 2 }).action).toBe("HUMAN_REVIEW");
  });
  it("Gemini says fail in round 2, or is unsure: a person decides", () => {
    expect(run({ design: "fail" }, { round: 2 })).toMatchObject({ action: "HUMAN_REVIEW", items: ["design"] });
    expect(run({ design: "unsure" }, { round: 2 })).toMatchObject({ action: "HUMAN_REVIEW", items: ["design"] });
  });
  it("a fail without evidence, or a missing result, counts as unsure", () => {
    expect(run({ mobile: "no-evidence" }, { round: 2 })).toMatchObject({ action: "HUMAN_REVIEW", items: ["mobile"] });
    expect(run({ mobile: "missing" }, { round: 2 })).toMatchObject({ action: "HUMAN_REVIEW", items: ["mobile"] });
  });
  it("someone contests: a person decides, even if everything passed", () => {
    expect(run({}, { contested: true })).toMatchObject({ action: "HUMAN_REVIEW", release: 0, refund: 0 });
  });
  it("the freelancer never submits: full refund after the deadline", () => {
    expect(run({}, { results: [], submitted: false, deadlinePassed: true, round: 0 })).toEqual({ action: "REFUND", release: 0, refund: TOTAL, items: [] });
  });
  it("the deadline passes during the fix round: round 1 results are used", () => {
    expect(run({ mobile: "fail" }, { deadlinePassed: true })).toMatchObject({ action: "PARTIAL", release: 320000, refund: 80000 });
  });
});

it("every combination: release + refund is 0 or the full amount, and AI or required fails never cost money", () => {
  const states = [undefined, "fail", "unsure", "no-evidence", "missing"] as const;
  let n = 0;
  for (const a of states) for (const b of states) for (const c of states) for (const d of states)
    for (const round of [1, 2]) for (const submitted of [true, false]) for (const deadlinePassed of [true, false]) for (const contested of [true, false]) {
      const bad = Object.fromEntries(Object.entries({ saved: a, empty: b, mobile: c, design: d }).filter(([, v]) => v)) as Record<string, "fail">;
      const v = run(bad, { round, submitted, deadlinePassed, contested });
      expect([0, TOTAL]).toContain(v.release + v.refund);
      expect(Math.min(v.release, v.refund)).toBeGreaterThanOrEqual(0);
      if (contested) expect(v.release + v.refund).toBe(0);
      if (submitted && v.refund > 0) {
        expect(v.items).toEqual(["mobile"]); // the only optional test
        expect(c).toBe("fail"); // with evidence
      }
      n++;
    }
  expect(n).toBe(10_000);
});
