import { describe, expect, it } from "vitest";
import { SignableMilestoneSchema, isSafePath, milestoneTotal, scaleToTotal } from "./contract-types";
import { ORDERING } from "./demo/coffee-shop";

describe("scaleToTotal", () => {
  it("always adds up to exactly the budget, with every item at least ₹1", () => {
    for (const total of [400, 401, 12345, 99999, 400000, 1000001]) {
      const out = scaleToTotal([ORDERING], total);
      expect(milestoneTotal(out[0])).toBe(total);
      expect(out[0].items.every((i) => i.amountPaise >= 100)).toBe(true);
    }
  });
  it("copes with very uneven items", () => {
    const m = { ...ORDERING, items: ORDERING.items.map((i, n) => ({ ...i, amountPaise: n ? 100 : 10_000_000 })) };
    expect(milestoneTotal(scaleToTotal([m], 500)[0])).toBe(500);
  });
  it("leaves the original alone and refuses a budget that's too small", () => {
    scaleToTotal([ORDERING], 1000);
    expect(milestoneTotal(ORDERING)).toBe(400000);
    expect(() => scaleToTotal([ORDERING], 399)).toThrow(/too small/);
  });
});

describe("what can be signed", () => {
  const withItem = (o: object) => SignableMilestoneSchema.safeParse({ ...ORDERING, items: [{ ...ORDERING.items[3], ...o }] }).success;
  it("needs real tests, real questions and safe paths", () => {
    expect(SignableMilestoneSchema.safeParse(ORDERING).success).toBe(true);
    expect(withItem({ check: "TEST", target: "test_that_is_not_there" })).toBe(false);
    expect(withItem({ question: "" })).toBe(false);
    expect(withItem({ target: "../.env" })).toBe(false);
    expect(withItem({ amountPaise: 0 })).toBe(false);
  });
  it("isSafePath", () => {
    for (const p of ["README.md", "src/app/page.tsx", "a/.b/c"]) expect(isSafePath(p)).toBe(true);
    for (const p of ["", "/etc/passwd", "../x", "a/../b", "a//b", "a?b", "https://x.y/z"]) expect(isSafePath(p)).toBe(false);
  });
});
