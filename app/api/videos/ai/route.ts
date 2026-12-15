import crypto from "node:crypto";
import { runAI } from "@/lib/ai";
import { activeBrandId, keys, promptKey } from "@/lib/config";
import { getDesign } from "@/lib/designs";
import { brandPrompt, listVideos, getVideo, newVideo, saveVideo, type Scene } from "@/lib/video";
import { getTemplate } from "@/lib/templates";
import type { Motion } from "@/lib/videoScenes";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * "Create with AI": a whole video from posts in History, in one step.
 * - posts: each post in the chosen layout (default Story, which fills the screen; other sizes are shown whole);
 * - photos: each post's photo full screen with gentle motion and a caption card (posts without a photo are shown whole);
 * - mix: the photo with a caption, then the post itself.
 * One AI call writes the title, intro, captions and outro; motion, timing and transitions follow the style.
 */
export type Style = "posts" | "photos" | "mix";
type Body = { designIds?: string[]; variation?: string; sizeId?: string; style?: Style; brief?: string };
type Out = { title: string; intro: { title: string; subtitle: string }; scenes: { headline: string; subtext: string }[]; outro: { title: string; cta: string } };
const str = { type: "string" };
const MOTIONS: Motion[] = ["zoom-in", "pan-left", "zoom-out", "pan-right"];
const id = () => crypto.randomBytes(4).toString("hex");

export async function POST(req: Request) {
  const { designIds = [], variation = "light", sizeId = "story", style = "mix", brief = "" } = (await req.json().catch(() => ({}))) as Body;
  if (!designIds.length) return Response.json({ error: "Pick at least one post" }, { status: 400 });
  const posts = (await Promise.all(designIds.map((d) => getDesign(d)))).filter((d) => d?.body);
  if (!posts.length) return Response.json({ error: "Those posts couldn't be found" }, { status: 404 });

  // scenes in order, with what the AI needs to know about each one
  const scenes: Scene[] = [];
  const notes: string[] = [];
  for (const [i, d] of posts.entries()) {
    const data = (d!.body!.data ?? {}) as Record<string, unknown>;
    // AI-written posts keep their slots; template posts take them from the template
    const slots = d!.body!.slots ?? (d!.body!.templateId ? (await getTemplate(d!.body!.templateId))?.slots : undefined) ?? [];
    const photoSlot = slots.find((s) => s.type === "image" && typeof data[s.key] === "string" && data[s.key]);
    const photo = photoSlot ? `${keys.assets}/${String(data[photoSlot.key]).replace(/^\/+/, "")}` : null;
    const text = JSON.stringify(Object.fromEntries(Object.entries(data).filter(([k]) => k !== photoSlot?.key))).slice(0, 700);
    const post = (): Scene => ({
      id: id(), kind: "image", source: { type: "post", designId: d!.id, variation, ...(sizeId ? { sizeId } : {}) }, headline: "", subtext: "",
      // a full-screen Story stays still (zooming would crop its logo and footer)
      duration: 4.5, motion: sizeId === "story" ? "none" : "zoom-in", fit: "auto", transition: "slide",
    });
    const still = (): Scene => ({
      id: id(), kind: "image", source: { type: "asset", key: photo! }, headline: "", subtext: "",
      duration: style === "mix" ? 3 : 3.5, motion: MOTIONS[i % MOTIONS.length], fit: "cover", transition: style === "mix" ? "zoom" : "fade",
    });
    if (style !== "posts" && photo) {
      scenes.push(still());
      notes.push(`A full-screen photo from the post "${d!.title}" with no text on it: it NEEDS a caption (the place or topic as the headline, one useful fact as the subtext). Text on the post: ${text}`);
    }
    if (style === "posts" || style === "mix" || !photo) {
      scenes.push(post());
      notes.push(`The finished post "${d!.title}" shown whole (it has its own text, so leave the caption empty). Text on it: ${text}`);
    }
  }

  try {
    const brand = await activeBrandId();
    const { output } = await runAI<Out>({
      systemPrompt: promptKey("video-system.md"),
      prompt: [
        await brandPrompt(brand),
        `# The video\nA new video made from ${posts.length} post${posts.length > 1 ? "s" : ""} in History. Also give it a short title for the video list.${brief.trim() ? `\nWhat it's about: ${brief.trim()}` : ""}`,
        `# Scenes in order\n${notes.map((n, i) => `${i + 1}. ${n}`).join("\n")}`,
      ].join("\n\n"),
      schema: {
        type: "object",
        properties: {
          title: str,
          intro: { type: "object", properties: { title: str, subtitle: str }, required: ["title", "subtitle"] },
          scenes: { type: "array", items: { type: "object", properties: { headline: str, subtext: str }, required: ["headline", "subtext"] } },
          outro: { type: "object", properties: { title: str, cta: str }, required: ["title", "cta"] },
        },
        required: ["title", "intro", "scenes", "outro"],
      },
      timeoutMs: 180_000,
      kind: "video-ai",
      effort: "low",
    });

    const v = newVideo(brand, output.title.trim() || posts[0]!.title);
    v.intro = { ...v.intro, title: output.intro.title.trim(), subtitle: output.intro.subtitle.trim() };
    v.outro = { ...v.outro, title: output.outro.title.trim() || v.outro.title, cta: output.outro.cta.trim() };
    v.scenes = scenes.map((s, i) => (s.source.type === "post" ? s : { ...s, headline: output.scenes[i]?.headline?.trim() ?? "", subtext: output.scenes[i]?.subtext?.trim() ?? "" }));
    // the music uploaded for this brand's latest video that has some (remove it in the editor if it doesn't fit)
    for (const summary of await listVideos(brand)) {
      const prev = await getVideo(summary.id);
      if (prev?.music) {
        v.music = prev.music;
        break;
      }
    }
    return Response.json(await saveVideo(v));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
