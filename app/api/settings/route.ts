import { deriveThemes, getSettings, promptKey, saveSettings, type Settings } from "@/lib/config";
import { storage } from "@/lib/storage";

const CREATIVE = promptKey("creative-system.md");
// every brand has these variations (derived from its colours)
const THEMES = Object.keys(deriveThemes());

export async function GET() {
  return Response.json({
    settings: await getSettings(),
    creative: (await storage.readText(CREATIVE)) ?? "",
    themes: THEMES,
  });
}

type Patch = { settings?: Settings; creative?: string };

// PUT any subset of { settings, creative }. Brand colours, fonts, details and guidelines are saved on the Brands page.
export async function PUT(req: Request) {
  const p = (await req.json()) as Patch;
  const errors: string[] = [];

  if (p.creative !== undefined) await storage.write(CREATIVE, p.creative);

  if (p.settings) {
    const s = p.settings;
    const sizes = (s.sizes ?? []).filter((z) => z.id && z.label && z.width >= 100 && z.height >= 100 && z.width <= 4000 && z.height <= 4000);
    if (!sizes.length) errors.push("Keep at least one valid size (100–4000px).");
    const variations = (s.variations ?? []).filter((v) => THEMES.includes(v));
    if (!variations.length) errors.push("Pick at least one variation.");
    if (!errors.length) {
      const current = await getSettings();
      await saveSettings({
        ...current,
        ...s,
        // the active brand is changed with the brand switcher only
        activeBrand: current.activeBrand,
        sizes: sizes.map((z) => ({ id: z.id, label: z.label, width: Math.round(z.width), height: Math.round(z.height), ...(z.kind === "blog" ? { kind: z.kind } : {}) })),
        variations,
        // the default size is for social posts (blog posts always use a blog size)
        defaultSize: sizes.some((z) => z.id === s.defaultSize && z.kind !== "blog") ? s.defaultSize : (sizes.find((z) => z.kind !== "blog") ?? sizes[0]).id,
        exportScale: Math.min(4, Math.max(1, Number(s.exportScale) || 2)),
        jpgQuality: Math.min(100, Math.max(40, Number(s.jpgQuality) || 92)),
      });
    }
  }

  if (errors.length) return Response.json({ error: errors.join(" ") }, { status: 400 });
  return GET();
}
