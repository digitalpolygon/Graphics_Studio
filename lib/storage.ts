import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { hosted } from "./host";

/**
 * Where everything the app saves lives. Every file is addressed by a key: its path relative to the project
 * folder, e.g. "data/designs/2026-11-07-0c36a4.json" or "assets/brands/acme/logo.svg".
 *
 * - "fs"   (default, local): keys are files in the project folder, exactly as before.
 * - "blob" (hosted, i.e. on Vercel or Pantheon, when R2_BUCKET etc. are set, or anywhere with STUDIO_STORAGE=blob): keys are private objects in a
 *   Cloudflare R2 bucket (or any S3-compatible store, via S3_ENDPOINT).
 *   The files that ship with the app (brands, config, prompts, templates, assets, reference designs) stay readable
 *   as defaults until they're saved over; deleting one records it in _meta/removed.json so it stays deleted.
 */
const ROOT = process.cwd();
export type Entry = { key: string; size: number; mtime: string };
export type StorageKind = "fs" | "blob";

export const storageKind: StorageKind = (process.env.STUDIO_STORAGE as StorageKind) || (process.env.R2_BUCKET && hosted ? "blob" : "fs");
const blob = storageKind === "blob";

/** The R2 bucket: where the app saves on Vercel; on a computer, where "Push to live" sends local work (lib/sync.ts). */
export const BUCKET = (process.env.R2_BUCKET ?? "").trim();
/** R2_ACCOUNT_ID may be the account ID or the bucket endpoint copied from Cloudflare (with or without the bucket). */
const r2Endpoint = (id: string) => {
  const v = id.trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(v) ? new URL(v).origin : `https://${v}.r2.cloudflarestorage.com`;
};
let client: S3Client | undefined;
export const s3 = () =>
  (client ??= new S3Client({
    region: process.env.S3_REGION ?? "auto",
    forcePathStyle: true,
    endpoint: process.env.S3_ENDPOINT ?? r2Endpoint(process.env.R2_ACCOUNT_ID ?? ""),
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "" },
  }));
const missing = (e: unknown) => {
  const err = e as S3ServiceException;
  return err?.name === "NoSuchKey" || err?.name === "NotFound" || err?.$metadata?.httpStatusCode === 404;
};

/** Folders whose shipped files act as defaults on blob storage. */
const BUNDLED = ["brands/", "config/", "prompts/", "templates/", "assets/", "reference-designs/"];
const REMOVED = "_meta/removed.json";

const MIME: Record<string, string> = {
  ".json": "application/json", ".jsonl": "application/x-ndjson", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".pdf": "application/pdf", ".zip": "application/zip",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
};
export const mimeOf = (key: string) => MIME[path.extname(key).toLowerCase()] ?? "application/octet-stream";

/** Reject anything that isn't a plain relative path (no "..", no absolute paths, no backslashes). */
export function safeKey(key: string) {
  const parts = key.split("/");
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("\0") || parts.some((p) => !p || p === "." || p === "..")) throw new Error(`Invalid file path: ${key}`);
  return key;
}
const dirKey = (prefix: string) => (prefix.endsWith("/") ? prefix : `${prefix}/`);
/**
 * A path inside the project folder. The bundler is told not to follow it: it would otherwise copy the whole project
 * into every server function. The folders read at runtime are listed in next.config.ts (outputFileTracingIncludes).
 */
export const fromRoot = (...parts: string[]) => path.join(/* turbopackIgnore: true */ ROOT, ...parts);
const abs = (key: string) => fromRoot(...safeKey(key).split("/"));

// ---------------------------------------------------------------- drivers

type Driver = {
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer): Promise<void>;
  del(keys: string[]): Promise<void>;
  /** Every file under a folder prefix (recursive), dotfiles included. */
  list(prefix: string): Promise<Entry[]>;
};

/** Files under ROOT/prefix (recursive). */
function walk(prefix: string): Entry[] {
  const out: Entry[] = [];
  const go = (rel: string) => {
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(fromRoot(rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of items) {
      const k = `${rel}/${d.name}`;
      if (d.isDirectory()) go(k);
      else if (d.isFile() && !d.name.endsWith(".tmp")) {
        const st = fs.statSync(fromRoot(k));
        out.push({ key: k, size: st.size, mtime: st.mtime.toISOString() });
      }
    }
  };
  go(dirKey(prefix).slice(0, -1));
  return out;
}

const fsDriver: Driver = {
  async get(key) {
    try {
      return fs.readFileSync(abs(key));
    } catch {
      return null;
    }
  },
  async put(key, body) {
    const target = abs(key);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // temp file + rename so a crash or shutdown mid-write can never leave a half-written file
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EROFS")
        throw new Error("This server can't save files. Set the R2_* storage settings in the project (see the README) and redeploy.");
      throw e;
    }
  },
  async del(keys) {
    for (const k of keys) fs.rmSync(abs(k), { force: true });
  },
  async list(prefix) {
    return walk(prefix);
  },
};

