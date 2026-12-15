import crypto from "node:crypto";
import path from "node:path";
import JSZip from "jszip";
import { brandKey, brandSlug, getBrand, keys, listBrandIds, type Brand, type BrandLogos, type FontDef } from "./config";
import { listFonts } from "./fonts";
import { storage } from "./storage";

/**
 * Brand files (.brand.zip): one brand with everything it needs, to move it between computers or from this computer
 * to the live app (Brands → Export / Import).
 *
 * Layout: brand.json and guidelines.md as saved, history/ (previous guidelines), logos/<file> (the brand's logo
 * files) and fonts/<file> (the files of the fonts it uses), plus studio-brand.json with the format, the brand's id
 * and name, its fonts and a SHA-256 checksum per file.
 */
export const BRAND_EXT = ".brand.zip";
const MANIFEST = "studio-brand.json";
const FORMAT = "studio-brand";
const VERSION = 1;
const MAX_BYTES = 50 * 1024 ** 2;

type ManifestFile = { path: string; size: number; sha256: string };
type Manifest = { format: typeof FORMAT; version: number; exportedAt: string; id: string; name: string; fonts: FontDef[]; files: ManifestFile[] };
export type BrandImport = { id: string; name: string; replaced: boolean; fonts: string[] };

const sha256 = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");
/** A plain file name (no folders, nothing hidden). */
const safeName = (n: string) => /^[\w][\w.-]*$/.test(n) && !n.includes("..");

/** The brand as a .brand.zip: its file name and contents. */
export async function exportBrand(id: string): Promise<{ name: string; zip: Buffer }> {
  const brand = await getBrand(id);
  const zip = new JSZip();
  const files: ManifestFile[] = [];
  const add = (p: string, body: Uint8Array) => {
    files.push({ path: p, size: body.length, sha256: sha256(body) });
    zip.file(p, body);
  };

  const raw = await storage.read(brandKey(id));
  if (!raw) throw new Error("Brand not found");
  add("brand.json", raw);
  const guidelines = await storage.read(brandKey(id, "guidelines.md"));
  if (guidelines) add("guidelines.md", guidelines);
  for (const e of await storage.list(brandKey(id, "history"))) {
    const body = await storage.read(e.key);
    if (body && safeName(path.posix.basename(e.key))) add(`history/${path.posix.basename(e.key)}`, body);
  }
  // each logo file once, under its own name
  for (const p of new Set(Object.values(brand.logo).filter((v): v is string => !!v))) {
    const body = await storage.read(`${keys.assets}/${p}`);
    if (body) add(`logos/${path.posix.basename(p)}`, body);
  }
  // the fonts it uses, with every file of theirs (per weight and the -ext subset)
  const used = [...new Map(Object.values(brand.fonts).filter((f): f is FontDef => typeof f !== "string").map((f) => [f.family, f])).values()];
  const fontFiles = (await storage.list(`${keys.assets}/fonts`)).map((e) => path.posix.basename(e.key));
  for (const f of used)
    for (const name of fontFiles.filter((n) => n === `${f.file}.woff2` || n.startsWith(`${f.file}-`))) {
      const body = await storage.read(`${keys.assets}/fonts/${name}`);
      if (body) add(`fonts/${name}`, body);
    }

  const manifest: Manifest = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), id, name: brand.name, fonts: used, files };
  zip.file(MANIFEST, JSON.stringify(manifest, null, 2));
  return { name: `${id}${BRAND_EXT}`, zip: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } }) };
}

