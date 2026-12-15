import Handlebars from "handlebars";
import QRCode from "qrcode";
import { activeBrandId, getBrand, getGuidelines, getSettings, keys, palette, promptKey, type Brand } from "./config";
import { runAI } from "./ai";
import { fontFaceCss } from "./render";
import { storage } from "./storage";
import type { CallUsage } from "./usage";
import { BUILT_IN } from "./merchDesigns";
import { brandLogos, fontFamily, fontVars, hashtagOf, placeOf, wordmarks } from "./merchBrand";
import {
  BADGE_TYPES, DEFAULT_QR, DEFAULT_SPONSOR, LANYARD_REPEAT, PRODUCTS, SAMPLE_PERSON, isLight, qrText, surfacesOf,
  type BadgeType, type Person, type Product, type Sponsor, type Surface, type SurfaceDesign, type Variation,
} from "./merch";

const STORE = `${keys.data}/merch.json`;
/** The lanyard sponsor per brand, and the AI designs (each made for one brand). */
type Store = { sponsors: Record<string, Sponsor>; variations: Variation[] };

async function getMerch(): Promise<Store> {
  const s = await storage.readJson<Partial<Store>>(STORE, {});
  return { sponsors: s.sponsors ?? {}, variations: s.variations ?? [] };
}
const saveMerch = (s: Store) => storage.writeJson(STORE, s);

/** The active brand's lanyard sponsor. */
async function sponsorOf(brandId: string, store?: Store) {
  return (store ?? (await getMerch())).sponsors[brandId] ?? DEFAULT_SPONSOR;
}

/** Each badge type's colour in this brand. */
export function typeColors(brand: Brand): Record<BadgeType, string> {
  const pal = palette(brand);
  return Object.fromEntries(Object.entries(BADGE_TYPES).map(([t, key]) => [t, pal[key] ?? pal.primary ?? "#333333"])) as Record<BadgeType, string>;
}

/** The active brand's AI designs (newest first), then the built-in designs, the sponsor and what the page needs of the brand. */
export async function listVariations() {
  const [brand, store] = await Promise.all([getBrand(), getMerch()]);
  return {
    sponsor: await sponsorOf(brand.id, store),
    variations: [...store.variations.filter((v) => !v.brand || v.brand === brand.id), ...BUILT_IN],
    brand: { id: brand.id, name: brand.name, primary: palette(brand).primary, typeColors: typeColors(brand) },
  };
}

export async function findVariation(id: string) {
  return BUILT_IN.find((v) => v.id === id) ?? (await getMerch()).variations.find((v) => v.id === id);
}

export async function setSponsor(sponsor: Sponsor) {
  const [s, id] = await Promise.all([getMerch(), activeBrandId()]);
  await saveMerch({ ...s, sponsors: { ...s.sponsors, [id]: sponsor } });
}

export async function deleteVariation(id: string) {
  const s = await getMerch();
  await saveMerch({ ...s, variations: s.variations.filter((v) => v.id !== id) });
}

export async function renameVariation(id: string, name: string) {
  const s = await getMerch();
  await saveMerch({ ...s, variations: s.variations.map((v) => (v.id === id ? { ...v, name } : v)) });
}

const rgb = (hex: string) => {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const near = (a: string, b: string) => {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!) < 90;
};

/** Removes anything that would run code; designs are layout only. */
const clean = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "");

/** A person's entry QR code as inline SVG (vector, so it prints sharp), in a dark brand colour on white, with room to scan from a phone. */
const entryQr = (text: string, dark: string) =>
  QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "Q", color: { dark: `${dark}FF`, light: "#FFFFFFFF" } });

/** A person's values for a named card: the name sized to fit (s/m/l), the QR code, the code printed under it. */
async function personData(p: Person, qrTemplate: string, dark: string) {
  const n = p.name.length;
  return { ...p, size: n > 24 ? "s" : n > 15 ? "m" : "l", qr: await entryQr(qrText(qrTemplate, p), dark) };
}

