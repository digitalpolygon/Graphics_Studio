import { activeBrandId, getSettings } from "@/lib/config";
import { canRender, listVideos, newVideo, saveVideo } from "@/lib/video";

export const runtime = "nodejs";

// GET: the active brand's videos (newest first; ?brand=all for every brand's, or another brand's id), whether this app can render (a computer with ffmpeg, not Vercel) and the social
// sizes a post can be laid out in.
export async function GET(req: Request) {
  const sizes = (await getSettings()).sizes.filter((z) => z.kind !== "blog").map(({ id, label, width, height }) => ({ id, label, width, height }));
  return Response.json({ videos: await listVideos(new URL(req.url).searchParams.get("brand") ?? undefined), canRender, sizes });
}

// POST { title? }: a new, empty video, made with the active brand.
export async function POST(req: Request) {
  const { title } = (await req.json().catch(() => ({}))) as { title?: string };
  return Response.json(await saveVideo(newVideo(await activeBrandId(), title?.trim() || undefined)));
}
