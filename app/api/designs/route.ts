import { activeBrandId, findSize } from "@/lib/config";
import { listDesigns, listTrash, newDesign, saveDesign } from "@/lib/designs";
import { defaultData, getTemplate } from "@/lib/templates";

// GET ?trash=1 lists the trash instead. Only the active brand's posts, unless ?brand=all (or another brand's id).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const trash = q.get("trash") === "1";
  const active = await activeBrandId();
  const want = q.get("brand") ?? active;
  const mine = <T extends { brand?: string }>(list: T[]) => (want === "all" ? list : list.filter((d) => (d.brand ?? active) === want));
  const [designs, trashed] = await Promise.all([trash ? null : listDesigns(), listTrash()]);
  return Response.json({ designs: mine(designs ?? trashed), trashCount: mine(trashed).length });
}

// POST { templateId, sizeId? } — start a new design from a library template (opens in the editor).
export async function POST(req: Request) {
  const { templateId, sizeId } = (await req.json()) as { templateId: string; sizeId?: string };
  const t = await getTemplate(templateId);
  if (!t) return Response.json({ error: "Unknown template" }, { status: 404 });
  const d = newDesign(`From template: ${t.name}`, (await findSize(sizeId)).id, await activeBrandId());
  d.title = t.name;
  d.category = t.category;
  d.body = { templateId: t.id, data: defaultData(t) };
  d.messages.push({ role: "assistant", text: `Started from the “${t.name}” template. Edit it on the canvas or describe changes here.`, at: new Date().toISOString() });
  await saveDesign(d);
  return Response.json(d);
}
