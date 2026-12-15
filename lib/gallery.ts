import path from "node:path";
import { keys } from "./config";
import { storage, type Entry } from "./storage";

/**
 * Gallery: browse and manage the files the designs use.
 * - assets: images/logos/backgrounds used inside graphics (served at /assets/…)
 * - reference: reference designs (PDFs, screenshots) the AI can look at (served at /reference/…)
 * Deleting moves files to data/gallery-trash/ (restorable); only "Delete forever" removes them.
 */
export type Root = "assets" | "reference";
export type GalleryFile = { path: string; name: string; folder: string; size: number; mtime: string; kind: "image" | "pdf" | "file"; usedBy: string[] };
export type TrashEntry = { id: string; root: Root; path: string; deletedAt: string; size: number };

const ROOTS: Record<Root, string> = { assets: keys.assets, reference: keys.references };
const TRASH = `${keys.data}/gallery-trash`;
const HIDDEN = new Set(["fonts", "_old"]);
const IMG = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
export const ALLOWED = /\.(png|jpe?g|webp|gif|svg|avif|pdf)$/i;

export const urlOf = (root: Root, p: string) => `/${root === "assets" ? "assets" : "reference"}/${p.split("/").map(encodeURIComponent).join("/")}`;

const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** Resolve a path inside a root to its storage key; throws on anything that escapes it or touches hidden folders. */
export function resolve(root: Root, rel: string) {
  const base = ROOTS[root];
  if (!base) throw new Error("Unknown gallery");
  const clean = rel.split("/").filter((p) => p && p !== "." && p !== "..");
  if (clean.some((p) => HIDDEN.has(p))) throw new Error("That folder is managed by the app");
  if (clean.some((p) => p.includes("\\") || p.includes("\0"))) throw new Error("Invalid path");
  return { key: [base, ...clean].join("/"), rel: clean.join("/") };
}
const relOf = (root: Root, key: string) => key.slice(ROOTS[root].length + 1);
const hidden = (rel: string) => rel.split("/").some((p) => p.startsWith(".") || HIDDEN.has(p));

/** Text that may reference asset paths: posts, templates (incl. base.css), brand files. */
async function usageIndex(): Promise<{ name: string; text: string }[]> {
  const read = (e: Entry) => storage.readTextOf(e);
  const designs = (await storage.list(`${keys.data}/designs`)).filter((e) => e.key.endsWith(".json"));
  const templates = (await storage.list(keys.templates)).filter((e) => /\.(html|css|json)$/.test(e.key));
  const brands = (await storage.list(keys.brands)).filter((e) => e.key.endsWith("/brand.json"));
  const [designTexts, templateTexts, brandTexts] = await Promise.all([designs, templates, brands].map((list) => Promise.all(list.map(read))));
  return [
    ...designs.map((e, i) => ({ name: `Post: ${/"title":\s*"([^"]*)"/.exec(designTexts[i])?.[1] ?? path.posix.basename(e.key)}`, text: designTexts[i] })),
    ...templates.map((e, i) => {
      const id = e.key.split("/")[1];
      return { name: id.startsWith("_") ? "Shared design kit" : `Template: ${id}`, text: templateTexts[i] };
    }),
    ...brands.map((e, i) => ({ name: `Brand: ${/"name":\s*"([^"]*)"/.exec(brandTexts[i])?.[1] ?? e.key.split("/")[1]}`, text: brandTexts[i] })),
  ];
}

export async function listGallery(root: Root): Promise<{ folders: { path: string; count: number }[]; files: GalleryFile[] }> {
  const base = ROOTS[root];
  const [entries, dirs, index] = await Promise.all([storage.list(base), storage.folders(base), root === "assets" ? usageIndex() : []]);
  const folders: { path: string; count: number }[] = [{ path: "", count: 0 }, ...dirs.map((d) => ({ path: relOf(root, d), count: 0 })).filter((f) => !hidden(f.path))];
  const files: GalleryFile[] = entries.flatMap((e) => {
    const r = relOf(root, e.key);
    const name = path.posix.basename(r);
    if (hidden(r) || !ALLOWED.test(name)) return [];
    const folder = path.posix.dirname(r) === "." ? "" : path.posix.dirname(r);
    const usedBy = [...new Set(index.filter((x) => x.text.includes(r)).map((x) => x.name))];
    return [{ path: r, name, folder, size: e.size, mtime: e.mtime, kind: IMG.test(name) ? "image" : /\.pdf$/i.test(name) ? "pdf" : "file", usedBy }];
  });
  for (const f of folders) f.count = files.filter((x) => x.folder === f.path || x.folder.startsWith(`${f.path}/`) || f.path === "").length;
  return { folders: folders.sort((a, b) => a.path.localeCompare(b.path)), files: files.sort((a, b) => b.mtime.localeCompare(a.mtime)) };
}