// At most 16 storage requests at once, and brief network errors (DNS, reset connections, 5xx) are retried, so a page that
// reads many files (gallery, post list) doesn't fail on one hiccup.
let active = 0;
const waiting: (() => void)[] = [];
async function blobCall<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 16) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        const msg = `${(e as Error).message} ${String((e as { cause?: unknown }).cause ?? "")}`;
        const transient = /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket|not available|rate limit|5\d\d/i.test(msg);
        if (!transient || attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
      }
    }
  } finally {
    active--;
    waiting.shift()?.();
  }
}

// One request reads the brand, settings etc. several times: small files and folder listings are reused for 2 s
// (writes here clear them).
const recent = new Map<string, { at: number; body: Buffer | null }>();
const recentLists = new Map<string, { at: number; entries: Entry[] }>();
const RECENT_MS = 2000;
const forget = (key: string) => {
  recent.delete(key);
  for (const p of recentLists.keys()) if (key.startsWith(p)) recentLists.delete(p);
};

const blobDriver: Driver = {
  async get(key) {
    const hit = recent.get(key);
    if (hit && Date.now() - hit.at < RECENT_MS) return hit.body;
    const body = await blobCall(async () => {
      try {
        const r = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: safeKey(key) }));
        return Buffer.from(await r.Body!.transformToByteArray());
      } catch (e) {
        if (missing(e)) return null;
        throw e;
      }
    });
    if (!body || body.length < 256 * 1024) recent.set(key, { at: Date.now(), body });
    if (recent.size > 500) recent.clear();
    return body;
  },
  async put(key, body) {
    forget(key);
    await blobCall(() => s3().send(new PutObjectCommand({ Bucket: BUCKET, Key: safeKey(key), Body: body, ContentType: mimeOf(key) })));
  },
  async del(keys) {
    keys.forEach(forget);
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000).map((k) => ({ Key: safeKey(k) }));
      await blobCall(() => s3().send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: batch, Quiet: true } })));
    }
  },
  async list(prefix) {
    const hit = recentLists.get(dirKey(prefix));
    if (hit && Date.now() - hit.at < RECENT_MS) return hit.entries;
    const out: Entry[] = [];
    let cursor: string | undefined;
    do {
      const r = await blobCall(() => s3().send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: dirKey(prefix), ContinuationToken: cursor })));
      out.push(...(r.Contents ?? []).map((b) => ({ key: b.Key!, size: b.Size ?? 0, mtime: (b.LastModified ?? new Date()).toISOString() })));
      cursor = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (cursor);
    recentLists.set(dirKey(prefix), { at: Date.now(), entries: out });
    if (recentLists.size > 200) recentLists.clear();
    return out;
  },
};

const driver = blob ? blobDriver : fsDriver;

