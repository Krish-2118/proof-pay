import { z } from "zod";

/** Shape of results.json. It comes from a machine that ran untrusted code, so it's validated and capped. */
export const TestRunSchema = z.object({
  loadError: z.string().max(4000).nullable(),
  results: z
    .array(z.object({ name: z.string().max(200), passed: z.boolean(), ms: z.number(), error: z.string().max(1000).optional(), location: z.string().max(300).optional() }))
    .max(200),
});
export type TestRun = z.infer<typeof TestRunSchema>;
