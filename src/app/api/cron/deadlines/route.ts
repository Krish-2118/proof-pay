import { timingSafeEqual } from "node:crypto";
import { processDeadlines } from "@/server/workflow";

/** Call this every few minutes from a scheduler, with "Authorization: Bearer <CRON_SECRET>". */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { done, errors } = await processDeadlines();
  if (errors.length) console.error("[deadlines]", errors);
  return Response.json({ done: done.length, errors: errors.length });
}
