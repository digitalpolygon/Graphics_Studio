import { purgeFile, restoreFile, trashFileKey } from "@/lib/gallery";
import { fileResponse } from "@/lib/storage";

export const runtime = "nodejs";

// GET: the trashed file itself (for previews in the trash view).
export async function GET(_req: Request, ctx: RouteContext<"/api/gallery/trash/[id]">) {
  const key = await trashFileKey((await ctx.params).id);
  return key ? fileResponse(key) : new Response("Not found", { status: 404 });
}

// POST { action: "restore" } or { action: "purge", confirm: "DELETE" } (permanent, typed confirmation only).
export async function POST(req: Request, ctx: RouteContext<"/api/gallery/trash/[id]">) {
  const id = (await ctx.params).id;
  const b = (await req.json()) as { action: string; confirm?: string };
  try {
    if (b.action === "restore") return Response.json({ path: await restoreFile(id) });
    if (b.action === "purge") {
      if (b.confirm !== "DELETE") return Response.json({ error: "Type DELETE to confirm" }, { status: 400 });
      await purgeFile(id);
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
