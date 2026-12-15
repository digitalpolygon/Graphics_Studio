import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config";

// Line icons come from lucide-static, social logos from simple-icons.
// Both are recoloured through currentColor, so they follow the theme.
const LUCIDE = path.join(ROOT, "node_modules", "lucide-static", "icons");
const SIMPLE = path.join(ROOT, "node_modules", "simple-icons", "icons");

const LINKEDIN =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z"/></svg>';

const BRANDS = new Set(["x", "mastodon", "instagram", "facebook", "github", "youtube", "tiktok", "threads", "bluesky", "discord", "whatsapp", "pinterest"]);
const cache = new Map<string, string>();

export function iconSvg(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  let svg = "";
  if (name === "linkedin") {
    svg = LINKEDIN.replace("<svg ", '<svg class="icon icon-brand" fill="currentColor" ');
  } else if (BRANDS.has(name) && fs.existsSync(path.join(SIMPLE, `${name}.svg`))) {
    svg = fs
      .readFileSync(path.join(SIMPLE, `${name}.svg`), "utf8")
      .replace("<svg ", '<svg class="icon icon-brand" fill="currentColor" ')
      .replace(/<title>.*?<\/title>/, "");
  } else if (fs.existsSync(path.join(LUCIDE, `${name}.svg`))) {
    svg = fs
      .readFileSync(path.join(LUCIDE, `${name}.svg`), "utf8")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s(width|height)="24"/g, "")
      .replace(/class="[^"]*"/, 'class="icon"');
  }
  cache.set(name, svg);
  return svg;
}

export function iconExists(name: string) {
  return name === "linkedin" || fs.existsSync(path.join(LUCIDE, `${name}.svg`)) || BRANDS.has(name);
}
