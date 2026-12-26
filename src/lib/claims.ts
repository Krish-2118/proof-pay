/**
 * What a claim can touch. Pure, like decide.ts: no network, database, AI or dates.
 *
 * A claim opens only the items it names. Every other item keeps the result it
 * already has, so a dispute over ₹800 can't freeze or change the other ₹3,200.
 */
export type ReviewItem = { id: string; text?: string; required: boolean; check: "TEST" | "AI" | "BROWSER"; amountPaise: number; status: "PASS" | "FAIL" | "UNSURE" };
/** `itemIds` can be empty only for a serious problem. */
export type Claim = { serious: boolean; itemIds: string[] };
export type Side = "CLIENT" | "FREELANCER";
/** The rules' own money decision, if they reached one before anybody claimed. */
export type Base = { refundedIds: string[] } | null;
export type Scope = {
  /** What each item pays the freelancer if nobody changes it. null: the rules couldn't say. */
  pays: Record<string, number | null>;
  /** The only items a reviewer may change. */
  open: string[];
};

export function reviewScope(items: ReviewItem[], base: Base, claims: Claim[]): Scope {
  const all = items.map((i) => i.id);
  const serious = claims.some((c) => c.serious);
  if (base) {
    const claimed = new Set(claims.flatMap((c) => c.itemIds));
    return {
      pays: Object.fromEntries(items.map((i) => [i.id, base.refundedIds.includes(i.id) ? 0 : i.amountPaise])),
      open: serious ? all : all.filter((id) => claimed.has(id)),
    };
  }
  // The rules stopped without a decision. "Required" means the rest is useless
  // without it, so a required item that didn't pass opens the whole milestone.
  const wholeMilestone = serious || items.some((i) => i.required && i.status !== "PASS");
  const unclear = (i: ReviewItem) => i.status === "UNSURE" || (i.status === "FAIL" && i.check === "AI");
  return {
    pays: Object.fromEntries(items.map((i) => [i.id, i.status === "PASS" ? i.amountPaise : i.status === "FAIL" ? 0 : null])),
    open: wholeMilestone ? all : items.filter(unclear).map((i) => i.id),
  };
}

/**
 * Items a side may claim. After a decision, each side can only question what went
 * against it: the client items being paid, the freelancer items being refunded.
 */
export function claimable(side: Side, items: ReviewItem[], base: Base): string[] {
  if (!base) return reviewScope(items, null, []).open;
  return items.filter((i) => base.refundedIds.includes(i.id) === (side === "FREELANCER")).map((i) => i.id);
}

/** Adds up the reviewer's amounts, and refuses any that reach outside the open items. */
export function reviewTotal(items: ReviewItem[], scope: Scope, amounts: Record<string, number>): number {
  for (const id of Object.keys(amounts)) if (!scope.open.includes(id)) throw new Error("Only the items under review can be changed");
  return items.reduce((sum, i) => {
    const pay = scope.open.includes(i.id) ? amounts[i.id] : scope.pays[i.id];
    if (typeof pay !== "number" || !Number.isInteger(pay) || pay < 0 || pay > i.amountPaise) throw new Error(`Enter an amount from ₹0 to ₹${i.amountPaise / 100} for “${i.text ?? "each item"}”`);
    return sum + pay;
  }, 0);
}

/** What Gemini's suggestion would pay for an item. */
export function suggestedPay(verdict: string, amountPaise: number): number | null {
  if (verdict === "PAY") return amountPaise;
  if (verdict === "REFUND") return 0;
  if (verdict === "SPLIT") return Math.round(amountPaise / 200) * 100;
  return null;
}
