import fs from "node:fs";
import { Readable } from "node:stream";
import { backupKey } from "@/lib/backup";
import { signedUrl, storage } from "@/lib/storage";

export const runtime = "nodejs";

// GET ?name=<backup>.studio.zip: download a saved backup (on Vercel: a short-lived signed link to the blob).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  const key = backupKey(name);
  const info = key ? await storage.stat(key) : null;
  if (!key || !info) return new Response("Not found", { status: 404 });
  if (storage.kind === "blob") return new Response(null, { status: 302, headers: { Location: await signedUrl(key), "Cache-Control": "no-store" } });
  const file = (await storage.localPath(key))!;
  return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, {
    headers: { "Content-Type": "application/zip", "Content-Length": String(info.size), "Content-Disposition": `attachment; filename="${name}"` },
  });
}
