import crypto from "node:crypto";
import path from "node:path";
import JSZip from "jszip";
import { keys } from "./config";
import { safeKey, storage, storageKind, type Entry, type StorageKind } from "./storage";

/**
 * Backups (.studio.zip): one compressed file with everything the team has made, to move it between computers and
 * deployments (local ↔ Vercel) or to roll back.
 *
 * Layout: every file at its own path (data/designs/…, assets/…), plus studio-manifest.json with the format version,
 * counts and a SHA-256 checksum per file. Unzipped into the project folder it is also a plain restore.
 * API keys (data/connections.json) are included, so treat a backup like a password.
 */
export const BACKUP_EXT = ".studio.zip";
export const MANIFEST = "studio-manifest.json";
export const BACKUPS = `${keys.data}/backups`;
export const IMPORTS = `${keys.data}/imports`;
const FORMAT = "studio-backup";
const VERSION = 1;
const MAX_BYTES = 3 * 1024 ** 3;

/** What a backup holds: the current contents of these folders (shipped defaults included)… */
const INCLUDE = [keys.data, keys.brands, "config", keys.prompts, keys.templates, keys.assets, keys.references];
/** …except working files the app recreates, backups themselves, and files that are part of the app's code. */
const EXCLUDE = [/^data\/(review|thumbs|inbox|backups|imports|jobs)\//, /^data\/live-sync\.json$/, /^data\/videos\/renders\//, /^templates\/_/, /\.tmp$/];
/** Already-compressed formats are stored as they are (deflating them again only costs time). */
const STORED = /\.(png|jpe?g|webp|gif|avif|woff2?|zip)$/i;

export const inBackup = (key: string) => INCLUDE.some((p) => key.startsWith(`${p}/`)) && !EXCLUDE.some((r) => r.test(key));

export type Counts = { posts: number; trash: number; brands: number; templates: number; assets: number; references: number; files: number; bytes: number };
export type ManifestFile = { path: string; size: number; sha256: string };
export type Manifest = {
  format: typeof FORMAT;
  version: number;
  createdAt: string;
  /** Where it was made: "fs" (a computer) or "blob" (Vercel). */
  storage: StorageKind;
  includesSecrets: boolean;
  counts: Counts;
  files: ManifestFile[];
};
export type BackupInfo = { name: string; size: number; createdAt: string; kind: "export" | "safety" };

const sha256 = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

/** Run fn over items with at most `limit` at once. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function currentFiles(): Promise<Entry[]> {
  return (await Promise.all(INCLUDE.map((p) => storage.list(p)))).flat().filter((e) => inBackup(e.key));
}

function countsOf(files: { path: string; size: number }[]): Counts {
  const n = (re: RegExp) => files.filter((f) => re.test(f.path)).length;
  return {
    posts: n(/^data\/designs\/[^/]+\.json$/),
    trash: n(/^data\/trash\/[^/]+\.json$/),
    brands: n(/^brands\/[^/]+\/brand\.json$/),
    templates: n(/^templates\/[^_/][^/]*\/meta\.json$/),
    assets: n(/^assets\//),
    references: n(/^reference-designs\//),
    files: files.length,
    bytes: files.reduce((t, f) => t + f.size, 0),
  };
}

const parseJson = (b?: Uint8Array | null) => {
  try {
    return b ? JSON.parse(Buffer.from(b).toString("utf8")) : undefined;
  } catch {
    return undefined;
  }
};

// ---------------------------------------------------------------- export

/** How many saved copies are kept (each can be hundreds of MB): the latest export, and the last few pre-import states. */
const KEEP = { export: 1, safety: 3 };

/** Zip everything into data/backups/<prefix>-<date>.studio.zip (older copies of the same kind beyond KEEP are removed). */
export async function createBackup(prefix: "studio-backup" | "before-import" = "studio-backup"): Promise<BackupInfo & { manifest: Manifest }> {
  const entries = await currentFiles();
  const zip = new JSZip();
  const files: ManifestFile[] = [];
  await pool(entries, 8, async (e) => {
    const body = await storage.read(e.key);
    if (!body) return;
    files.push({ path: e.key, size: body.length, sha256: sha256(body) });
    zip.file(e.key, body, { date: new Date(e.mtime), compression: STORED.test(e.key) ? "STORE" : "DEFLATE" });
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  const manifest: Manifest = {
    format: FORMAT,
    version: VERSION,
    createdAt: new Date().toISOString(),
    storage: storageKind,
    includesSecrets: files.some((f) => f.path === `${keys.data}/connections.json`),
    counts: countsOf(files),
    files,
  };
  zip.file(MANIFEST, JSON.stringify(manifest, null, 2));
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const name = `${prefix}-${manifest.createdAt.slice(0, 19).replace(/[T:]/g, "-")}${BACKUP_EXT}`;
  await storage.write(`${BACKUPS}/${name}`, buf);
  const kind = prefix === "before-import" ? "safety" : "export";
  const older = (await listBackups()).filter((b) => b.kind === kind && b.name !== name).slice(KEEP[kind] - 1);
  await storage.remove(older.map((b) => `${BACKUPS}/${b.name}`));
  return { name, size: buf.length, createdAt: manifest.createdAt, kind, manifest };
}

export async function listBackups(): Promise<BackupInfo[]> {
  return (await storage.list(BACKUPS))
    .filter((e) => e.key.endsWith(BACKUP_EXT) && path.posix.dirname(e.key) === BACKUPS)
    .map((e) => {
      const name = path.posix.basename(e.key);
      return { name, size: e.size, createdAt: e.mtime, kind: name.startsWith("before-import") ? ("safety" as const) : ("export" as const) };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Storage key of a saved backup, or null for anything that isn't one. */
export function backupKey(name: string) {
  return /^[\w.-]+\.studio\.zip$/.test(name) && !name.includes("..") ? `${BACKUPS}/${name}` : null;
}

// ---------------------------------------------------------------- import

export type ImportMode = "replace" | "merge";
export type ImportPreview = {
  manifest: Omit<Manifest, "files">;
  /** Files the import will add, overwrite (replace) or keep yours of (merge), and posts/data it removes (replace). */
  add: number;
  overwrite: number;
  keep: number;
  remove: number;
};

/** Upload keys look like data/imports/<id>.studio.zip. */
export const isImportKey = (key: string) => new RegExp(`^${IMPORTS}/[\\w-]+\\.studio\\.zip$`).test(key);

async function open(key: string) {
  if (!isImportKey(key)) throw new Error("Unknown upload");
  const buf = await storage.read(key);
  if (!buf) throw new Error("The uploaded backup wasn't found. Upload it again.");
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error("This file isn't a valid ZIP. Choose a .studio.zip backup.");
  }
  const m = parseJson(await zip.file(MANIFEST)?.async("uint8array")) as Manifest | undefined;
  if (!m || m.format !== FORMAT || !Array.isArray(m.files)) throw new Error("This isn't a .studio.zip backup (no valid studio-manifest.json).");
  if (!Number.isInteger(m.version) || m.version > VERSION) throw new Error(`This backup was made by a newer version of the app (format ${m.version}). Update the app first.`);
  for (const f of m.files) {
    const ok = typeof f.path === "string" && inBackup(f.path) && (() => {
      try {
        return !!safeKey(f.path);
      } catch {
        return false;
      }
    })();
    if (!ok) throw new Error(`The backup contains a file the app doesn't accept: ${String(f.path).slice(0, 120)}`);
  }
  if (new Set(m.files.map((f) => f.path)).size !== m.files.length) throw new Error("The backup lists a file twice.");
  if (m.files.reduce((t, f) => t + (Number(f.size) || 0), 0) > MAX_BYTES) throw new Error("The backup is larger than 3 GB.");
  return { zip, manifest: m };
}

/** Removed by "replace": your saved data that isn't in the backup (templates, media and brand files are never removed). */
const replaceable = (key: string) => key.startsWith(`${keys.data}/`);

export async function previewImport(key: string, mode: ImportMode): Promise<ImportPreview> {
  const { manifest } = await open(key);
  const current = new Set((await currentFiles()).map((e) => e.key));
  const incoming = new Set(manifest.files.map((f) => f.path));
  const existing = manifest.files.filter((f) => current.has(f.path)).length;
  const { files: _files, ...rest } = manifest;
  return {
    manifest: rest,
    add: incoming.size - existing,
    overwrite: mode === "replace" ? existing : 0,
    keep: mode === "merge" ? existing : 0,
    remove: mode === "replace" ? [...current].filter((k) => replaceable(k) && !incoming.has(k)).length : 0,
  };
}

/** Lists merged item by item in "merge" mode instead of keeping yours whole. */
type Merger = (mine: Uint8Array, theirs: Uint8Array) => string | null;
type Item = Record<string, unknown>;
const addMissing = (a: Item[], b: Item[], id: string) => [...a, ...b.filter((x) => !a.some((y) => y?.[id] === x?.[id]))];
const byId =
  (id: string): Merger =>
  (mine, theirs) => {
    const a = parseJson(mine), b = parseJson(theirs);
    return Array.isArray(a) && Array.isArray(b) ? JSON.stringify(addMissing(a, b, id), null, 2) : null;
  };
const MERGERS: Record<string, Merger> = {
  [`${keys.data}/gallery-trash/index.json`]: byId("id"),
  [keys.categories]: byId("id"),
  [`${keys.data}/connections.json`]: (mine, theirs) => {
    const a = parseJson(mine), b = parseJson(theirs);
    if (!Array.isArray(a?.connections) || !Array.isArray(b?.connections)) return null;
    return JSON.stringify({ ...a, connections: addMissing(a.connections, b.connections, "id") }, null, 2);
  },
  [`${keys.data}/usage-log.jsonl`]: (mine, theirs) => {
    const a = Buffer.from(mine).toString("utf8").split("\n").filter(Boolean);
    const have = new Set(a);
    return [...a, ...Buffer.from(theirs).toString("utf8").split("\n").filter((l) => l && !have.has(l))].join("\n") + "\n";
  },
};

export type ImportResult = { written: number; kept: number; removed: number; safetyBackup: string };

/**
 * Apply an uploaded backup. Every file is checked against its checksum before anything is changed, and a
 * "before-import" backup of the current state is saved first, so an import can always be undone.
 * - replace: your posts, settings and connections become the backup's; its brands, prompts, templates and
 *   media are written over yours (your other templates and media stay).
 * - merge: only adds what you don't have (new posts, new brands, new media and AI connections you don't have yet).
 */
export async function applyImport(key: string, mode: ImportMode): Promise<ImportResult> {
  const { zip, manifest } = await open(key);

  const bodies = new Map<string, Uint8Array>();
  for (const f of manifest.files) {
    const entry = zip.file(f.path);
    if (!entry) throw new Error(`The backup is incomplete: ${f.path} is missing.`);
    const body = await entry.async("uint8array");
    if (body.length !== f.size || sha256(body) !== f.sha256) throw new Error(`The backup is damaged: ${f.path} doesn't match its checksum. Nothing was changed.`);
    bodies.set(f.path, body);
  }

  const safety = await createBackup("before-import");
  const current = new Set((await currentFiles()).map((e) => e.key));
  let written = 0, kept = 0;

  await pool(manifest.files, 8, async (f) => {
    const body = bodies.get(f.path)!;
    if (mode === "merge" && current.has(f.path)) {
      const merge = Object.hasOwn(MERGERS, f.path) ? MERGERS[f.path] : undefined;
      const mine = merge ? await storage.read(f.path) : null;
      const merged = merge && mine ? merge(mine, body) : null;
      if (merged === null) return void kept++;
      await storage.write(f.path, merged);
      return void written++;
    }
    if (await storage.matchesDefault(f.path, body)) await storage.resetToDefault(f.path);
    else await storage.write(f.path, body);
    written++;
  });

  const stale = mode === "replace" ? [...current].filter((k) => replaceable(k) && !bodies.has(k)) : [];
  await storage.remove(stale);
  await storage.remove(key);
  return { written, kept, removed: stale.length, safetyBackup: safety.name };
}
