export type Item = { id: string; required: boolean; check: "test" | "ai"; amount: number };
export type Result = { id: string; status: "pass" | "fail" | "unsure"; evidence?: string };
export type Decision = {
  action: "RELEASE" | "PARTIAL" | "REFUND" | "FIX_NEEDED" | "HUMAN_REVIEW";
  release: number; // paise to the freelancer
  refund: number;  // paise back to the client
  items: string[]; // the items that caused this
};

export function decide(i: {
  items: Item[]; results: Result[]; round: number;
  submitted: boolean; deadlinePassed: boolean; contested: boolean;
}): Decision {
  const total = sum(i.items);
  const hold = (action: Decision["action"], items: Item[]): Decision =>
    ({ action, release: 0, refund: 0, items: items.map((x) => x.id) });

  // A missing result, or a fail without evidence, counts as unsure.
  const status = (x: Item) => {
    const r = i.results.find((y) => y.id === x.id);
    return !r || (r.status === "fail" && !r.evidence) ? "unsure" : r.status;
  };
  const failed = i.items.filter((x) => status(x) === "fail");
  const unsure = i.items.filter((x) => status(x) === "unsure");

  if (i.contested) return hold("HUMAN_REVIEW", []);
  if (!i.submitted && i.deadlinePassed) return { action: "REFUND", release: 0, refund: total, items: [] };
  if (failed.length && i.round < 2 && !i.deadlinePassed) return hold("FIX_NEEDED", failed);
  if (unsure.length) return hold("HUMAN_REVIEW", unsure);
  if (!failed.length) return { action: "RELEASE", release: total, refund: 0, items: [] };

  // Fixing time is over. AI alone never takes money away, and neither does a failed required item.
  if (failed.some((x) => x.required || x.check === "ai")) return hold("HUMAN_REVIEW", failed);
  const refund = sum(failed);
  return { action: "PARTIAL", release: total - refund, refund, items: failed.map((x) => x.id) };
}

const sum = (xs: Item[]) => xs.reduce((n, x) => n + x.amount, 0);
