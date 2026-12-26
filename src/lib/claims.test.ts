import { describe, expect, it } from "vitest";
import { claimable, reviewScope, reviewTotal, suggestedPay, type ReviewItem } from "./claims";

const items = (over: Partial<Record<string, Partial<ReviewItem>>> = {}): ReviewItem[] =>
  [
    { id: "order", required: true, check: "TEST" as const, amountPaise: 150000, status: "PASS" as const },
    { id: "cart", required: true, check: "TEST" as const, amountPaise: 100000, status: "PASS" as const },
    { id: "mobile", required: false, check: "TEST" as const, amountPaise: 80000, status: "FAIL" as const },
    { id: "design", required: false, check: "AI" as const, amountPaise: 70000, status: "PASS" as const },
  ].map((i) => ({ ...i, ...over[i.id] }));
const partial = { refundedIds: ["mobile"] };

describe("reviewScope", () => {
  it("opens only the claimed items, from both sides together", () => {
    const s = reviewScope(items(), partial, [{ serious: false, itemIds: ["order", "design"] }, { serious: false, itemIds: ["mobile"] }]);
    expect(s.open).toEqual(["order", "mobile", "design"]);
    expect(s.pays).toEqual({ order: 150000, cart: 100000, mobile: 0, design: 70000 });
  });
  it("a serious problem opens everything", () => {
    expect(reviewScope(items(), partial, [{ serious: true, itemIds: [] }]).open).toHaveLength(4);
  });
  it("without an original decision, a failed required item opens everything", () => {
    const s = reviewScope(items({ cart: { status: "FAIL" } }), null, []);
    expect(s.open).toHaveLength(4);
    expect(s.pays).toMatchObject({ cart: 0, order: 150000 });
  });
  it("without an original decision, an unclear optional item opens only itself and has no amount", () => {
    const s = reviewScope(items({ design: { status: "UNSURE" } }), null, []);
    expect(s.open).toEqual(["design"]);
    expect(s.pays).toMatchObject({ design: null, mobile: 0 });
  });
});

describe("claimable", () => {
  it("each side can question only what went against it", () => {
    expect(claimable("CLIENT", items(), partial)).toEqual(["order", "cart", "design"]);
    expect(claimable("FREELANCER", items(), partial)).toEqual(["mobile"]);
  });
});

describe("reviewTotal", () => {
  const scope = reviewScope(items(), partial, [{ serious: false, itemIds: ["order", "design"] }]);
  it("adds the reviewer's amounts to the untouched items", () => {
    expect(reviewTotal(items(), scope, { order: 50000, design: 0 })).toBe(150000);
  });
  it("refuses items outside the review, missing amounts and impossible ones", () => {
    expect(() => reviewTotal(items(), scope, { order: 0, design: 0, cart: 0 })).toThrow(/under review/);
    expect(() => reviewTotal(items(), scope, { order: 0 })).toThrow(/Enter an amount/);
    for (const order of [-1, 150001, 0.5, NaN]) expect(() => reviewTotal(items(), scope, { order, design: 0 })).toThrow(/Enter an amount/);
  });
  it("never pays more than is held, whatever is claimed and decided", () => {
    const ids = items().map((i) => i.id);
    for (let mask = 0; mask < 16; mask++) {
      const itemIds = ids.filter((_, n) => mask & (1 << n));
      const s = reviewScope(items(), partial, [{ serious: false, itemIds }]);
      for (const part of [0, 0.5, 1]) {
        const total = reviewTotal(items(), s, Object.fromEntries(items().filter((i) => itemIds.includes(i.id)).map((i) => [i.id, i.amountPaise * part])));
        expect(total).toBeGreaterThanOrEqual(0);
        expect(total).toBeLessThanOrEqual(400000);
      }
    }
  });
});

it("a suggestion becomes a whole-rupee amount, and unsure becomes none", () => {
  expect(["PAY", "REFUND", "SPLIT", "UNSURE"].map((v) => suggestedPay(v, 75100))).toEqual([75100, 0, 37600, null]);
});