/** Reads and checks a .brand.zip (every file listed, with a matching checksum) without changing anything. */
async function open(buf: Uint8Array) {
  if (buf.length > MAX_BYTES) throw new Error("A brand file can't be larger than 50 MB.");
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error(`This file isn't a valid ZIP. Choose a ${BRAND_EXT} file exported from the Brands page.`);
  }
  let m: Manifest | undefined;
  try {
    m = JSON.parse((await zip.file(MANIFEST)?.async("string")) ?? "");
  } catch {}
  if (!m || m.format !== FORMAT || !Array.isArray(m.files)) throw new Error(`This isn't a brand file (no valid ${MANIFEST}).`);
  if (!Number.isInteger(m.version) || m.version > VERSION) throw new Error(`This brand was exported by a newer version of the app (format ${m.version}). Update the app first.`);
  const bodies = new Map<string, Uint8Array>();
  for (const f of m.files) {
    const [dir, name, extra] = String(f.path).split("/");
    const ok =
      extra === undefined &&
      (name === undefined
        ? ["brand.json", "guidelines.md"].includes(dir)
        : ["history", "logos", "fonts"].includes(dir) && safeName(name) && (dir !== "logos" || /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(name)) && (dir !== "fonts" || /\.(woff2?|ttf|otf)$/i.test(name)));
    if (!ok) throw new Error(`The brand file contains a file the app doesn't accept: ${String(f.path).slice(0, 120)}`);
    const body = await zip.file(f.path)?.async("uint8array");
    if (!body || sha256(body) !== f.sha256) throw new Error(`${f.path} is missing or damaged in the brand file.`);
    bodies.set(f.path, body);
  }
  if (!bodies.has("brand.json")) throw new Error("The brand file has no brand.json.");
  return { manifest: m, bodies };
}

/** What importing this file would do: its brand, and whether a brand with the same id already exists here. */
export async function peekBrand(buf: Uint8Array) {
  const { manifest } = await open(buf);
  return { id: manifest.id, name: manifest.name, exists: (await listBrandIds()).includes(manifest.id) };
}

/**
 * Adds the brand in a .brand.zip. With replace, a brand with the same id is overwritten (e.g. pushing an updated
 * brand from this computer to the live app); otherwise it's added as a new brand next to it.
 * Logos go to assets/brands/<id>/, fonts this app doesn't have yet to assets/fonts/ (existing fonts are kept).
 */
export async function importBrand(buf: Uint8Array, replace: boolean): Promise<BrandImport> {
  const { manifest, bodies } = await open(buf);
  const ids = await listBrandIds();
  const base = brandSlug(manifest.id);
  let id = base;
  const replaced = replace && ids.includes(base);
  if (!replaced) for (let i = 2; ids.includes(id); i++) id = `${base}-${i}`;

  const brand = JSON.parse(Buffer.from(bodies.get("brand.json")!).toString("utf8")) as Partial<Brand>;
  if (!replaced && id !== base) brand.name = `${brand.name ?? manifest.name} (imported)`;

  // logos: written under this brand's folder, and the brand pointed at them
  const logoKey = (p: string) => `${keys.assets}/brands/${id}/${path.posix.basename(p)}`;
  const logo: BrandLogos = {};
  for (const [k, p] of Object.entries(brand.logo ?? {}) as [keyof BrandLogos, string | undefined][]) {
    const body = p && bodies.get(`logos/${path.posix.basename(p)}`);
    if (!p || !body) continue;
    await storage.write(logoKey(p), body);
    logo[k] = logoKey(p).slice(keys.assets.length + 1);
  }
  brand.logo = logo;

  // fonts: only files this app doesn't have, then listed in the font library
  const have = new Set((await storage.list(`${keys.assets}/fonts`)).map((e) => path.posix.basename(e.key)));
  for (const [p, body] of bodies) if (p.startsWith("fonts/") && !have.has(p.slice(6))) await storage.write(`${keys.assets}/${p}`, body);
  const library = await listFonts();
  const added = manifest.fonts.filter((f) => f?.family && safeName(f.file) && !library.some((x) => x.family === f.family));
  if (added.length) await storage.writeJson(`${keys.assets}/fonts/fonts.json`, [...library, ...added].sort((a, b) => a.family.localeCompare(b.family)));

  if (replaced) await storage.remove((await storage.list(`${keys.brands}/${id}`)).filter((e) => !e.key.includes("/history/")).map((e) => e.key));
  await storage.writeJson(brandKey(id), brand);
  const guidelines = bodies.get("guidelines.md");
  await storage.write(brandKey(id, "guidelines.md"), guidelines ?? "");
  for (const [p, body] of bodies) if (p.startsWith("history/")) await storage.write(brandKey(id, p), body);
  return { id, name: brand.name ?? manifest.name, replaced, fonts: added.map((f) => f.family) };
}
