import { purgeDesign } from "@/lib/designs";

// POST { confirm: "DELETE" }: permanently removes a design that is already in the trash.
export async function POST(req: Request, ctx: RouteContext<"/api/designs/[id]/purge">) {
  const { confirm } = (await req.json().catch(() => ({}))) as { confirm?: string };
  if (confirm !== "DELETE") return Response.json({ error: 'Type DELETE to confirm' }, { status: 400 });
  await purgeDesign((await ctx.params).id);
  return Response.json({ ok: true });
}
