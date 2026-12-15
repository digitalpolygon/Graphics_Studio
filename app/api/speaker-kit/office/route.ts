import { originOf } from "@/lib/request";
import { kitParams } from "@/lib/speakerKitServer";
import { buildDocx, buildPptx } from "@/lib/speakerKitOffice";

export const runtime = "nodejs";
export const maxDuration = 120;

// GET ?t=&theme=&title=&speaker=&role= → the template as an editable file: PowerPoint for presentations, Word for documentation.
export async function GET(req: Request) {
  const { template, theme, details } = kitParams(new URL(req.url).searchParams);
  if (!template) return new Response("Not found", { status: 404 });
  try {
    const deck = template.kind === "deck";
    const file = deck ? await buildPptx(template, theme, details, originOf(req)) : await buildDocx(template, theme, details, originOf(req));
    const type = deck ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    return new Response(new Uint8Array(file), { headers: { "Content-Type": type, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("speaker kit office export failed", e);
    return new Response(`Export failed: ${(e as Error).message}`, { status: 500 });
  }
}
