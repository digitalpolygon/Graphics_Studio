import { BRAND_EXT, importBrand, peekBrand } from "@/lib/brandTransfer";

export const runtime = "nodejs";

/**
 * POST multipart { file, mode }: a .brand.zip exported from the Brands page.
 * mode "check" only reads it ({ id, name, exists }); "new" adds it as a new brand; "replace" overwrites the brand
 * with the same id (or adds it when there's none).
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  const mode = String(form.get("mode") ?? "check");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(BRAND_EXT)) return Response.json({ error: `Choose a ${BRAND_EXT} file` }, { status: 400 });
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    if (mode === "check") return Response.json(await peekBrand(buf));
    return Response.json(await importBrand(buf, mode === "replace"));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
