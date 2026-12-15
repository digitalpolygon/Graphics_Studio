import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Handlebars from "handlebars";
import { FONT_ROLES, ROOT, getBrand, keys, palette, type Brand, type FontDef, type Size } from "./config";
import { storage } from "./storage";
import { defaultData, getTemplate, type Slot } from "./templates";
import { iconSvg } from "./icons";

import { pastedHtml, resolveColor, stylesCss, type BoundField, type ElStyle, type PastedElement } from "./editStyles";
export { resolveColor, type ElStyle };
export type SlotStyle = ElStyle;

/** A template held in memory (AI-generated designs) instead of a folder under /templates. */
export type InlineTemplate = { id: string; html: string; css: string; slots: Slot[] };

export type RenderInput = {
  templateId: string;
  /** The brand to render with (a post's own brand); unset = the active brand. */
  brand?: string;
  /** When set, rendered instead of looking templateId up on disk. */
  inline?: InlineTemplate;
  data?: Record<string, unknown>;
  size: Pick<Size, "width" | "height">;
  variation: string;
  /** Absolute origin used for <base href>, e.g. http://localhost:3000 */
  baseUrl: string;
  styles?: Record<string, ElStyle>;
  /** Elements pasted in from other posts (drawn on top of the design). */
  extras?: PastedElement[];
  /** Texts turned into fields in the editor (in addition to the template's own). */
  fields?: BoundField[];
};

const richText = (s: string) =>
  Handlebars.Utils.escapeExpression(s)
    .replace(/\*([^*]+)\*/g, '<span class="hl">$1</span>')
    .replace(/~([^~]+)~/g, '<s class="strike">$1</s>')
    .replace(/\r?\n/g, "<br>");

/**
 * Put a field's value into the element tagged data-el="id". With leaf, only that text-only descendant is replaced
 * (keeps the styling of pasted snapshots); otherwise the element's whole content.
 */
