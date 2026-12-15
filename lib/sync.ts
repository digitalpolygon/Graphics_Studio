import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { keys } from "./config";
import { pool } from "./backup";
import { BUCKET, mimeOf, s3, storage, storageKind } from "./storage";

/**
 * "Push to live": send local work (posts, thumbnails, brands, templates, uploads, fonts, videos) to the live app's R2
 * bucket, so the team sees it without a backup + restore. Local is the main copy; only what changed is sent.
 *
 * - A file is uploaded when it's new or changed here since the last push (compared by MD5 = the R2 ETag).
 * - A file that changed on live but not here since the last push is left alone (someone edited it on live).
 * - A file deleted here is deleted on live, but only if it's still the version this computer pushed.
 * - Files that come with the app's code (tracked in git, unchanged) reach live by deploying, so they're skipped.
 * - Never sent: AI connections (API keys), the usage log, backups and working files.
 * What was pushed is remembered in data/live-sync.json.
 */
const STATE = `${keys.data}/live-sync.json`;
const REMOVED = "_meta/removed.json";
const INCLUDE = [keys.data, keys.brands, "config", keys.prompts, keys.templates, keys.assets, keys.references];
const EXCLUDE = [
  /^data\/(review|inbox|backups|imports|jobs)\//,
  /^data\/(connections\.json|usage-log\.jsonl|usage-limits\.json|live-sync\.json)$/,
  /^templates\/_/,
  /\.tmp$/,
];
const inScope = (key: string) => INCLUDE.some((p) => key.startsWith(`${p}/`)) && !EXCLUDE.some((r) => r.test(key));

export const syncAvailable = storageKind === "fs" && !!BUCKET && !!process.env.R2_ACCESS_KEY_ID;

type State = { pushedAt?: string; files: Record<string, string> };
export type SyncItem = { key: string; size: number; reason: "new" | "changed" | "replaces-live" };
export type SyncPlan = {
  upload: SyncItem[];
  remove: string[];
  /** Changed on live since the last push and not here: kept as they are on live. */
  keptLive: string[];
  unchanged: number;
  bytes: number;
  pushedAt?: string;
};

const md5 = (b: Uint8Array) => crypto.createHash("md5").update(b).digest("hex");

/** Files git tracks and that are unchanged here: they ship with the app's code. Empty when git isn't available. */
function shippedWithCode(): Set<string> {
  try {
    const run = (...args: string[]) => execFileSync("git", args, { cwd: process.cwd(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
    const modified = new Set(run("ls-files", "-z", "-m"));
    return new Set(run("ls-files", "-z").filter((k) => !modified.has(k)));
  } catch {
    return new Set();
  }
}

async function remoteFiles(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const prefix of INCLUDE) {
    let token: string | undefined;
    do {
      const r = await s3().send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `${prefix}/`, ContinuationToken: token }));
      for (const o of r.Contents ?? []) out.set(o.Key!, (o.ETag ?? "").replaceAll('"', ""));
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
  }
  return out;
}

/**
 * The files one post (or video) needs on live: the post, its thumbnails, and the uploaded photos, media and reference
 * files it uses (found by matching every path in the post against this computer's files). A video brings its render
 * and the posts its scenes show.
 */
