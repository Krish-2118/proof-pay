import "server-only";
import { db } from "./db";

/**
 * Daily limits for the whole site. The demo has no passwords, so without these
 * a stranger could use up the owner's Gemini quota or GitHub Actions. Counted in
 * the database, because a host may run several copies of the server. Resetting
 * the demo doesn't reset the counts.
 */
const DEFAULTS = { gemini: 200, github: 40 };
type Kind = keyof typeof DEFAULTS;

/** DAILY_GEMINI_LIMIT and DAILY_GITHUB_LIMIT. Anything that isn't a whole number means the default, never "no limit". */
export function limitOf(kind: Kind) {
  const set = process.env[`DAILY_${kind.toUpperCase()}_LIMIT`] ?? "";
  return /^\d{1,6}$/.test(set) ? Number(set) : DEFAULTS[kind];
}

export const limitMessage = (what: string) => `This demo has used up today's ${what}. The limit resets at 5:30 am IST.`; // midnight UTC

/** Counts one use, or returns false if today's limit is reached. One statement, so two requests can't both take the last one. */
export async function spend(kind: Kind, now = new Date()): Promise<boolean> {
  const limit = limitOf(kind);
  if (limit < 1) return false;
  const day = now.toISOString().slice(0, 10);
  const rows = await db.$queryRaw<unknown[]>`
    INSERT INTO "DailyUsage" ("day", "kind", "count") VALUES (${day}, ${kind}, 1)
    ON CONFLICT ("day", "kind") DO UPDATE SET "count" = "DailyUsage"."count" + 1 WHERE "DailyUsage"."count" < ${limit}
    RETURNING "count"`;
  return rows.length > 0;
}
