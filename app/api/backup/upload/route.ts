import crypto from "node:crypto";
import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { IMPORTS } from "@/lib/backup";
import { fromRoot, signedUrl, storage } from "@/lib/storage";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX = 3 * 1024 ** 3;

/**
 * Upload a .studio.zip before importing it (?name=<file name>).
 * - Cloud storage (Vercel): returns { key, url }, a presigned link the browser PUTs the file to, straight into the
 *   bucket (no 4.5 MB request limit). The bucket's CORS settings must allow PUT from the app (see the README).
 * - Local: the browser sends the file as the request body and it's saved to data/imports/.
 * Returns { key } for /api/backup/import.
 */
export async function POST(req: Request) {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  if (!name.toLowerCase().endsWith(".studio.zip")) return Response.json({ error: "Choose a .studio.zip backup" }, { status: 400 });
  const key = `${IMPORTS}/${Date.now()}-${crypto.randomBytes(4).toString("hex")}.studio.zip`;
  if (storage.kind === "blob") return Response.json({ key, url: await signedUrl(key, "put") });

  if (!req.body) return Response.json({ error: "Empty upload" }, { status: 400 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return Response.json({ error: "The backup is larger than 3 GB" }, { status: 400 });
  await storage.mkdir(IMPORTS);
  const file = fromRoot(...key.split("/"));
  await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), fs.createWriteStream(file));
  return Response.json({ key });
}
