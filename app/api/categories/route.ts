import { getCategories, saveCategories, type Category } from "@/lib/config";

// PUT the full category list (add / rename / reorder). Ids stay stable so templates keep their category.
export async function PUT(req: Request) {
  const list = (await req.json()) as Category[];
  const clean = list
    .filter((c) => c.name?.trim())
    .map((c) => ({ id: c.id?.trim() || c.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name: c.name.trim() }));
  await saveCategories(clean);
  return Response.json(await getCategories());
}
