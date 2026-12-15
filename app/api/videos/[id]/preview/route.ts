import { findSize, getBrand } from "@/lib/config";
import { getDesign } from "@/lib/designs";
import { originOf } from "@/lib/request";
import { getVideo } from "@/lib/video";
import { scenePage } from "@/lib/videoScenes";

export const runtime = "nodejs";

// GET ?part=intro|outro|<scene index>: one part of the video as an animated page for the editor's preview.
export async function GET(req: Request, ctx: RouteContext<"/api/videos/[id]/preview">) {
  const v = await getVideo((await ctx.params).id);
  if (!v) return new Response("Not found", { status: 404 });
  const part = new URL(req.url).searchParams.get("part") ?? "intro";
  const brand = await getBrand(v.brand);
  const base = originOf(req);
  let html: string;
  if (part === "intro") html = await scenePage(brand, { part: "intro", title: v.intro.title, subtitle: v.intro.subtitle, duration: 3.5, layout: v.intro.layout }, base);
  else if (part === "outro") html = await scenePage(brand, { part: "outro", title: v.outro.title, cta: v.outro.cta, duration: 4, layout: v.outro.layout }, base);
  else {
    const s = v.scenes[Number(part)];
    if (!s) return new Response("Not found", { status: 404 });
    const post = s.source.type === "post" ? s.source : null;
    const src = post
      ? `/api/designs/${post.designId}/thumb?variation=${post.variation ?? "light"}&size=large${post.sizeId ? `&layout=${post.sizeId}` : ""}`
      : `/${(s.source as { key: string }).key.split("/").map(encodeURIComponent).join("/")}`;
    const postSize = post ? await findSize(post.sizeId ?? (await getDesign(post.designId))?.sizeId) : null;
    const ratio = s.media ? s.media.width / s.media.height : postSize ? postSize.width / postSize.height : 0;
    const fit = s.fit !== "auto" ? s.fit : ratio && Math.abs(ratio - 1080 / 1920) < 0.12 ? "cover" : "contain";
    html =
      s.kind === "video"
        ? await scenePage(brand, { part: "overlay", headline: s.headline, subtext: s.subtext, duration: s.duration, previewVideo: src, fit, caption: v.captions }, base)
        : await scenePage(brand, { part: "image", src, fit, motion: s.motion, headline: s.headline, subtext: s.subtext, duration: s.duration, caption: v.captions }, base);
  }
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