/** Size and date of a stored object, or null when it isn't stored. */
async function headObject(key: string): Promise<Entry | null> {
  try {
    const h = await blobCall(() => s3().send(new HeadObjectCommand({ Bucket: BUCKET, Key: safeKey(key) })));
    return { key, size: h.ContentLength ?? 0, mtime: (h.LastModified ?? new Date()).toISOString() };
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
}

// ---------------------------------------------------------------- shipped defaults (blob only)

const isBundled = (key: string) => blob && BUNDLED.some((p) => key.startsWith(p)) && fs.existsSync(abs(key)) && fs.statSync(abs(key)).isFile();

/** Shipped defaults a recent listing showed aren't saved in the store: read straight from the project for 30 s. */
const notStored = new Map<string, number>();
const NOT_STORED_MS = 30_000;
const knownNotStored = (key: string) => (notStored.get(key) ?? 0) > Date.now();

async function removedSet(): Promise<Set<string>> {
  if (!blob) return new Set();
  try {
    return new Set(JSON.parse((await driver.get(REMOVED))?.toString("utf8") ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
async function markRemoved(add: string[], drop: string[]) {
  const set = await removedSet();
  const before = set.size;
  add.forEach((k) => set.add(k));
  const dropped = drop.filter((k) => set.delete(k)).length;
  if (set.size !== before || dropped) await driver.put(REMOVED, Buffer.from(JSON.stringify([...set].sort(), null, 1)));
}

// ---------------------------------------------------------------- public API

const textMemo = new Map<string, { stamp: string; text: string }>();

export const storage = {
  kind: storageKind,

  async read(key: string): Promise<Buffer | null> {
    const own = knownNotStored(key) && isBundled(key) ? null : await driver.get(key);
    if (own || !isBundled(key)) return own;
    return (await removedSet()).has(key) ? null : fs.readFileSync(abs(key));
  },

  async readText(key: string): Promise<string | null> {
    return (await storage.read(key))?.toString("utf8") ?? null;
  },

  /** Parsed JSON. Without a fallback a missing or broken file throws; with one, the fallback is returned instead. */
  async readJson<T>(key: string, fallback?: T): Promise<T> {
    const text = await storage.readText(key);
    if (text === null) {
      if (fallback !== undefined) return fallback;
      throw new Error(`Missing file: ${key}`);
    }
    try {
      return JSON.parse(text) as T;
    } catch (e) {
      if (fallback !== undefined) return fallback;
      throw e;
    }
  },

  async write(key: string, body: string | Uint8Array) {
    notStored.delete(key);
    await driver.put(key, Buffer.isBuffer(body) ? body : Buffer.from(body));
    if (isBundled(key)) await markRemoved([], [key]);
  },

  /** Text of a listed file, re-read only when its size or date changed since the last call. */
  async readTextOf(e: Entry): Promise<string> {
    const stamp = `${e.mtime}|${e.size}`;
    const hit = textMemo.get(e.key);
    if (hit?.stamp === stamp) return hit.text;
    const text = (await storage.readText(e.key)) ?? "";
    textMemo.set(e.key, { stamp, text });
    return text;
  },

  writeJson: (key: string, value: unknown) => storage.write(key, JSON.stringify(value, null, 2) + "\n"),

  /** Add text to the end of a file (read + write on blob storage). */
  async append(key: string, text: string) {
    if (!blob) {
      fs.mkdirSync(path.dirname(abs(key)), { recursive: true });
      fs.appendFileSync(abs(key), text);
      return;
    }
    await storage.write(key, ((await storage.readText(key)) ?? "") + text);
  },

  async exists(key: string) {
    return (await storage.stat(key)) !== null;
  },

  /** Size and date of a file without downloading it. */
  async stat(key: string): Promise<Entry | null> {
    if (blob) {
      const h = await headObject(key);
      if (h) return h;
      if (!isBundled(key) || (await removedSet()).has(key)) return null;
    }
    try {
      const st = fs.statSync(abs(key));
      return st.isFile() ? { key, size: st.size, mtime: st.mtime.toISOString() } : null;
    } catch {
      return null;
    }
  },

  async remove(keys: string | string[]) {
    const list = (Array.isArray(keys) ? keys : [keys]).map(safeKey);
    if (!list.length) return;
    await driver.del(list);
    const shipped = list.filter(isBundled);
    if (shipped.length) await markRemoved(shipped, []);
  },

  async move(from: string, to: string) {
    const body = await storage.read(from);
    if (!body) throw new Error("File not found");
    await storage.write(to, body);
    await storage.remove(from);
  },

  /** Every file under a folder (recursive, dotfiles left out), sorted by key. */
  async list(prefix: string): Promise<Entry[]> {
    const own = await driver.list(prefix);
    const map = new Map(own.map((e) => [e.key, e]));
    if (blob && BUNDLED.some((p) => dirKey(prefix).startsWith(p) || p.startsWith(dirKey(prefix)))) {
      const removed = await removedSet();
      const until = Date.now() + NOT_STORED_MS;
      for (const e of walk(prefix)) {
        if (map.has(e.key)) notStored.delete(e.key);
        else if (!removed.has(e.key) && BUNDLED.some((p) => e.key.startsWith(p))) {
          map.set(e.key, e);
          notStored.set(e.key, until);
        }
      }
    }
    return [...map.values()].filter((e) => !path.posix.basename(e.key).startsWith(".")).sort((a, b) => a.key.localeCompare(b.key));
  },

  /** Every folder under a prefix (recursive), including empty ones made with mkdir. */
  async folders(prefix: string): Promise<string[]> {
    const p = dirKey(prefix);
    const set = new Set<string>();
    const addParents = (key: string) => {
      const dirs = key.slice(p.length).split("/").slice(0, -1);
      for (let i = 1; i <= dirs.length; i++) set.add(p + dirs.slice(0, i).join("/"));
    };
    if (blob) (await driver.list(p)).forEach((e) => addParents(e.key));
    const go = (rel: string) => {
      let items: fs.Dirent[];
      try {
        items = fs.readdirSync(fromRoot(rel), { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of items) {
        if (!d.isDirectory() || d.name.startsWith(".")) continue;
        set.add(`${rel}/${d.name}`);
        go(`${rel}/${d.name}`);
      }
    };
    if (!blob || BUNDLED.some((b) => p.startsWith(b))) go(p.slice(0, -1));
    return [...set].filter((d) => !d.split("/").some((s) => s.startsWith("."))).sort();
  },

  async mkdir(prefix: string) {
    if (blob) await driver.put(`${dirKey(safeKey(prefix))}.keep`, Buffer.alloc(0));
    else fs.mkdirSync(abs(prefix), { recursive: true });
  },

  /** Remove an (empty) folder. */
  async rmdir(prefix: string) {
    if (blob) await driver.del([`${dirKey(safeKey(prefix))}.keep`]);
    else fs.rmSync(abs(prefix), { recursive: true, force: true });
  },

  /** A real file on this machine with the key's content (for tools that need a path, e.g. the Claude CLI). */
  async localPath(key: string): Promise<string | null> {
    if (!blob) return fs.existsSync(abs(key)) ? abs(key) : null;
    const body = await storage.read(key);
    if (!body) return null;
    const file = path.join(os.tmpdir(), "studio-files", crypto.createHash("sha1").update(key).digest("hex").slice(0, 12), path.posix.basename(key));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    return file;
  },

  /** True when this key is a shipped default with exactly this content (an import can skip storing a copy). */
  async matchesDefault(key: string, body: Uint8Array) {
    return isBundled(key) && Buffer.compare(fs.readFileSync(abs(key)), Buffer.from(body)) === 0;
  },

  /** Drop any saved copy or deletion of a shipped default so the shipped file shows again. */
  async resetToDefault(key: string) {
    if (!isBundled(key)) return;
    await driver.del([key]);
    await markRemoved([], [key]);
  },
};

/** Folder for short-lived working files (uploads being sorted, screenshots for the AI to look at). */
export function scratchDir(name: string) {
  const dir = blob ? path.join(os.tmpdir(), "studio", name) : fromRoot("data", name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------- serving files to the browser

/** A link the browser can use for 15 minutes to download a stored file, or ("put") to upload one. */
export async function signedUrl(key: string, operation: "get" | "put" = "get") {
  const input = { Bucket: BUCKET, Key: safeKey(key) };
  if (operation === "put") return getSignedUrl(s3(), new PutObjectCommand(input), { expiresIn: 3600 });
  return getSignedUrl(s3(), new GetObjectCommand(input), { expiresIn: 900 });
}

/** Vercel Functions can't send more than ~4.5 MB, so bigger files are handed out as short-lived signed links. */
const MAX_INLINE = 4 * 1024 * 1024;

/** A path segment from a URL; a malformed %-escape gives a key no file has (so a 404, not a crash). */
export const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return "\0";
  }
};

/** Types a browser could run script in when the file is opened directly: served sandboxed. */
const ACTIVE = /\.(svg|html?|xml|xhtml)$/i;

/**
 * A stored file as an HTTP response, with an ETag so the browser revalidates with a 304 instead of downloading again.
 * Large files on blob storage are a redirect to a short-lived signed URL.
 */
export async function fileResponse(key: string, headers: Record<string, string> = {}, req?: Request): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  try {
    safeKey(key);
  } catch {
    return notFound();
  }
  // a shipped default that isn't stored is read from the project folder without asking the bucket again
  let st: Entry | null;
  let fromDisk = !blob;
  if (blob) {
    st = await headObject(key);
    if (!st && isBundled(key) && !(await removedSet()).has(key)) {
      const s = fs.statSync(abs(key));
      st = { key, size: s.size, mtime: s.mtime.toISOString() };
      fromDisk = true;
    }
  } else st = await storage.stat(key);
  if (!st) return notFound();

  const etag = `"${st.size.toString(36)}-${Date.parse(st.mtime).toString(36)}"`;
  const head: Record<string, string> = {
    "Content-Type": mimeOf(key),
    ETag: etag,
    "Last-Modified": new Date(st.mtime).toUTCString(),
    "X-Content-Type-Options": "nosniff",
    ...(ACTIVE.test(key) ? { "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:; sandbox" } : {}),
    ...headers,
  };
  if (req?.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: head });

  if (blob && st.size > MAX_INLINE) {
    if (fromDisk) await driver.put(key, fs.readFileSync(abs(key)));
    return new Response(null, { status: 302, headers: { Location: await signedUrl(key), "Cache-Control": "no-store" } });
  }
  const body = fromDisk ? fs.readFileSync(abs(key)) : await driver.get(key);
  if (!body) return notFound();
  return new Response(new Uint8Array(body), { headers: head });
}
