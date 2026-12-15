import { duplicateDesign } from "@/lib/designs";

export async function POST(_req: Request, ctx: RouteContext<"/api/designs/[id]/duplicate">) {
  const d = await duplicateDesign((await ctx.params).id);
  return d ? Response.json(d) : Response.json({ error: "Not found" }, { status: 404 });
}