export function setElementText(html: string, id: string, value: string, leaf?: number): string {
  const open = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\bdata-el="${id.replace(/[^\w-]/g, "")}"[^>]*>`).exec(html);
  if (!open) return html;
  const tag = open[1].toLowerCase();
  const start = open.index + open[0].length;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, "gi");
  re.lastIndex = start;
  let depth = 1;
  let end = -1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[2]) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      end = m.index;
      break;
    }
  }
  if (end < 0) return html;
  let inner = html.slice(start, end);
  if (leaf !== undefined) {
    let i = 0;
    inner = inner.replace(/<([a-zA-Z][\w-]*)(\s[^>]*)?>([^<]*\S[^<]*)<\/\1>/g, (m, t: string, attrs = "", _txt: string) => (i++ === leaf ? `<${t}${attrs}>${richText(value)}</${t}>` : m));
  } else inner = richText(value);
  return html.slice(0, start) + inner + html.slice(end);
}

const VOID_SKIP = new Set(["br", "s", "wbr"]);

/**
 * Give every element outside inline SVGs a stable `data-el` id (slot key when it has data-slot, else e0, e1 … in
 * document order) so the canvas editor can select, move, recolour and hide anything — including decoration.
 */
export function tagElements(html: string): string {
  let i = 0;
  let svgDepth = 0;
  return html.replace(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g, (m, close: string, tag: string, attrs: string, self: string) => {
    const t = tag.toLowerCase();
    if (close) {
      if (t === "svg") svgDepth = Math.max(0, svgDepth - 1);
      return m;
    }
    if (svgDepth > 0) return m;
    if (t === "svg" && !self) svgDepth++;
    if (VOID_SKIP.has(t) || /class="(hl|strike)"/.test(attrs) || /data-el=/.test(attrs)) return m;
    const slot = /data-slot="([^"]+)"/.exec(attrs)?.[1];
    return `<${tag}${attrs} data-el="${slot ?? `e${i++}`}"${self}>`;
  });
}

// shipped with the app (not user data), so always read from the project folder
const PARTIALS = path.join(ROOT, "templates", "_partials");

function hb() {
  const h = Handlebars.create();
  const esc = Handlebars.Utils.escapeExpression;

  // Shared partials (logo lockup, social bar), read fresh so edits show up immediately.
  for (const f of fs.readdirSync(PARTIALS)) {
    const name = f.replace(/\.(svg|html)$/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (/\.(svg|html)$/.test(f)) h.registerPartial(name, fs.readFileSync(path.join(PARTIALS, f), "utf8"));
  }

  h.registerHelper("icon", (name: string) => new Handlebars.SafeString(iconSvg(String(name ?? ""))));
  h.registerHelper("asset", (p: string) => (p ? (/^(https?:|data:|\/)/.test(p) ? p : `assets/${p}`) : ""));
  h.registerHelper("eq", (a: unknown, b: unknown) => a === b);
  h.registerHelper("or", (...args: unknown[]) => args.slice(0, -1).some(Boolean));
  h.registerHelper("and", (...args: unknown[]) => args.slice(0, -1).every(Boolean));
  h.registerHelper("inc", (n: number) => Number(n) + 1);
  h.registerHelper("pad", (n: number) => String(Number(n) + 1).padStart(2, "0"));
  h.registerHelper("len", (a: unknown) => (Array.isArray(a) ? a.length : 0));
  // Whole days from today until an ISO date (min 0) — for live countdowns: {{daysUntil deadline}}
  h.registerHelper("daysUntil", (d: unknown) => {
    const end = new Date(String(d));
    if (Number.isNaN(end.getTime())) return "";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((end.getTime() - today.getTime()) / 86_400_000));
  });
  // Split a value into characters, e.g. {{#each (chars (daysUntil deadline))}} for digit tiles
  h.registerHelper("chars", (v: unknown) => String(v ?? "").split(""));
  h.registerHelper("padStart", (v: unknown, n: number) => String(v ?? "").padStart(Number(n) || 2, "0"));
  // Rich text: *word* → highlight colour, ~old~ → strikethrough, newline → <br>
  h.registerHelper("rich", (s: unknown) => {
    const out = esc(String(s ?? ""))
      .replace(/\*([^*]+)\*/g, '<span class="hl">$1</span>')
      .replace(/~([^~]+)~/g, '<s class="strike">$1</s>')
      .replace(/\r?\n/g, "<br>");
    return new Handlebars.SafeString(out);
  });
  return h;
}

const kebab = (s: string) => s.replace(/[A-Z0-9]+/g, (m) => "-" + m.toLowerCase());

export function themeCss(brand: Brand, variation: string): string {
  const pal = palette(brand);
  const themes = brand.themes ?? {};
  const theme = (themes[variation] ?? themes.light) as Record<string, string>;
  const vars = Object.entries(theme)
    .filter(([k]) => !k.startsWith("_"))
    .map(([k, v]) => (k.endsWith("Opacity") ? `--${kebab(k)}:${Number(v) / 100};` : `--${kebab(k)}:${resolveColor(v, pal)};`));
  const palVars = Object.entries(pal).map(([k, v]) => `--c-${k}:${v};`);
  // the brand's fonts per role (base.css falls back to system fonts)
  const fontVars = FONT_ROLES.map((r) => {
    const f = brand.fonts[r] as FontDef | undefined;
    return f?.family ? `--f-${r}:"${f.family}",system-ui,sans-serif;` : "";
  });
  return `:root{${palVars.join("")}}.canvas{${vars.join("")}${fontVars.join("")}}`;
}

/** sRGB relative luminance of a #RRGGBB colour (0 = black, 1 = white). */
function luminance(hex: string) {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Whether a variation has a dark background (so it needs the white logo). */
export function isDarkVariation(brand: Brand, variation: string) {
  const theme = ((brand.themes ?? {})[variation] ?? {}) as Record<string, string>;
  const bg = resolveColor(theme.bg ?? "white", palette(brand));
  return /^#[0-9a-f]{6}/i.test(bg) ? luminance(bg) < 0.35 : variation === "dark";
}

/**
 * The logos for one variation, as asset paths, with `invert` set where a white logo is missing and the colour one
 * is turned white with CSS. Templates use {{logo.src}} (wide), {{logo.stacked}} and {{logo.mark}}.
 */
export function logoFor(brand: Brand, variation: string) {
  const l = brand.logo ?? {};
  const dark = isDarkVariation(brand, variation);
  const pick = (color?: string, white?: string) => (dark ? (white ?? color) : color);
  const src = pick(l.main, l.white);
  return {
    src: src ? `assets/${src}` : "",
    stacked: pick(l.stacked ?? l.main, l.stackedWhite ?? l.white) ? `assets/${pick(l.stacked ?? l.main, l.stackedWhite ?? l.white)}` : "",
    mark: pick(l.mark ?? l.main, l.markWhite ?? l.white) ? `assets/${pick(l.mark ?? l.main, l.markWhite ?? l.white)}` : "",
    invert: dark && !l.white,
    dark,
  };
}

/** Google Fonts' latin-ext subset range (includes U+20B9 ₹). */
const EXT_RANGE =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF";

/** @font-face rules for the brand's fonts, from /assets/fonts (shipped or added on the Brands page). */
export async function fontFaceCss(brand: Brand): Promise<string> {
  const dir = `${keys.assets}/fonts`;
  const files = new Set((await storage.list(dir)).map((e) => path.posix.basename(e.key)));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of Object.values(brand.fonts)) {
    if (typeof f === "string" || seen.has(f.family)) continue;
    seen.add(f.family);
    // The per-weight files are Latin-only subsets. <File>-ext.woff2 (a variable font) adds ₹ and other currency
    // and accented glyphs, so export Chromium on Vercel, which has no system fallback fonts, doesn't draw boxes.
    // Declared after, with the same weight, so the browser treats the pair as one font and checks it first for those ranges.
    const ext = files.has(`${f.file}-ext.woff2`);
    for (const w of f.weights) {
      const file = files.has(`${f.file}-${w}.woff2`) ? `${f.file}-${w}.woff2` : `${f.file}.woff2`;
      out.push(
        `@font-face{font-family:"${f.family}";src:url("assets/fonts/${file}") format("woff2");font-weight:${w};font-style:normal;font-display:block;}`,
      );
      if (ext)
        out.push(
          `@font-face{font-family:"${f.family}";src:url("assets/fonts/${f.file}-ext.woff2") format("woff2");font-weight:${w};font-style:normal;font-display:block;unicode-range:${EXT_RANGE};}`,
        );
    }
  }
  return out.join("\n");
}

export function formatOf(w: number, h: number) {
  const r = w / h;
  if (r > 1.3) return "landscape";
  if (r < 0.7) return "story";
  if (r < 0.92) return "portrait";
  return "square";
}

/**
 * Auto-fit: a text slot whose content overflows its own box (a long speaker name, a long talk title)
 * is shrunk step by step (down to 60%) instead of being clipped. Only plain-text slots; add data-nofit to opt out.
 * Runs after fonts load in previews; exports and audits call window.__fit() themselves before measuring.
 */
const FIT_SCRIPT = (nonce: string) => `<script nonce="${nonce}">
window.__fit = function () {
  document.querySelectorAll(".canvas [data-slot]").forEach(function (el) {
    if (el.hasAttribute("data-nofit") || !el.textContent.trim()) return;
    for (var c of el.children) if (!/^(SPAN|B|STRONG|EM|I|BR|SMALL|MARK|SUP|SUB)$/.test(c.tagName)) return;
    var cs = getComputedStyle(el);
    if (cs.display === "inline" || !el.clientWidth) return;
    var clipY = cs.overflowY !== "visible" || cs.webkitLineClamp !== "none";
    var over = function () { return el.scrollWidth > el.clientWidth + 1 || (clipY && el.scrollHeight > el.clientHeight + 1); };
    var size = parseFloat(cs.fontSize), min = size * 0.6;
    for (var i = 0; i < 24 && over() && size > min; i++) { size *= 0.96; el.style.fontSize = size + "px"; }
  });
};
document.fonts.ready.then(function () { window.__fit(); });
</script>`;

/**
 * The policy every rendered design carries. AI-written and pasted markup is filtered, but a filter can miss something,
 * and previews run in the app's own origin (the editor reaches into them): so only our own script (with this render's
 * nonce) may run, nothing may be fetched or posted, and images, fonts and media come only from the app.
 */
function csp(baseUrl: string, nonce?: string) {
  let self = "'self'";
  try {
    self = new URL(baseUrl).origin;
  } catch {}
  const script = nonce ? `'nonce-${nonce}'` : "'none'";
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${script}; style-src 'unsafe-inline' ${self}; img-src ${self} data: blob:; font-src ${self} data:; media-src ${self} data: blob:; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri ${self}">`;
}

