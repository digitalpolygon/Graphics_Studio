import { listBrandIds } from "@/lib/config";
import { exportBrand } from "@/lib/brandTransfer";

// GET: the brand as a .brand.zip download (settings, instructions and their history, logos and fonts).
export async function GET(_req: Request, ctx: RouteContext<"/api/brands/[id]/export">) {
  const { id } = await ctx.params;
  if (!(await listBrandIds()).includes(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const { name, zip } = await exportBrand(id);
  return new Response(new Uint8Array(zip), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
