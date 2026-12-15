import { restoreDesign } from "@/lib/designs";

export async function POST(_req: Request, ctx: RouteContext<"/api/designs/[id]/restore">) {
  await restoreDesign((await ctx.params).id);
  return Response.json({ ok: true });
}
