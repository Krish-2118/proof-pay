import { currentUser } from "@/server/auth";
import { partyOf } from "@/server/access";
import { db } from "@/server/db";

/** One screenshot, only for the people on that job. Everyone else gets the same 404 as for a wrong id. */
export async function GET(_request: Request, ctx: RouteContext<"/api/screenshots/[id]">) {
  const { id } = await ctx.params;
  const user = await currentUser();
  const missing = () => new Response("Not found", { status: 404 });
  if (!user) return missing();
  const shot = await db.screenshot.findUnique({ where: { id }, select: { image: true, item: { select: { milestone: { select: { job: true } } } } } });
  if (!shot || !partyOf(shot.item.milestone.job, user)) return missing();
  return new Response(shot.image, {
    headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, max-age=3600" },
  });
}
