import { activeBrandId, brandKey, brandSlug, getBrand, getSettings, keys, listBrandIds, normalizeBrand, saveBrand, saveSettings } from "@/lib/config";
import { storage } from "@/lib/storage";

/** What the switcher and lists need: no guidelines, fonts or themes. */
async function summaries() {
  const ids = await listBrandIds();
  const brands = await Promise.all(ids.map((id) => getBrand(id)));
  return brands
    .map(({ id, name, logo, colors }) => ({ id, name, logo, colors }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// GET: every brand plus the active one.
export async function GET() {
  const brands = await summaries();
  return Response.json({ active: brands.length ? await activeBrandId() : "", brands });
}

// POST { name, copyFrom? }: add a brand (starter colours and fonts, or a copy of another brand) and make it active.
export async function POST(req: Request) {
  const { name, copyFrom } = (await req.json()) as { name?: string; copyFrom?: string };
  const title = String(name ?? "").trim().slice(0, 80);
  if (!title) return Response.json({ error: "Give the brand a name" }, { status: 400 });
  const ids = await listBrandIds();
  let id = brandSlug(title);
  for (let i = 2; ids.includes(id); i++) id = `${brandSlug(title)}-${i}`;

  const src = copyFrom && ids.includes(copyFrom) ? await getBrand(copyFrom) : null;
  const brand = src ? { ...structuredClone(src), id, name: title } : normalizeBrand(id, { name: title });
  await saveBrand(brand);
  const guidelines = src ? await storage.readText(brandKey(src.id, "guidelines.md")) : await storage.readText(keys.guidelinesDefault);
  await storage.write(brandKey(id, "guidelines.md"), guidelines ?? "");
  await saveSettings({ ...(await getSettings()), activeBrand: id });
  return Response.json({ id, active: id, brands: await summaries() });
}

// PUT { active }: switch the brand new posts are made with.
export async function PUT(req: Request) {
  const { active } = (await req.json()) as { active?: string };
  if (!active || !(await listBrandIds()).includes(active)) return Response.json({ error: "Unknown brand" }, { status: 404 });
  await saveSettings({ ...(await getSettings()), activeBrand: active });
  return Response.json({ active, brands: await summaries() });
}
