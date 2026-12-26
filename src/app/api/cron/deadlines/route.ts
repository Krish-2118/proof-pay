import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { processDeadlines, suggestMissing } from "@/server/deadlines";

/** Call this every few minutes from a scheduler, with "Authorization: Bearer <CRON_SECRET>". */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { done, errors } = await processDeadlines();
  if (errors.length) console.error("[deadlines]", errors);
  after(() => suggestMissing()); // Gemini can be slow, and the scheduler needn't wait
  return Response.json({ done: done.length, errors: errors.length });
}
