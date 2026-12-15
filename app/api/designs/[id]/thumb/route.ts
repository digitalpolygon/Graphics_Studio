import { findSize, getSettings, keys } from "@/lib/config";
import { getDesign, inlineOf } from "@/lib/designs";
import { renderDocument } from "@/lib/render";
import { screenshot } from "@/lib/export";
import { originOf } from "@/lib/request";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";

// GET ?variation=light[&size=large][&layout=<size id>]: JPEG thumbnail for the Posts page (480 px; "large" 1080 px wide for the
// video editor's preview), optionally in another layout (e.g. "story"); cached per design version (older ones are removed).
export async function GET(req: Request, ctx: RouteContext<"/api/designs/[id]/thumb">) {
  const d = await getDesign((await ctx.params).id);
  if (!d?.body) return new Response("Not found", { status: 404 });
  const variation = new URL(req.url).searchParams.get("variation") ?? (await getSettings()).variations[0];
  const large = new URL(req.url).searchParams.get("size") === "large";
  const layout = new URL(req.url).searchParams.get("layout")?.replace(/[^\w-]/g, "") || "";
  const prefix = `${keys.data}/thumbs/${d.id}-${large ? "L" : ""}${layout ? `${layout}-` : ""}${variation.replace(/[^\w-]/g, "")}-`;
  const key = `${prefix}${d.updatedAt.replace(/[:.]/g, "")}.jpg`;
  let img = await storage.read(key);
  if (!img) {
    try {
      const size = await findSize(layout || d.sizeId, d.kind);
      const html = await renderDocument({ brand: d.brand, templateId: d.body.templateId ?? "", inline: inlineOf(d), data: d.body.data, size, variation, baseUrl: originOf(req), styles: d.styles, extras: d.extras, fields: d.fields });
      img = await screenshot(html, size.width, size.height, { format: "jpg", quality: 82, scale: large ? 1080 / size.width : 480 / Math.max(size.width, size.height) });
    } catch (e) {
      // shown when the thumbnail URL is opened directly, so a failing browser is easy to diagnose
      console.error("thumbnail failed", e);
      return new Response(`Thumbnail failed: ${(e as Error).message}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    await storage.write(key, img);
    const stale = (await storage.list(`${keys.data}/thumbs`)).filter((e) => e.key.startsWith(prefix) && e.key !== key).map((e) => e.key);
    await storage.remove(stale);
  }
  return new Response(new Uint8Array(img), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "max-age=31536000, immutable" } });
}
