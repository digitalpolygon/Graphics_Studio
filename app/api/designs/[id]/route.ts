import { getDesign, saveDesign, trashDesign, type Design } from "@/lib/designs";
import { cleanPastedHtml } from "@/lib/editStyles";
import { settle } from "@/lib/jobs";

export async function GET(_req: Request, ctx: RouteContext<"/api/designs/[id]">) {
  const d = await getDesign((await ctx.params).id);
  // a generation that died (app restarted) stops showing as running
  return d ? Response.json(await settle(d)) : Response.json({ error: "Not found" }, { status: 404 });
}

// PATCH { data?, styles?, sizeId?, title?, caption?, favorite?, extras?, fields? }: edits from the canvas editor / previews.
export async function PATCH(req: Request, ctx: RouteContext<"/api/designs/[id]">) {
  const d = await getDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "Not found" }, { status: 404 });
  const patch = (await req.json()) as { data?: Record<string, unknown>; styles?: Design["styles"]; sizeId?: string; title?: string; caption?: string; favorite?: boolean; extras?: Design["extras"]; fields?: Design["fields"] };
  // the AI is rebuilding the layout: canvas edits now would be overwritten by its result (title, caption and star are fine)
  if (d.pending && (patch.data || patch.styles || patch.extras || patch.fields || patch.sizeId))
    return Response.json({ error: "The AI is still working on this post. Wait for it to finish, then edit." }, { status: 409 });
  if (patch.data && d.body) d.body.data = patch.data;
  if (patch.styles) d.styles = patch.styles;
  if (patch.sizeId) d.sizeId = patch.sizeId;
  if (patch.title?.trim()) {
    d.title = patch.title.trim().slice(0, 120);
    d.titleLocked = true; // the user named it, so AI refinements keep this name
  }
  if (patch.caption !== undefined) d.caption = patch.caption;
  if (Array.isArray(patch.extras))
    d.extras = patch.extras.length
      ? patch.extras
          .filter((x) => typeof x?.html === "string" && /^paste-[\w-]+$/.test(x.id))
          .map((x) => ({ id: x.id, html: cleanPastedHtml(x.html), x: Number(x.x) || 0, y: Number(x.y) || 0, w: Number(x.w) || 10, h: Number(x.h) || 10, label: String(x.label ?? "Pasted element").slice(0, 80) }))
      : undefined;
  if (Array.isArray(patch.fields))
    d.fields = patch.fields.length
      ? patch.fields
          .filter((f) => /^[\w-]+$/.test(f?.el ?? "") && /^[a-z][\w]*$/i.test(f?.key ?? ""))
          .map((f) => ({ el: f.el, key: f.key, label: String(f.label ?? f.key).slice(0, 60), leaf: typeof f.leaf === "number" ? f.leaf : undefined }))
      : undefined;
  if (patch.favorite !== undefined) d.favorite = patch.favorite || undefined;
  await saveDesign(d);
  return Response.json(d);
}

// DELETE ?confirm=yes: moves the design to the trash (restorable). Never called automatically.
export async function DELETE(req: Request, ctx: RouteContext<"/api/designs/[id]">) {
  if (new URL(req.url).searchParams.get("confirm") !== "yes") return Response.json({ error: "Confirmation required" }, { status: 400 });
  await trashDesign((await ctx.params).id);
  return Response.json({ ok: true });
}
