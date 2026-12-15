import { pdf, screenshot } from "@/lib/export";
import { originOf } from "@/lib/request";
import { kitDocument, kitParams } from "@/lib/speakerKitServer";

export const runtime = "nodejs";
export const maxDuration = 120;

// GET ?t=&l=&theme=&blank=&format=png|pdf → one layout as a PNG (slides at 1920 × 1080, A4 pages at 2×), or a PDF of the layouts.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const { template, ...p } = kitParams(q);
  if (!template) return new Response("Not found", { status: 404 });
  const format = q.get("format") === "pdf" ? "pdf" : "png";
  if (format === "png" && p.layout === "all") return new Response("Pick one layout for a PNG", { status: 400 });
  try {
    const doc = await kitDocument({ template, ...p, baseUrl: originOf(req) });
    const file =
      format === "pdf"
        ? await pdf(doc.html, doc.width, doc.height)
        : await screenshot(doc.html, doc.width, doc.height, { format: "png", scale: doc.scale });
    return new Response(new Uint8Array(file), { headers: { "Content-Type": format === "pdf" ? "application/pdf" : "image/png", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("speaker kit export failed", e);
    return new Response(`Export failed: ${(e as Error).message}`, { status: 500 });
  }
}
