import { getBrand, type Brand } from "./config";
import { brandLogos, fileSlug, fontFamily, placeOf, wordmarks } from "./merchBrand";
import { renderPages } from "./render";
import { BUILT_IN, KIT_BASE, LAYOUTS } from "./speakerKitDesigns";
import { KINDS, MODE_CSS, SAMPLE, type Details, type KitBrand, type KitMode, type KitTemplate, type Theme } from "./speakerKit";

export const findKitTemplate = (id: string) => BUILT_IN.find((t) => t.id === id);

/**
 * The HTML of some layouts of a template ("all" = every layout in order): exactly what the preview iframe shows and
 * the PNG / PDF / PowerPoint / Word exports render.
 */
export async function kitDocument(opts: { template: KitTemplate; layout: string; theme: Theme; mode?: KitMode; details?: Details; baseUrl: string }) {
  const { template } = opts;
  const kind = KINDS[template.kind];
  const layouts = opts.layout === "all" ? kind.layouts : kind.layouts.filter((l) => l.id === opts.layout);
  if (!layouts.length) throw new Error("This template has no such layout");
  const d = opts.details ?? {};
  const brand = await getBrand();
  const html = await renderPages({
    id: template.id,
    css: `${KIT_BASE[template.kind]}\n${template.css}\n${MODE_CSS[opts.mode ?? "sample"]}`,
    pages: layouts.map((l) => ({
      html: `<div class="page l-${l.id} ${l.cover ? "cover" : "inner"}">${template.frames[l.id] ?? (l.cover ? template.frames.cover : template.frames.inner)}${LAYOUTS[template.kind][l.id]}</div>`,
      data: { n: String(kind.layouts.indexOf(l) + 1).padStart(2, "0") },
    })),
    data: {
      title: d.title?.trim() || SAMPLE.title,
      speaker: d.speaker?.trim() || SAMPLE.speaker,
      role: d.role?.trim() || SAMPLE.role,
      // logo sources: a missing white file is the colour one marked #white; no logo at all becomes the name as text
      kit: brandLogos(brand),
      place: placeOf(brand),
    },
    size: kind,
    variation: opts.theme,
    baseUrl: opts.baseUrl,
    brand: brand.id,
  });
  return { html: wordmarks(html, brand), width: kind.width, height: kind.height, scale: kind.scale, layouts };
}

/** The template, layout, theme and options from a /api/speaker-kit query string. */
export function kitParams(q: URLSearchParams) {
  return {
    template: findKitTemplate(q.get("t") ?? ""),
    layout: q.get("l") ?? "all",
    theme: (q.get("theme") === "dark" ? "dark" : "light") as Theme,
    mode: (q.get("blank") === "1" ? "blank" : "sample") as KitMode,
    details: { title: q.get("title") ?? undefined, speaker: q.get("speaker") ?? undefined, role: q.get("role") ?? undefined },
  };
}

/** The brand facts the speaker guidelines mention. */
export const kitBrand = (brand: Brand): KitBrand => ({
  name: brand.name,
  slug: fileSlug(brand.name),
  fonts: { heading: fontFamily(brand, "heading"), display: fontFamily(brand, "display"), body: fontFamily(brand, "body") },
});
