import { keys, type FontDef } from "./config";
import { storage } from "./storage";

/** The font library every brand picks from: self-hosted files in /assets/fonts, listed in fonts.json. */
const INDEX = `${keys.assets}/fonts/fonts.json`;
const WEIGHTS = [300, 400, 500, 600, 700, 800, 900];
// Google Fonts serves woff2 only to browsers it recognises
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export const listFonts = () => storage.readJson<FontDef[]>(INDEX, []);

/**
 * Downloads a Google Font (Latin subset, every weight it has from 300 to 900) into /assets/fonts and adds it to the
 * library, so exports never depend on the network. Returns the font as it's now listed.
 */
export async function addGoogleFont(name: string): Promise<FontDef> {
  const family = name.trim().replace(/\s+/g, " ");
  if (!/^[\w ]{2,60}$/.test(family)) throw new Error("Type a font name as it appears on fonts.google.com, e.g. Open Sans");
  const fonts = await listFonts();
  const known = fonts.find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (known) return known;

  const file = family.replace(/ /g, "");
  const weights: number[] = [];
  let realName = family;
  for (const w of WEIGHTS) {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${w}&display=block`, { headers: { "User-Agent": UA } });
    if (!css.ok) continue; // that weight doesn't exist
    const text = await css.text();
    // one @font-face per subset, each after a /* subset */ comment: take the Latin one
    const block = /\/\*\s*latin\s*\*\/\s*@font-face\s*{([^}]*)}/.exec(text)?.[1] ?? /@font-face\s*{([^}]*)}/.exec(text)?.[1];
    const url = block && /url\((https:[^)]+\.woff2)\)/.exec(block)?.[1];
    if (!url) continue;
    realName = /font-family:\s*'([^']+)'/.exec(block)?.[1] ?? realName;
    const res = await fetch(url);
    if (!res.ok) continue;
    await storage.write(`${keys.assets}/fonts/${file}-${w}.woff2`, Buffer.from(await res.arrayBuffer()));
    weights.push(w);
  }
  if (!weights.length) throw new Error(`“${family}” wasn't found on Google Fonts. Check the spelling (e.g. Open Sans, Playfair Display).`);
  const font: FontDef = { family: realName, file, weights };
  await storage.writeJson(INDEX, [...fonts, font].sort((a, b) => a.family.localeCompare(b.family)));
  return font;
}
