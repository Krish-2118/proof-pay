import { z } from "zod";

/** Shape of results.json. It comes from a machine that ran untrusted code, so it's validated and capped. */
export const TestRunSchema = z.object({
  loadError: z.string().max(4000).nullable(),
  results: z
    .array(z.object({ name: z.string().max(200), passed: z.boolean(), ms: z.number(), error: z.string().max(1000).optional(), location: z.string().max(300).optional() }))
    .max(200),
});
export type TestRun = z.infer<typeof TestRunSchema>;

/** Shape of browser.json, from the machine that opened the site in Chrome. */
export const BrowserRunSchema = z.object({
  results: z.array(z.object({ id: z.string().max(50), passed: z.boolean(), ms: z.number(), error: z.string().max(1000).optional() })).max(20),
});
export type BrowserRun = z.infer<typeof BrowserRunSchema>;
export type Shot = { itemId: string; width: number; image: Uint8Array<ArrayBuffer> };

/** Shape of reports.json: information for people, never a check result. */
export const ReportsSchema = z.object({
  reports: z
    .array(z.object({ kind: z.enum(["speed", "accessibility", "packages", "code"]), status: z.enum(["GOOD", "LOOK", "UNKNOWN"]), summary: z.string().max(300), details: z.array(z.string().max(300)).max(9) }))
    .max(4),
});
export type Report = z.infer<typeof ReportsSchema>["reports"][number];

export type FinishedRun = { run: TestRun | null; shots: Shot[]; reports?: Report[] };

/** Browser results are saved next to the test results, under a name no test can have. */
export const browserName = (itemId: string) => `browser:${itemId}`;
const isBrowserName = (name: string) => name.startsWith(browserName(""));

/** The test machine ran submitted code, so anything there that claims to be a browser result is dropped. */
export function mergeRuns(tests: TestRun | null, browser: BrowserRun | null): TestRun | null {
  if (!tests && !browser) return null;
  return {
    loadError: tests?.loadError ?? null,
    results: [...(tests?.results ?? []).filter((r) => !isBrowserName(r.name)), ...(browser?.results ?? []).map(({ id, ...r }) => ({ name: browserName(id), ...r }))],
  };
}
