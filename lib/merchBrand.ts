import type { Brand, FontDef } from "./config";

/**
 * The active brand as print designs and speaker kit templates use it: logo files with their fallbacks, a text
 * wordmark when the brand has no logo, font families and short facts. No Node APIs (shared by the merch and kit servers).
 */

export type LogoKey = "logoColor" | "logoWhite" | "stackedColor" | "stackedWhite" | "markColor" | "markWhite";

/** A brand font family by role (the heading font when the role is unset). */
export function fontFamily(brand: Brand, role: "heading" | "display" | "condensed" | "body") {
  const f = (brand.fonts[role] ?? brand.fonts.heading) as FontDef | string | undefined;
  return typeof f === "object" && f?.family ? f.family : "";
}

/** CSS variables --f-heading, --f-display, --f-condensed and --f-body for the brand's fonts. */
export function fontVars(brand: Brand) {
  return (["heading", "display", "condensed", "body"] as const)
    .map((r) => `--f-${r}:${fontFamily(brand, r) ? `"${fontFamily(brand, r)}",` : ""}system-ui,sans-serif;`)
    .join("");
}

/**
 * Image sources for each logo version, as `src` values for <img>. A missing white version is the colour file with a
 * `#white` marker (CSS turns it white); a missing stacked or mark version is the main logo; with no logo file at all
 * the source is a `#wm-…` marker that `wordmarks()` replaces with the brand name as text.
 */
export function brandLogos(brand: Brand): Record<LogoKey, string> {
  const l = brand.logo ?? {};
  const set = (kind: "wide" | "stacked" | "mark", color?: string, white?: string, fallback?: { color: string; white: string }) =>
    color || white
      ? { color: color ? `assets/${color}` : `#wm-${kind}-color`, white: white ? `assets/${white}` : `assets/${color}#white` }
      : (fallback ?? { color: `#wm-${kind}-color`, white: `#wm-${kind}-white` });
  const main = set("wide", l.main, l.white);
  const stacked = l.stacked || l.stackedWhite ? set("stacked", l.stacked, l.stackedWhite) : l.main ? main : set("stacked");
  const mark = l.mark || l.markWhite ? set("mark", l.mark, l.markWhite) : l.main ? main : set("mark");
  return {
    logoColor: main.color, logoWhite: main.white,
    stackedColor: stacked.color, stackedWhite: stacked.white,
    markColor: mark.color, markWhite: mark.white,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Up to two initials of the brand name, for a mark when the brand has no logo. */
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/**
 * Replaces every <img> whose source is a `#wm-<kind>-<tone>` marker with the brand name drawn as inline SVG (in the
 * brand's heading font, which an <img> couldn't load), keeping its class and style so it sits and scales like the logo
 * would: one line for the wide logo, two lines for the stacked one, the initials for the mark.
 */
export function wordmarks(html: string, brand: Brand) {
  return html.replace(/<img\b([^>]*?)\ssrc="#wm-(wide|stacked|mark)-(color|white)"([^>]*)>/g, (_m, a: string, kind: string, tone: string, b: string) => {
    const attrs = `${a} ${b}`;
    const cls = attrs.match(/\bclass="([^"]*)"/)?.[1] ?? "";
    const style = attrs.match(/\bstyle="([^"]*)"/)?.[1] ?? "";
    const fill = tone === "white" ? "#fff" : "var(--wordmark-ink,var(--c-primary,#111))";
    const font = `font-family:var(--f-heading,system-ui,sans-serif);font-weight:800;fill:${fill}`;
    const name = brand.name.trim() || "Brand";
    let lines: string[];
    if (kind === "mark") lines = [initials(name)];
    else if (kind === "stacked" && name.includes(" ")) {
      // break at the space nearest the middle
      const mid = name.length / 2;
      const at = [...name.matchAll(/ /g)].map((m) => m.index!).sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid))[0]!;
      lines = [name.slice(0, at), name.slice(at + 1)];
    } else lines = [name];
    const size = 100, lh = 116;
    const w = kind === "mark" ? 200 : Math.max(...lines.map((l) => l.length)) * size * 0.62;
    const h = kind === "mark" ? 200 : lines.length * lh;
    const text =
      kind === "mark"
        ? `<text x="100" y="100" dy=".35em" text-anchor="middle" style="${font};font-size:${lines[0]!.length > 1 ? 104 : 140}px">${esc(lines[0]!)}</text>`
        : lines
            .map((l, i) => `<text x="${kind === "stacked" ? w / 2 : 0}" y="${i * lh + size * 0.86}"${kind === "stacked" ? ` text-anchor="middle"` : ""} textLength="${Math.round(l.length * size * 0.6)}" lengthAdjust="spacingAndGlyphs" style="${font};font-size:${size}px">${esc(l)}</text>`)
            .join("");
    return `<svg class="${cls} brand-wordmark-svg" style="${style}" viewBox="0 0 ${Math.round(w)} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(name)}">${text}</svg>`;
  });
}

/** "Venue, City" (either may be missing). */
export const placeOf = (brand: Brand) => [brand.info.venue, brand.info.city].filter((x) => typeof x === "string" && x.trim()).join(", ");

/** The brand name as a hashtag (#SampleBrand). */
export const hashtagOf = (brand: Brand) => `#${brand.name.replace(/[^\p{L}\p{N}]+/gu, "")}`;

/** A lowercase file-name prefix for downloads (sample-brand). */
export const fileSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "brand";
