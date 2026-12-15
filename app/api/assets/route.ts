import path from "node:path";
import { keys } from "@/lib/config";
import { uniqueKey } from "@/lib/gallery";
import { storage } from "@/lib/storage";

const IMG = /\.(png|jpe?g|webp|svg|gif|avif)$/i;

// Lists every image under /assets (paths relative to /assets).
export async function GET() {
  const assets = (await storage.list(keys.assets))
    .map((e) => e.key.slice(keys.assets.length + 1))
    .filter((r) => IMG.test(r) && !r.split("/").includes("fonts"));
  return Response.json({ assets });
}

const SAFE_IMG = /\.(png|jpe?g|webp|svg|gif|avif)$/i;
const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "image";

/**
 * POST multipart { file, folder? }: add an image to /assets straight from the editor (no AI, no tokens).
 * folder is relative to /assets (e.g. "photos/people"); default "uploads". Never overwrites an existing file.
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !SAFE_IMG.test(file.name)) return Response.json({ error: "Choose an image (PNG, JPG, WebP, SVG, GIF)" }, { status: 400 });
  if (file.size > 25 * 1024 * 1024) return Response.json({ error: "Image is larger than 25 MB" }, { status: 400 });
  const folder = String(form.get("folder") || "uploads")
    .split("/")
    .map(slug)
    .filter((p) => p && p !== "fonts" && p !== "image")
    .slice(0, 3)
    .join("/") || "uploads";
  const ext = path.extname(file.name).toLowerCase();
  const target = await uniqueKey(`${keys.assets}/${folder}`, slug(path.basename(file.name, ext)), ext);
  await storage.write(target, Buffer.from(await file.arrayBuffer()));
  return Response.json({ asset: target.slice(keys.assets.length + 1) });
}
