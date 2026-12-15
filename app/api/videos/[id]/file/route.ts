import fs from "node:fs";
import { Readable } from "node:stream";
import { fileResponse, fromRoot, storage } from "@/lib/storage";
import { getVideo } from "@/lib/video";

export const runtime = "nodejs";

// GET [?download=1]: the rendered MP4. Supports Range requests locally, so the player can seek.
export async function GET(req: Request, ctx: RouteContext<"/api/videos/[id]/file">) {
  const v = await getVideo((await ctx.params).id);
  if (!v?.render) return new Response("Not rendered yet", { status: 404 });
  const name = `${v.title.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || v.id}.mp4`;
  const headers: Record<string, string> = { "Content-Type": "video/mp4", "Cache-Control": "no-store", "Accept-Ranges": "bytes" };
  if (new URL(req.url).searchParams.get("download")) headers["Content-Disposition"] = `attachment; filename="${name}"`;
  if (storage.kind !== "fs") return fileResponse(v.render.key, headers);

  const file = fromRoot(...v.render.key.split("/"));
  if (!fs.existsSync(file)) return new Response("Not found", { status: 404 });
  const size = fs.statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  if (!m) return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, { headers: { ...headers, "Content-Length": String(size) } });
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
  });
}