/** A scale for text of unknown length: 1 up to `fits` characters, smaller beyond, as the CSS variable --<name>-k. */
const fitK = (s: string, fits: number) => Math.min(1, fits / Math.max(1, s.length));
const longestWord = (s: string) => s.split(/\s+/).reduce((a, w) => (w.length > a.length ? w : a), "");
/** The CSS scales for the name, the tagline and the slogan (the tagline, or the name) set one word per line. */
function textScales(name: string, tagline: string, slogan: string) {
  const words = slogan.split(/\s+/).filter(Boolean).length;
  const k = {
    name: fitK(name, 10), tagline: fitK(tagline, 22), word: fitK(longestWord(name), 5),
    slogan: Math.min(fitK(longestWord(slogan), 6), 4 / Math.max(4, words)),
  };
  return Object.entries(k).map(([n, v]) => `--${n}-k:${v.toFixed(3)};`).join("");
}

type SurfaceOpts = { variation: Variation; surface: Surface; type?: BadgeType; fabric?: string; person?: Person; qrTemplate?: string; ctx?: Ctx };
/** What every surface of a brand shares, loaded once per document. */
type Ctx = { brand: Brand; sponsor: Sponsor; fonts: string };
async function loadCtx(): Promise<Ctx> {
  const brand = await getBrand();
  const [sponsor, fonts] = await Promise.all([sponsorOf(brand.id), fontFaceCss(brand)]);
  return { brand, sponsor, fonts };
}

/**
 * One printed surface as parts: the design's HTML filled in, its CSS, and the CSS variables (palette, fonts, ink, the
 * badge type's colour). A named card shows `person` (the sample until one is picked), in their own badge type.
 */
async function surfaceParts(opts: SurfaceOpts) {
  const { variation, surface } = opts;
  const spec = PRODUCTS[variation.product].surfaces[surface];
  const design = variation.surfaces[surface];
  if (!spec || !design) throw new Error("This design has no such side");
  const { brand, sponsor, fonts } = opts.ctx ?? (await loadCtx());
  const person = variation.personal ? (opts.person ?? SAMPLE_PERSON) : undefined;
  const fabric = variation.product === "idcard" ? "#FFFFFF" : (opts.fabric ?? PRODUCTS[variation.product].fabrics[0]!.hex);
  const light = isLight(fabric);
  const pal = palette(brand);
  const ink = light ? pal.primary : pal.white;
  const type = person?.type ?? opts.type ?? "Attendee";
  const colors = typeColors(brand);
  const typeColor = colors[type] ?? colors.Attendee;
  // the QR code needs a dark colour: the brand's darkest of primary and dark, or black
  const qrInk = [pal.primary, pal.dark].find((c) => c && !isLight(c)) ?? "#000000";
  const logos = brandLogos(brand);
  const tagline = String(brand.info.tagline ?? "").trim();
  const slogan = tagline || brand.name;
  const data = {
    ...logos,
    logo: light ? logos.logoColor : logos.logoWhite,
    stacked: light ? logos.stackedColor : logos.stackedWhite,
    mark: light ? logos.markColor : logos.markWhite,
    type,
    brand,
    info: brand.info,
    place: placeOf(brand),
    when: [brand.info.dates, placeOf(brand)].filter(Boolean).join(" · "),
    slogan,
    hashtag: hashtagOf(brand),
    sponsor: { ...sponsor, logo: sponsor.logo ? `assets/${sponsor.logo}` : "" },
    person: person ? await personData(person, opts.qrTemplate ?? DEFAULT_QR, qrInk) : undefined,
  };
  const html = wordmarks(clean(Handlebars.compile(design.html)(data)), brand);
  const vars = [
    ...Object.entries(pal).map(([k, v]) => `--c-${k}:${v};`),
    fontVars(brand),
    textScales(brand.name, tagline, slogan),
    `--fabric:${fabric};--ink:${ink};--wordmark-ink:${ink};--accent:${pal.accent && !near(fabric, pal.accent) ? pal.accent : ink};--type-color:${typeColor};`,
  ].join("");
  return { spec, html, css: design.css, vars, fonts, typeColor };
}

