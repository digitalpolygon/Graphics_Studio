import { renderDocument } from "@/lib/render";
import { toRenderInput, type RenderRequest } from "@/lib/request";

// POST a template + data, get back the full HTML document (used for previews and HTML download).
export async function POST(req: Request) {
  const body = (await req.json()) as RenderRequest;
  try {
    return new Response(await renderDocument(await toRenderInput(body, req)), { headers: { "Content-Type": "text/html; charset=utf-8" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