/**
 * Several pages that share one stylesheet (the slides of a deck, the pages of a document) as one HTML document:
 * each page is its own brand canvas, and printed to PDF each canvas is one page.
 */
export async function renderPages(input: {
  id: string;
  css: string;
  pages: { html: string; data?: Record<string, unknown> }[];
  data: Record<string, unknown>;
  size: Pick<Size, "width" | "height">;
  variation: string;
  baseUrl: string;
  brand?: string;
}): Promise<string> {
  const brand = await getBrand(input.brand);
  const { width, height } = input.size;
  const h = hb();
  const format = formatOf(width, height);
  const canvases = input.pages.map(
    (p) =>
      `<div class="canvas tpl-${input.id}" data-template="${input.id}" data-theme="${input.variation}" data-format="${format}" style="--w:${width}px;--h:${height}px">
${h.compile(p.html)({ ...input.data, ...p.data, brand, logo: logoFor(brand, input.variation), variation: input.variation })}
</div>`,
  );
  const baseCss = fs.readFileSync(path.join(PARTIALS, "base.css"), "utf8");
  return `<!doctype html>
<html><head><meta charset="utf-8">
${csp(input.baseUrl)}
<base href="${input.baseUrl.replace(/\/$/, "")}/">
<meta name="viewport" content="width=${width}">
<style>${await fontFaceCss(brand)}</style>
<style>${themeCss(brand, input.variation)}</style>
<style>${baseCss}</style>
<style>html,body{width:${width}px;height:auto;overflow:hidden}@page{size:${width}px ${height}px;margin:0}.canvas+.canvas{break-before:page}</style>
<style>${input.css}</style>
</head>
<body>
${canvases.join("\n")}
</body></html>`;
}

