import { generateVariations } from "@/lib/merchServer";
import { PRODUCTS, type Product } from "@/lib/merch";

export const runtime = "nodejs";
export const maxDuration = 300; // the longest Vercel Hobby allows (Pro: up to 800)

// POST { product, prompt, count, baseId? } → new AI print designs (saved).
export async function POST(req: Request) {
  const { product, prompt, count, baseId } = (await req.json()) as { product: Product; prompt?: string; count?: number; baseId?: string };
  if (!PRODUCTS[product]) return Response.json({ error: "Unknown product" }, { status: 400 });
  try {
    return Response.json(await generateVariations({ product, prompt: prompt ?? "", count: Math.min(4, Math.max(1, Math.round(count ?? 3))), baseId }));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
