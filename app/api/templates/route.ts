import { getBrand, getCategories, getSettings } from "@/lib/config";
import { listTemplates } from "@/lib/templates";

export async function GET() {
  const colors = Object.fromEntries(Object.entries((await getBrand()).colors).filter(([k]) => !k.startsWith("_")));
  return Response.json({ templates: await listTemplates(), categories: await getCategories(), settings: await getSettings(), colors });
}
