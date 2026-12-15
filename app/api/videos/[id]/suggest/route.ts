import { runAI } from "@/lib/ai";
import { promptKey } from "@/lib/config";
import { getDesign } from "@/lib/designs";
import { brandPrompt, getVideo, saveVideo } from "@/lib/video";

export const runtime = "nodejs";
export const maxDuration = 300;

type Out = { intro: { title: string; subtitle: string }; scenes: { headline: string; subtext: string }[]; outro: { title: string; cta: string } };
const str = { type: "string" };

// POST { brief? }: one small AI call that writes the intro, caption and outro text (no images are sent, to save tokens).
export async function POST(req: Request, ctx: RouteContext<"/api/videos/[id]/suggest">) {
  const v = await getVideo((await ctx.params).id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  if (!v.scenes.length) return Response.json({ error: "Add some images or clips first" }, { status: 400 });
  const { brief } = (await req.json().catch(() => ({}))) as { brief?: string };

  const scenes = await Promise.all(
    v.scenes.map(async (s, i) => {
      if (s.source.type === "post") {
        const d = await getDesign(s.source.designId);
        return `${i + 1}. A finished graphic from History: "${d?.title ?? "post"}" (text on it: ${JSON.stringify(d?.body?.data ?? {}).slice(0, 400)})`;
      }
      const file = s.source.key.split("/").pop();
      return `${i + 1}. ${s.kind === "video" ? "Video clip" : "Photo"} "${file}"${s.headline ? ` (current text: ${s.headline} / ${s.subtext})` : ""}`;
    }),
  );

  try {
    const { output } = await runAI<Out>({
      systemPrompt: promptKey("video-system.md"),
      prompt: [
        await brandPrompt(v.brand),
        `# The video\nTitle: ${v.title}${brief?.trim() ? `\nWhat it's about: ${brief.trim()}` : ""}`,
        `# Scenes in order\n${scenes.join("\n")}`,
      ].join("\n\n"),
      schema: {
        type: "object",
        properties: {
          intro: { type: "object", properties: { title: str, subtitle: str }, required: ["title", "subtitle"] },
          scenes: { type: "array", items: { type: "object", properties: { headline: str, subtext: str }, required: ["headline", "subtext"] } },
          outro: { type: "object", properties: { title: str, cta: str }, required: ["title", "cta"] },
        },
        required: ["intro", "scenes", "outro"],
      },
      timeoutMs: 180_000,
      kind: "video-text",
      effort: "low",
    });
    v.intro = { ...v.intro, title: output.intro.title.trim(), subtitle: output.intro.subtitle.trim() };
    v.outro = { ...v.outro, title: output.outro.title.trim(), cta: output.outro.cta.trim() };
    v.scenes = v.scenes.map((s, i) => ({ ...s, headline: output.scenes[i]?.headline?.trim() ?? s.headline, subtext: output.scenes[i]?.subtext?.trim() ?? s.subtext }));
    return Response.json(await saveVideo(v));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
