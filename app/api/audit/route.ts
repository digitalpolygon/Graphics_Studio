import { renderDocument } from "@/lib/render";
import { snapshotWithAudit } from "@/lib/export";
import { toRenderInput, type RenderRequest } from "@/lib/request";

export const runtime = "nodejs";

// POST a render request → measured accessibility/layout issues for that variation.
export async function POST(req: Request) {
  try {
    const input = await toRenderInput((await req.json()) as RenderRequest, req);
    const { issues } = await snapshotWithAudit(await renderDocument(input), input.size.width, input.size.height);
    return Response.json({ issues });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
