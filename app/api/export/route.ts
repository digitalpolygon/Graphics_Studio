import { getSettings } from "@/lib/config";
import { renderDocument } from "@/lib/render";
import { screenshot, type ImageFormat } from "@/lib/export";
import { toRenderInput, type RenderRequest } from "@/lib/request";

export const runtime = "nodejs";
export const maxDuration = 120;

// Vercel refuses responses over 4.5 MB (the user sees a bare 500), so say so instead
const LIMIT = process.env.VERCEL ? 4.4 * 1024 * 1024 : Infinity;

// POST { templateId, data, sizeId, variation, format: "png"|"jpg"|"html", scale?, filename? }
export async function POST(req: Request) {
  const body = (await req.json()) as RenderRequest & { format?: ImageFormat | "html"; scale?: number; filename?: string };
  const settings = await getSettings();
  let input, html;
  try {
    input = await toRenderInput(body, req);
    html = await renderDocument(input);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const format = body.format ?? "png";
  const name = (body.filename ?? `${body.designId ?? body.templateId}-${body.variation ?? "light"}-${input.size.width}x${input.size.height}`).replace(/[^\w.-]+/g, "-");

  if (format === "html") {
    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.html"` },
    });
  }
  let buf: Buffer;
  try {
    buf = await screenshot(html, input.size.width, input.size.height, { format, scale: body.scale ?? settings.exportScale, quality: settings.jpgQuality });
  } catch (e) {
    console.error("export failed", e);
    return Response.json({ error: `Export failed: ${(e as Error).message}` }, { status: 500 });
  }
  if (buf.length > LIMIT)
    return Response.json(
      { error: `This image is ${(buf.length / 1048576).toFixed(1)} MB, more than the live app can send (4.5 MB). Download it as JPG, or as PNG from the app on your computer.` },
      { status: 413 },
    );
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": format === "jpg" ? "image/jpeg" : "image/png",
      "Content-Disposition": `attachment; filename="${name}.${format}"`,
    },
  });
}