const BASE_CSS = `html,body{margin:0;background:transparent}.strap{display:flex;width:max-content}.print{position:relative;overflow:hidden;flex:none;box-sizing:border-box;font-family:var(--f-body)}.print *{box-sizing:border-box}.print img{object-fit:contain}img[src$="#white"]{filter:brightness(0) invert(1)}svg.brand-wordmark-svg{display:block;overflow:visible}`;

/**
 * The HTML document for one printed surface: exactly what the preview iframe shows and the print file screenshots.
 * The lanyard is one tile repeated `repeat` times.
 */
export async function surfaceDocument(opts: SurfaceOpts & { baseUrl: string; repeat?: number }) {
  const { spec, html, css, vars, fonts } = await surfaceParts(opts);
  const repeat = opts.surface === "lanyard" ? Math.max(1, opts.repeat ?? 1) : 1;
  return {
    spec,
    width: spec.width * repeat,
    height: spec.height,
    html: `<!doctype html>
<html><head><meta charset="utf-8">
<base href="${opts.baseUrl.replace(/\/$/, "")}/">
<style>${fonts}</style>
<style>:root{${vars}}${BASE_CSS}.print{width:${spec.width}px;height:${spec.height}px}</style>
<style>${css}</style>
</head><body><div class="strap">${Array.from({ length: repeat }, () => `<div class="print">${html}</div>`).join("")}</div></body></html>`,
  };
}

/**
 * Every person's named card as one print-ready document: one 75 × 100 mm page per side, the front and back of each
 * person in turn (for double-sided printing), or the fronts only. Text, logos and QR codes stay vector in the PDF.
 */
export async function namedCardsDocument(opts: { variation: Variation; people: Person[]; qrTemplate: string; backs: boolean; baseUrl: string }) {
  const spec = PRODUCTS.idcard.surfaces.front!;
  const sides: Surface[] = opts.backs && opts.variation.surfaces.back ? ["front", "back"] : ["front"];
  const css = new Map<Surface, string>();
  let fonts = "", vars = "";
  const pages: string[] = [];
  const ctx = await loadCtx();
  for (const person of opts.people)
    for (const surface of sides) {
      const part = await surfaceParts({ variation: opts.variation, surface, person, qrTemplate: opts.qrTemplate, ctx });
      css.set(surface, part.css);
      fonts = part.fonts;
      vars = part.vars;
      pages.push(`<section class="page side-${surface}"><div class="print" style="--type-color:${part.typeColor}">${part.html}</div></section>`);
    }
  // each side's design CSS applies only inside its own pages
  const scoped = [...css].map(([surface, c]) => c.replace(/(^|\})\s*([^{}@]+)\{/g, (_m, close: string, sel: string) => `${close}${sel.split(",").map((x) => `.side-${surface} ${x.trim()}`).join(",")}{`)).join("\n");
  const k = (75 / 25.4) * 96 / spec.width; // card canvas → 75 mm at 96 px/in
  return `<!doctype html>
<html><head><meta charset="utf-8">
<base href="${opts.baseUrl.replace(/\/$/, "")}/">
<style>${fonts}</style>
<style>:root{${vars}}${BASE_CSS}@page{size:75mm 100mm;margin:0}
.page{width:75mm;height:100mm;overflow:hidden;break-after:page}.page:last-child{break-after:auto}
.page>.print{width:${spec.width}px;height:${spec.height}px;transform:scale(${k});transform-origin:0 0}</style>
<style>${scoped}</style>
</head><body>${pages.join("")}</body></html>`;
}

export const printRepeat = (s: Surface) => (s === "lanyard" ? LANYARD_REPEAT : 1);

