import JSZip from "jszip";
import { findSize, getSettings } from "@/lib/config";
import { getDesign, inlineOf } from "@/lib/designs";
import { kindOf, sizesFor } from "@/lib/postKind";
import { renderDocument } from "@/lib/render";
import { screenshot } from "@/lib/export";
import { originOf } from "@/lib/request";
import { pool } from "@/lib/backup";
import { hosted } from "@/lib/host";

export const runtime = "nodejs";
export const maxDuration = 300;

// GET ?sizes=current|all&format=png|jpg: every variation (× every size of its kind) of a design in one ZIP, plus the caption.
export async function GET(req: Request, ctx: RouteContext<"/api/designs/[id]/zip">) {
  const d = await getDesign((await ctx.params).id);
  if (!d?.body) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const format = q.get("format") === "jpg" ? "jpg" : "png";
  const settings = await getSettings();
  const sizes = q.get("sizes") === "all" ? sizesFor(settings.sizes, kindOf(d)) : [await findSize(q.get("size") ?? d.sizeId, kindOf(d))];
  const slug = d.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || d.id;

  const zip = new JSZip();
  const body = d.body;
  const jobs = sizes.flatMap((size) => settings.variations.map((variation) => ({ size, variation })));
  await pool(jobs, hosted ? 2 : 4, async ({ size, variation }) => {
    const html = await renderDocument({ brand: d.brand, templateId: body.templateId ?? "", inline: inlineOf(d), data: body.data, size, variation, baseUrl: originOf(req), styles: d.styles, extras: d.extras, fields: d.fields });
    const img = await screenshot(html, size.width, size.height, { format, scale: settings.exportScale, quality: settings.jpgQuality });
    const folder = sizes.length > 1 ? `${size.label.replace(/[^\w]+/g, "-")}-${size.width}x${size.height}/` : "";
    zip.file(`${folder}${slug}-${variation}-${size.width}x${size.height}.${format}`, img);
  });
  if (d.caption) zip.file("caption.txt", d.caption);
  const buf = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${slug}${sizes.length > 1 ? "-all-sizes" : ""}.zip"` },
  });
}
