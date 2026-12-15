import { getBrand, palette } from "@/lib/config";
import { fontFaceCss } from "@/lib/render";
import { kitBrand } from "@/lib/speakerKitServer";
import { BUILT_IN } from "@/lib/speakerKitDesigns";

export const runtime = "nodejs";

// GET: the speaker kit templates (no markup) and the active brand's details the guidelines show (with its @font-face CSS for the font samples).
export async function GET() {
  const brand = await getBrand();
  const pal = palette(brand);
  return Response.json({
    templates: BUILT_IN.map(({ id, kind, name, description, best }) => ({ id, kind, name, description, best })),
    brand: {
      ...kitBrand(brand),
      info: { dates: brand.info.dates ?? "", venue: brand.info.venue ?? "", city: brand.info.city ?? "", website: brand.info.website ?? "" },
      colors: ["primary", "secondary", "accent", "dark", "light", "white"].filter((k) => pal[k]).map((k) => ({ key: k, hex: pal[k], label: brand.colors[k]?.label ?? k })),
      fontCss: (await fontFaceCss(brand)).replaceAll('url("assets/', 'url("/assets/'),
    },
  });
}
