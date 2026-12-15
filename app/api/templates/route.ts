import { getBrand, getCategories, getSettings } from "@/lib/config";
import { listTemplates } from "@/lib/templates";

export async function GET() {
  const [brand, templates, categories, settings] = await Promise.all([getBrand(), listTemplates(), getCategories(), getSettings()]);
  const colors = Object.fromEntries(Object.entries(brand.colors).filter(([k]) => !k.startsWith("_")));
  return Response.json({ templates, categories, settings, colors });
}
