import { getBrand, keys, palette } from "@/lib/config";
import { getDesign, saveDesign } from "@/lib/designs";
import { pastedHtml, stylesCss } from "@/lib/editStyles";
import { storage } from "@/lib/storage";
import { getTemplate } from "@/lib/templates";

/**
 * Turn a post into a reusable library template (templates/<id>/), or update an existing one.
 * Works for AI-written designs and for posts based on a library template; the post's current text and
 * photos become the template defaults, and canvas-editor changes (moves, colours, hidden parts, pasted
 * elements) are baked into it.
 *
 * Body: { name?, category?, updateId? }. With updateId the template is replaced in place (same id, so every
 * post using it picks up the change); its previous files are kept in templates/<id>/history/.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/designs/[id]/save-template">) {
  const d = await getDesign((await ctx.params).id);
  if (!d?.body) return Response.json({ error: "This post has no design yet" }, { status: 400 });
  const { name, category, updateId } = (await req.json().catch(() => ({}))) as { name?: string; category?: string; updateId?: string };

  const base = d.body.templateId ? await getTemplate(d.body.templateId) : null;
  if (d.body.templateId && !base) return Response.json({ error: `Template “${d.body.templateId}” no longer exists` }, { status: 400 });
  const html = base ? base.html : d.body.html;
  if (!html) return Response.json({ error: "This post has no design yet" }, { status: 400 });

  const target = updateId ? await getTemplate(updateId) : null;
  if (updateId && !target) return Response.json({ error: `Template “${updateId}” doesn't exist any more` }, { status: 400 });

  const title = name?.trim() || target?.name || d.title;
  let id = target?.id ?? (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "template");
  if (!target) while ((await getTemplate(id)) || id.startsWith("_")) id += "-2";
  const dir = `${keys.templates}/${id}`;

  // keep the previous version (never deleted automatically)
  if (target) {
    const backup = `${dir}/history/${new Date().toISOString().replace(/[:.]/g, "-")}`;
    for (const f of ["meta.json", "template.html", "style.css"]) {
      const prev = await storage.read(`${dir}/${f}`);
      if (prev) await storage.write(`${backup}/${f}`, prev);
    }
  }

  const slots = (base ? base.slots : (d.body.slots ?? [])).map((s) => ({ ...s, default: d.body!.data[s.key] ?? s.default }));
  const css = base ? base.css.replaceAll(`.tpl-${base.id}`, `.tpl-${id}`) : (d.body.css ?? "").replaceAll(`.tpl-design-${d.id}`, `.tpl-${id}`);
  const edits = stylesCss(d.styles, palette(await getBrand()));

  await storage.write(
    `${dir}/meta.json`,
    JSON.stringify(
      {
        id,
        name: title,
        category: category || target?.category || d.category || base?.category || "announcement",
        description: target?.description ?? (base ? `${base.description} (saved from “${d.title}”)` : d.prompt),
        aiHints: target?.aiHints ?? base?.aiHints ?? d.prompt,
        fields: mergeFields(base?.fields, d.fields),
        savedFrom: d.id,
        savedAt: new Date().toISOString(),
        slots,
      },
      null,
      2,
    ) + "\n",
  );
  // pasted elements become part of the template (escaped so Handlebars prints them literally)
  const pasted = pastedHtml(d.extras).replace(/\{\{/g, "\\{{");
  await storage.write(`${dir}/template.html`, pasted ? `${html}\n${pasted}\n` : html);
  await storage.write(`${dir}/style.css`, `${css}${edits ? `\n\n/* Canvas-editor changes saved with the template */\n${edits}\n` : ""}`);

  // The post now matches the template: when it was built on that same template its own edits are now part of it,
  // so clear them (otherwise they'd apply twice). Remember the template so the next save offers "update" again.
  if (d.body.templateId === id) {
    d.styles = {};
    d.extras = undefined;
    d.fields = undefined;
  }
  d.savedTemplate = id;
  await saveDesign(d);

  return Response.json({ id, name: title, updated: !!target});
}

type Field = NonNullable<import("@/lib/designs").Design["fields"]>[number];
function mergeFields(a: Field[] = [], b: Field[] = []): Field[] | undefined {
  const all = [...a.filter((f) => !b.some((x) => x.key === f.key)), ...b];
  // one link per element: a newer link on the same element replaces the older one
  const out = all.filter((f, i) => !all.slice(i + 1).some((x) => x.el === f.el && (x.leaf ?? -1) === (f.leaf ?? -1)));
  return out.length ? out : undefined;
}
