import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { uniqueKey } from "@/lib/gallery";
import { fromRoot, storage } from "@/lib/storage";
import { MEDIA, canRender, probe } from "@/lib/video";

export const runtime = "nodejs";
export const maxDuration = 300;

const KIND: [RegExp, "image" | "video" | "audio", number][] = [
  [/\.(png|jpe?g|webp|gif|avif|svg)$/i, "image", 40 * 1024 ** 2],
  [/\.(mp4|m4v|mov|webm)$/i, "video", 1024 ** 3],
  [/\.(mp3|m4a|aac|wav)$/i, "audio", 100 * 1024 ** 2],
];
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "media";

/**
 * POST ?name=<file name> with the file as the body: add an image, video clip or music file to assets/video/.
 * Returns { key, kind, media } (media: size, length, sound, from ffprobe).
 */
export async function POST(req: Request) {
  if (!canRender) return Response.json({ error: "Videos are made on a computer, not on the live app." }, { status: 400 });
  const name = new URL(req.url).searchParams.get("name") ?? "";
  const match = KIND.find(([re]) => re.test(name));
  if (!match || !req.body) return Response.json({ error: "Choose an image, a video clip (MP4, MOV, WebM) or music (MP3, M4A, WAV)" }, { status: 400 });
  const [, kind, max] = match;
  if (Number(req.headers.get("content-length") ?? 0) > max) return Response.json({ error: `That file is larger than ${Math.round(max / 1024 ** 2)} MB` }, { status: 400 });

  const ext = path.extname(name).toLowerCase();
  const key = await uniqueKey(MEDIA, slug(path.basename(name, ext)), ext);
  await storage.mkdir(MEDIA);
  const file = fromRoot(...key.split("/"));
  await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), fs.createWriteStream(file));
  try {
    const media = kind === "image" && ext === ".svg" ? { width: 1080, height: 1080, hasAudio: false } : await probe(file);
    return Response.json({ key, kind, media });
  } catch (e) {
    fs.rmSync(file, { force: true });
    return Response.json({ error: `Couldn't read that file: ${(e as Error).message}` }, { status: 400 });
  }
}