export async function renderDocument(input: RenderInput): Promise<string> {
  const tpl = input.inline ? { ...input.inline, name: input.inline.id } : await getTemplate(input.templateId);
  if (!tpl) throw new Error(`Unknown template: ${input.templateId}`);
  const brand = await getBrand(input.brand);
  const pal = palette(brand);
  const { width, height } = input.size;
  const data = { ...defaultData(tpl), ...(input.data ?? {}) };

  const h = hb();
  const body = tagElements(h.compile(tpl.html, { noEscape: false })({ ...data, brand, logo: logoFor(brand, input.variation), variation: input.variation }));
  let content = `${body}\n${pastedHtml(input.extras)}`;
  for (const f of [...((tpl as { fields?: BoundField[] }).fields ?? []), ...(input.fields ?? [])]) {
    const v = data[f.key];
    if (typeof v === "string") content = setElementText(content, f.el, v, f.leaf);
  }
  const baseCss = fs.readFileSync(path.join(PARTIALS, "base.css"), "utf8");
  const format = formatOf(width, height);
  const nonce = crypto.randomBytes(12).toString("base64");

  return `<!doctype html>
<html><head><meta charset="utf-8">
${csp(input.baseUrl, nonce)}
<base href="${input.baseUrl.replace(/\/$/, "")}/">
<meta name="viewport" content="width=${width}">
<style>${await fontFaceCss(brand)}</style>
<style>${themeCss(brand, input.variation)}</style>
<style>${baseCss}</style>
<style>${tpl.css}</style>
<style id="edit-styles">${stylesCss(input.styles, pal)}</style>
</head>
<body>
<div class="canvas tpl-${tpl.id}" data-template="${tpl.id}" data-theme="${input.variation}" data-format="${format}" style="--w:${width}px;--h:${height}px">
${content}
</div>
${FIT_SCRIPT(nonce)}
</body></html>`;
}
