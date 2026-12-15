import { getGuidelines, promptKey } from "@/lib/config";
import { getDesign, saveDesign } from "@/lib/designs";
import { runAI } from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST: ask the AI for a social caption for an existing design (uses the design guidelines' tone of voice).
export async function POST(_req: Request, ctx: RouteContext<"/api/designs/[id]/caption">) {
  const d = await getDesign((await ctx.params).id);
  if (!d?.body) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const { output, usage } = await runAI<{ caption: string }>({
      systemPrompt: promptKey("caption-system.md"),
      prompt: [
        `# DESIGN GUIDELINES\n${await getGuidelines()}`,
        `# The graphic\nTitle: ${d.title}\nOriginal request: ${d.prompt}\nText on the graphic: ${JSON.stringify(d.body.data)}`,
        d.caption ? `# Current caption (write a better alternative)\n${d.caption}` : "",
      ].filter(Boolean).join("\n\n"),
      schema: { type: "object", properties: { caption: { type: "string" } }, required: ["caption"] },
      timeoutMs: 120_000,
      kind: "caption",
      designId: d.id,
    });
    d.caption = output.caption.trim();
    d.usage = [...(d.usage ?? []), usage];
    await saveDesign(d);
    return Response.json(d);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
