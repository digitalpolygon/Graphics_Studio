import { purgeDesigns, restoreDesign, trashDesign } from "@/lib/designs";
import { pool } from "@/lib/backup";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST { action, ids, confirm }: act on many posts at once (Posts page selection).
 * - "trash" (confirm: "yes"): move them to the Trash.
 * - "restore": bring them back from the Trash.
 * - "purge" (confirm: "DELETE"): permanently delete those in the Trash, with their thumbnails.
 */
export async function POST(req: Request) {
  const { action, ids, confirm } = (await req.json().catch(() => ({}))) as { action?: string; ids?: unknown; confirm?: string };
  const list = Array.isArray(ids) ? ids.map(String).filter((id) => /^[\w-]+$/.test(id)) : [];
  if (!list.length) return Response.json({ error: "No posts selected" }, { status: 400 });
  if (action === "trash") {
    if (confirm !== "yes") return Response.json({ error: "Confirmation required" }, { status: 400 });
    await pool(list, 6, trashDesign);
  } else if (action === "restore") {
    await pool(list, 6, restoreDesign);
  } else if (action === "purge") {
    if (confirm !== "DELETE") return Response.json({ error: "Type DELETE to confirm" }, { status: 400 });
    return Response.json({ ok: true, count: await purgeDesigns(list) });
  } else return Response.json({ error: "Unknown action" }, { status: 400 });
  return Response.json({ ok: true, count: list.length });
}