/** Artwork the AI may use: shared backgrounds and illustrations, and this brand's own files. */
async function assetList(brandId: string) {
  return (await storage.list(keys.assets))
    .map((e) => e.key.slice(keys.assets.length + 1))
    .filter((r) => (/^(backgrounds|illustrations)\//.test(r) || r.startsWith(`brands/${brandId}/`)) && !r.includes("/raster/") && !r.includes("/_old/") && /\.(png|svg|webp)$/i.test(r));
}

/** Asks the connected AI for `count` new print designs for a product (saved, newest first). */
export async function generateVariations(opts: { product: Product; prompt: string; count: number; baseId?: string }): Promise<{ variations: Variation[]; usage: CallUsage; notes: string[] }> {
  const { product } = opts;
  const p = PRODUCTS[product];
  const surfaces = surfacesOf(product);
  const brand = await getBrand();
  const [guidelines, settings, store, assets, base] = await Promise.all([
    getGuidelines(brand.id), getSettings(), getMerch(), assetList(brand.id), opts.baseId ? findVariation(opts.baseId) : undefined,
  ]);
  const sponsor = await sponsorOf(brand.id, store);
  const fonts = (["heading", "display", "condensed", "body"] as const).map((r) => `var(--f-${r}) = "${fontFamily(brand, r)}"`).join(", ");
  const design = { type: "object", properties: { html: { type: "string" }, css: { type: "string" } }, required: ["html", "css"] };
  const schema = {
    type: "object",
    properties: {
      variations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            description: { type: "string" },
            surfaces: { type: "object", properties: Object.fromEntries(surfaces.map((s) => [s, design])), required: surfaces },
          },
          required: ["name", "description", "surfaces"],
        },
      },
    },
    required: ["variations"],
  };
  // named cards are printed per person, not designed by the AI
  const examples = BUILT_IN.filter((v) => v.product === product && !v.personal).map((v) => ({ name: v.name, surfaces: v.surfaces }));
  const prompt = [
    guidelines.trim() && `# DESIGN GUIDELINES (read these first; they override defaults)\n${guidelines.trim()}`,
    `# Brand\n\`\`\`json\n${JSON.stringify({ name: brand.name, info: brand.info, colors: brand.colors, fonts: brand.fonts, rules: brand.rules }, null, 1)}\n\`\`\``,
    `# Product: ${p.label}\nDesign these print surfaces (the HTML canvas size is fixed; it is printed at 300 dpi):\n${surfaces
      .map((s) => {
        const x = p.surfaces[s]!;
        return `- **${s}** (${x.label}): ${x.width}×${x.height} px canvas = ${x.inches[0]}×${x.inches[1]} in${x.note ? ` (${x.note})` : ""}. ${x.transparent ? "TRANSPARENT background: only the ink is printed on the fabric; never paint a background." : "Opaque: paint the full background."}`;
      })
      .join("\n")}`,
    product === "idcard"
      ? `ID cards are 75 × 100 mm hard card stock slipped into a clear plastic sleeve that hangs from the lanyard (no punch hole; both sides show through the sleeve). They are printed in bulk, one design per badge type (${Object.keys(BADGE_TYPES).join(", ")}), so NEVER print a person's name or photo: leave clear write-on lines labelled "Name" and "Organisation" for a pen. Show the badge type with {{type}} in var(--type-color). ${sponsor.name ? `The lanyard sponsor (${sponsor.name}, "${sponsor.role}")` : "The lanyard sponsor (none set yet; designs must still work without one)"} paid for top-tier visibility, so HIGHLIGHT it on the lanyard and on both sides of the card: its logo at least 64 px tall with the "{{sponsor.role}}" label, e.g. {{#if sponsor.logo}}<img src="{{sponsor.logo}}">{{/if}}; the logo is in colour, so put it on white or a light surface. The lanyard surface is ONE tile that is repeated ${LANYARD_REPEAT}× along the strap, so make it read well when repeated.`
      : `${product === "tshirt" ? "T-shirt sleeves: leftSleeve and rightSleeve are 4 × 4 in prints on the outer arms (bottom edge towards the hem). Keep them small and deliberate, like a good team or event shirt: one detail per arm (the mark, the city and year, the hashtag, a nod to the shirt's idea), about 2 to 3 in across, centred. Never fill the square with a pattern: it looks like a stuck-on patch. " : ""}Fabric colours on offer: ${p.fabrics.map((f) => `${f.label} ${f.hex}`).join(", ")}. The same design is printed on all of them, so use var(--ink) for the main colour and var(--accent) for the highlight (they switch for dark and light fabric), and {{logo}}/{{mark}} (already the right version for the fabric).`,
    `# How a design is written
Each surface is { html, css }. The html is placed inside <div class="print"> (position:relative; overflow:hidden; sized to the canvas). Use absolute positioning or normal flow inside it, sizes in px. Handlebars values:
- Logos (image sources for <img src="…">, already the right files for this brand; give each <img> a fixed box, e.g. width AND height, and object-fit:contain, because a brand's logo can be any shape): {{logo}} {{logoColor}} {{logoWhite}} (the main, usually wide logo), {{stacked}} {{stackedColor}} {{stackedWhite}} (stacked / square version), {{mark}} {{markColor}} {{markWhite}} (the symbol alone). {{logo}}/{{stacked}}/{{mark}} pick the colour or white version for the fabric; on ID cards use the Color version on light areas and the White version on dark ones. Missing versions fall back automatically (a missing logo becomes the brand name as text), so always use them as images, never draw a logo yourself.
- Facts: {{brand.name}}, {{hashtag}}, {{info.tagline}}, {{info.website}}, {{info.dates}}, {{info.datesShort}}, {{info.venue}}, {{info.city}}, {{place}} (venue and city), {{when}} (dates · place), {{slogan}} (the tagline, or the name when there is none), {{type}}, {{sponsor.name}}, {{sponsor.role}}, {{sponsor.logo}}. ANY fact can be empty for a brand: wrap each one (and the separators around it) in {{#if …}}…{{/if}} and make sure the design still looks complete without it.
- CSS variables: --ink, --accent, --fabric, --type-color, --c-<palette key> (core keys: primary, secondary, accent, dark, light, text, muted, white), and fonts ${fonts}. Use only these font variables, never font names. The brand name's length is unknown: size big names with calc(<px> * var(--name-k)) (1 for up to 10 characters, smaller for longer names) the tagline with var(--tagline-k) (1 up to 22 characters), the name set one word per line with var(--word-k), and the slogan set one word per line (width:min-content) with var(--slogan-k).
Images and CSS masks use relative paths like assets/backgrounds/patterns/network.svg (recolour a one-colour SVG with background + mask). No scripts, no external URLs, no photos of people. Keep every element inside the canvas with a safe margin of at least 20 px. Print needs bold, simple shapes and large type: nothing thinner than 3 px, no text smaller than 18 px on the card, 36 px on garments.`,
    `# Assets you may use\n${assets.join("\n")}`,
    `# Built-in designs for this product (follow these conventions; don't copy them)\n\`\`\`json\n${JSON.stringify(examples, null, 1)}\n\`\`\``,
    base && `# Start from this design\nMake new variations of "${base.name}": keep what makes it work and explore different directions.\n\`\`\`json\n${JSON.stringify(base.surfaces, null, 1)}\n\`\`\``,
    `# Request\nMake ${opts.count} clearly different variation${opts.count === 1 ? "" : "s"} for the ${p.label}.${opts.prompt.trim() ? `\n${opts.prompt.trim()}` : ""}\nGive each a short name (2-3 words) and a one-sentence description.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const { output, usage, notes } = await runAI<{ variations: { name: string; description: string; surfaces: Partial<Record<Surface, SurfaceDesign>> }[] }>({
    systemPrompt: promptKey("merch-system.md"),
    prompt,
    schema,
    timeoutMs: 280_000,
    kind: "merch",
    effort: settings.effort?.generate,
  });
  const stamp = Date.now().toString(36);
  const made: Variation[] = output.variations
    .filter((v) => surfaces.every((s) => v.surfaces?.[s]?.html))
    .slice(0, opts.count)
    .map((v, i) => ({
      id: `ai-${stamp}-${i}`,
      product,
      source: "ai",
      name: v.name.trim() || `Variation ${i + 1}`,
      description: v.description,
      surfaces: Object.fromEntries(surfaces.map((s) => [s, { html: v.surfaces[s]!.html, css: v.surfaces[s]!.css ?? "" }])),
      prompt: opts.prompt,
      brand: brand.id,
      createdAt: new Date().toISOString(),
    }));
  if (!made.length) throw new Error("The AI didn't return a usable design. Try again or rephrase the request.");
  const fresh = await getMerch();
  await saveMerch({ ...fresh, variations: [...made, ...fresh.variations] });
  return { variations: made, usage, notes };
}
