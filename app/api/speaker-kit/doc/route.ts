import { originOf } from "@/lib/request";
import { kitDocument, kitParams } from "@/lib/speakerKitServer";

export const runtime = "nodejs";

// GET ?t=&l=&theme=&blank=&title=&speaker=&role= → the HTML of one layout, or every layout with l=all (the preview iframes load this).
export async function GET(req: Request) {
  const { template, ...p } = kitParams(new URL(req.url).searchParams);
  if (!template) return new Response("Not found", { status: 404 });
  try {
    const doc = await kitDocument({ template, ...p, baseUrl: originOf(req) });
    return new Response(doc.html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }
}
