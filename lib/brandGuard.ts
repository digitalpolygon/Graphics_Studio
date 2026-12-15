import { getBrand, keys, palette } from "./config";
import { storage } from "./storage";

/**
 * Enforces brand rules on AI-written html/css instead of trusting the prompt:
 * - colour literals not in the palette are snapped to the nearest palette colour (alpha kept)
 * - font families outside the brand fonts are replaced
 * - <script>, external URLs and missing asset paths are removed
 * Returns the cleaned code plus human-readable notes about what was changed.
 */
export async function guard(html: string, css: string, brandId?: string) {
  const notes: string[] = [];
  const brand = await getBrand(brandId);
  const assets = new Set((await storage.list(keys.assets)).map((e) => e.key.slice(keys.assets.length + 1)));
  const pal = palette(brand);
  const palRgb = Object.entries(pal).map(([k, hex]) => ({ k, hex, rgb: hexToRgb(hex)! }));
  const allowed = new Set(Object.values(pal).map((h) => h.toLowerCase()));
  // Black/white are allowed for shadows and overlays.
  ["#000", "#000000", "#fff", "#ffffff"].forEach((c) => allowed.add(c));

  const nearest = (rgb: number[]) =>
    palRgb.reduce((best, p) => (dist(p.rgb, rgb) < dist(best.rgb, rgb) ? p : best), palRgb[0]);

  const fixColors = (src: string) =>
    src
      .replace(/#([0-9a-f]{3,8})\b/gi, (m) => {
        if (allowed.has(m.toLowerCase())) return m;
        const rgb = hexToRgb(m);
        if (!rgb) return m;
        const n = nearest(rgb);
        notes.push(`${m} → ${n.k} ${n.hex}`);
        return rgb[3] !== undefined && rgb[3] < 1 ? rgba(n.rgb, rgb[3]) : n.hex;
      })
      .replace(/\b(rgba?|hsla?)\(([^)]*)\)/gi, (m, fn: string, args: string) => {
        const parsed = parseFn(fn, args);
        if (!parsed) return m;
        const [r, g, b, a = 1] = parsed;
        if ((r === 0 && g === 0 && b === 0) || (r === 255 && g === 255 && b === 255)) return m;
        const n = nearest([r, g, b]);
        if (dist(n.rgb, [r, g, b]) < 4) return m;
        notes.push(`${m} → ${n.k}`);
        return rgba(n.rgb, a);
      });

  const families = Object.values(brand.fonts)
    .filter((f): f is { family: string; file: string; weights: number[] } => typeof f !== "string")
    .map((f) => f.family.toLowerCase());
  const generic = ["serif", "sans-serif", "monospace", "system-ui", "inherit", "initial", "georgia", "impact", "bebas neue"];
  const fixFonts = (src: string) =>
    src.replace(/(font-family\s*:\s*)([^;}"]*(?:"[^"]*"[^;}"]*)*)/gi, (m, pre: string, val: string) => {
      if (val.includes("var(")) return m;
      const names = val.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "").toLowerCase());
      if (names.every((n) => families.includes(n) || generic.includes(n))) return m;
      notes.push(`font "${val.trim()}" → brand body font`);
      return `${pre}var(--f-body)`;
    });

  let h = html.replace(/<script[\s\S]*?<\/script>/gi, () => (notes.push("removed <script>"), ""));
  h = h.replace(/\son\w+\s*=\s*"[^"]*"/gi, "");
  // Images must come from /assets (or a Handlebars expression that resolves to one).
  h = h.replace(/(src|href)\s*=\s*"(https?:\/\/[^"]+)"/gi, (_m, attr: string, url: string) => {
    notes.push(`removed external ${attr} ${url}`);
    return `${attr}=""`;
  });
  h = h.replace(/(?:src)\s*=\s*"assets\/([^"{}]+)"/gi, (m, rel: string) => {
    if (assets.has(rel)) return m;
    notes.push(`missing asset ${rel}`);
    return 'src=""';
  });
  let c = css.replace(/@import[^;]+;/gi, () => (notes.push("removed @import"), ""));
  c = c.replace(/url\(\s*["']?(https?:[^"')]+)["']?\s*\)/gi, (_m, url: string) => (notes.push(`removed external url ${url}`), "none"));

  h = fixFonts(fixColors(h));
  c = fixFonts(fixColors(c));
  return { html: h, css: c, notes: [...new Set(notes)] };
}

function hexToRgb(hex: string): number[] | null {
  let s = hex.replace("#", "");
  if (s.length === 3 || s.length === 4) s = s.split("").map((ch) => ch + ch).join("");
  if (s.length !== 6 && s.length !== 8) return null;
  const n = parseInt(s.slice(0, 6), 16);
  const out = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (s.length === 8) out.push(parseInt(s.slice(6), 16) / 255);
  return out;
}

function parseFn(fn: string, args: string): number[] | null {
  const parts = args.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.some((p) => p.startsWith("var"))) return null;
  const num = (p: string, max: number) => (p.endsWith("%") ? (parseFloat(p) / 100) * max : parseFloat(p));
  const alpha = parts[3] !== undefined ? num(parts[3], 1) : 1;
  if (fn.toLowerCase().startsWith("rgb")) return [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255), alpha];
  // hsl → rgb
  const hh = parseFloat(parts[0]) / 360, s = num(parts[1], 1), l = num(parts[2], 1);
  const f = (n: number) => {
    const k = (n + hh * 12) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4), alpha];
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const rgba = (rgb: number[], a: number) => `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]} / ${Math.round(a * 100)}%)`;