/** A key in this folder that doesn't exist yet: base.ext, else base-2.ext, base-3.ext… */
export async function uniqueKey(dir: string, base: string, ext: string) {
  let key = `${dir}/${base}${ext}`;
  for (let i = 2; await storage.exists(key); i++) key = `${dir}/${base}-${i}${ext}`;
  return key;
}

/** Save uploads into a folder. Assets get clean file names; reference files keep their original names. */
export async function saveUploads(root: Root, folder: string, files: File[]) {
  const { key: dir } = resolve(root, folder);
  const saved: string[] = [];
  for (const f of files) {
    if (!ALLOWED.test(f.name)) continue;
    const ext = path.extname(f.name).toLowerCase();
    const raw = path.basename(f.name, path.extname(f.name));
    const base = root === "assets" ? slug(raw) || "image" : raw.replace(/[/\\]/g, "-");
    const target = await uniqueKey(dir, base, ext);
    await storage.write(target, Buffer.from(await f.arrayBuffer()));
    saved.push(relOf(root, target));
  }
  return saved;
}

export async function makeFolder(root: Root, folder: string) {
  const parts = folder.split("/").map((p) => (root === "assets" ? slug(p) : p.trim().replace(/[\\:*?"<>|]/g, ""))).filter(Boolean);
  if (!parts.length) throw new Error("Enter a folder name");
  const { key, rel } = resolve(root, parts.join("/"));
  await storage.mkdir(key);
  return rel;
}

/** Remove a folder only when it's empty (files are never deleted this way). */
export async function removeFolder(root: Root, folder: string) {
  const { key, rel } = resolve(root, folder);
  if (!rel) throw new Error("Can't remove the top folder");
  if ((await storage.list(key)).length) throw new Error("The folder isn't empty. Move or delete its files first.");
  await storage.rmdir(key);
}

/** Rename and/or move a file. Never overwrites: a clash gets "-2". */
export async function moveFile(root: Root, from: string, toFolder: string, newName?: string) {
  const src = resolve(root, from);
  if (!(await storage.exists(src.key))) throw new Error("File not found");
  const { key: dir } = resolve(root, toFolder);
  const ext = path.extname(src.key).toLowerCase();
  const wanted = (newName?.trim() || path.basename(src.key, path.extname(src.key))).replace(/\.[a-z0-9]+$/i, "");
  const base = root === "assets" ? slug(wanted) || "image" : wanted.replace(/[/\\]/g, "-").replace(/^\.+/, "").trim() || "reference";
  const same = `${dir}/${base}${ext}` === src.key;
  const target = same ? src.key : await uniqueKey(dir, base, ext);
  if (!same) await storage.move(src.key, target);
  return relOf(root, target);
}

// ---- trash

const TRASH_INDEX = `${TRASH}/index.json`;
const readTrash = () => storage.readJson<TrashEntry[]>(TRASH_INDEX, []);
const writeTrash = (list: TrashEntry[]) => storage.write(TRASH_INDEX, JSON.stringify(list, null, 2));
export const listGalleryTrash = async () => (await readTrash()).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
const trashKey = (e: Pick<TrashEntry, "id" | "path">) => `${TRASH}/${e.id}/${path.posix.basename(e.path)}`;

/** User-initiated, confirmed delete: moves files to the gallery trash. */
export async function trashFiles(root: Root, rels: string[]) {
  const list = await readTrash();
  for (const rel of rels) {
    const src = resolve(root, rel);
    const body = await storage.read(src.key);
    if (!body) continue;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await storage.write(trashKey({ id, path: src.rel }), body);
    await storage.remove(src.key);
    list.push({ id, root, path: src.rel, deletedAt: new Date().toISOString(), size: body.length });
  }
  await writeTrash(list);
}

/** Put a deleted file back where it was (a "-2" name if something new took its place). */
export async function restoreFile(id: string) {
  const list = await readTrash();
  const e = list.find((x) => x.id === id);
  if (!e) throw new Error("Not in the trash");
  const { key } = resolve(e.root, e.path);
  const ext = path.extname(key);
  const target = (await storage.exists(key)) ? await uniqueKey(path.posix.dirname(key), path.basename(key, ext), ext) : key;
  await storage.move(trashKey(e), target);
  await writeTrash(list.filter((x) => x.id !== id));
  return relOf(e.root, target);
}

/** Permanently remove one trashed file (only after the user typed DELETE). */
export async function purgeFile(id: string) {
  const list = await readTrash();
  const e = list.find((x) => x.id === id);
  if (!e) throw new Error("Not in the trash");
  await storage.remove(trashKey(e));
  await writeTrash(list.filter((x) => x.id !== id));
}

export const trashFileUrl = (e: TrashEntry) => `/api/gallery/trash/${e.id}`;
/** Storage key of a trashed file. */
export const trashFileKey = async (id: string) => {
  const e = (await readTrash()).find((x) => x.id === id);
  return e ? trashKey(e) : null;
};