async function postFiles(ids: string[], available: Set<string>): Promise<Set<string>> {
  const out = new Set<string>();
  const add = (k: string) => {
    for (const c of [k, k.replace(/^\/+/, ""), `assets/${k.replace(/^\/*(assets\/)?/, "")}`, k.replace(/^\/?reference\//, "reference-designs/")]) {
      let key = c;
      try {
        key = decodeURIComponent(c);
      } catch {}
      if (available.has(key)) out.add(key);
    }
  };
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      add(v);
      for (const m of v.matchAll(/\/?(?:assets|reference|reference-designs)\/[^"'\s)<>?#]+/g)) add(m[0]);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  // a video: the video, its render and uploaded media, and the posts its scenes use
  const posts = [...ids];
  for (const id of ids) {
    const key = `${keys.data}/videos/${id}.json`;
    if (!/^[\w-]+$/.test(id) || !available.has(key)) continue;
    out.add(key);
    const video = await storage.readJson<{ scenes?: { source?: { type: string; designId?: string } }[] } | null>(key, null);
    walk(video);
    for (const s of video?.scenes ?? []) if (s.source?.type === "post" && s.source.designId) posts.push(s.source.designId);
  }
  for (const id of new Set(posts)) {
    const key = `${keys.data}/designs/${id}.json`;
    if (!/^[\w-]+$/.test(id) || !available.has(key)) continue;
    out.add(key);
    for (const k of available) if (k.startsWith(`${keys.data}/thumbs/${id}-`)) out.add(k);
    walk(await storage.readJson<unknown>(key, null));
  }
  return out;
}

async function localFiles(ids?: string[]): Promise<Map<string, { size: number; md5: string }>> {
  const shipped = shippedWithCode();
  let entries = (await Promise.all(INCLUDE.map((p) => storage.list(p)))).flat().filter((e) => inScope(e.key) && !shipped.has(e.key));
  if (ids) {
    const keep = await postFiles(ids, new Set(entries.map((e) => e.key)));
    entries = entries.filter((e) => keep.has(e.key));
  }
  const out = new Map<string, { size: number; md5: string }>();
  await pool(entries, 8, async (e) => {
    const body = await storage.read(e.key);
    if (body) out.set(e.key, { size: body.length, md5: md5(body) });
  });
  return out;
}

/** What a push would change: everything, or (ids) only those posts and the files they use, with no deletions. */
async function plan(ids?: string[]): Promise<{ plan: SyncPlan; local: Map<string, { size: number; md5: string }>; remote: Map<string, string>; state: State }> {
  if (!syncAvailable) throw new Error("Push to live needs the R2_* settings in .env.local (see the README).");
  const [local, remote, state] = await Promise.all([localFiles(ids), remoteFiles(), storage.readJson<State>(STATE, { files: {} })]);
  const p: SyncPlan = { upload: [], remove: [], keptLive: [], unchanged: 0, bytes: 0, pushedAt: state.pushedAt };
  for (const [key, f] of local) {
    const live = remote.get(key);
    const last = state.files[key];
    if (live === f.md5) p.unchanged++;
    else if (last === f.md5) p.keptLive.push(key);
    else {
      p.upload.push({ key, size: f.size, reason: live === undefined ? "new" : last === undefined ? "replaces-live" : "changed" });
      p.bytes += f.size;
    }
  }
  for (const [key, last] of ids ? [] : Object.entries(state.files)) {
    if (local.has(key) || !remote.has(key)) continue;
    if (remote.get(key) === last) p.remove.push(key);
    else p.keptLive.push(key);
  }
  return { plan: p, local, remote, state };
}

export const previewSync = async (ids?: string[]) => (await plan(ids)).plan;

export async function applySync(ids?: string[]): Promise<SyncPlan> {
  const { plan: p, local, remote, state } = await plan(ids);
  await pool(p.upload, 6, async (item) => {
    const body = await storage.read(item.key);
    if (!body) return;
    await s3().send(new PutObjectCommand({ Bucket: BUCKET, Key: item.key, Body: body, ContentType: mimeOf(item.key) }));
  });
  for (let i = 0; i < p.remove.length; i += 1000) {
    const batch = p.remove.slice(i, i + 1000).map((Key) => ({ Key }));
    await s3().send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: batch, Quiet: true } }));
  }
  await unmarkRemoved(p.upload.map((u) => u.key));

  // remember what live now holds from here (files kept on live keep their old entry, so they stay protected)
  // (pushing selected posts only adds to it; pushedAt is the last full push)
  const files: Record<string, string> = ids ? { ...state.files } : {};
  for (const [key, f] of local) files[key] = f.md5;
  for (const key of p.keptLive) if (!local.has(key) && remote.has(key)) files[key] = state.files[key];
  await storage.writeJson(STATE, { pushedAt: ids ? state.pushedAt : new Date().toISOString(), files } satisfies State);
  return p;
}

/** Shipped defaults deleted on live are listed in _meta/removed.json; a pushed file must show again. */
async function unmarkRemoved(pushed: string[]) {
  if (!pushed.length) return;
  let list: string[];
  try {
    const r = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: REMOVED }));
    list = JSON.parse(await r.Body!.transformToString()) as string[];
  } catch {
    return;
  }
  const keep = list.filter((k) => !pushed.includes(k));
  if (keep.length !== list.length)
    await s3().send(new PutObjectCommand({ Bucket: BUCKET, Key: REMOVED, Body: JSON.stringify(keep, null, 1), ContentType: "application/json" }));
}
