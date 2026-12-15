import { getDesign, saveDesign } from "@/lib/designs";

// Restore the previous version of the graphic.
export async function POST(_req: Request, ctx: RouteContext<"/api/designs/[id]/undo">) {
  const d = await getDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "Not found" }, { status: 404 });
  const prev = d.versions.pop();
  if (prev) {
    d.body = prev;
    d.messages.push({ role: "assistant", text: "Restored the previous version.", at: new Date().toISOString() });
    await saveDesign(d);
  }
  return Response.json(d);
}
