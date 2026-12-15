import { originOf } from "@/lib/request";
import { canRender, getVideo, jobs, renderVideo } from "@/lib/video";

export const runtime = "nodejs";

// POST: start rendering the MP4 in the background; poll GET for progress.
export async function POST(req: Request, ctx: RouteContext<"/api/videos/[id]/render">) {
  const { id } = await ctx.params;
  if (!canRender) return Response.json({ error: "Videos are rendered on a computer with ffmpeg, not on the live app." }, { status: 400 });
  if (!(await getVideo(id))) return Response.json({ error: "Not found" }, { status: 404 });
  if (jobs.get(id)?.status === "running") return Response.json({ error: "This video is already rendering" }, { status: 409 });
  void renderVideo(id, originOf(req));
  return Response.json({ job: jobs.get(id) });
}

// GET: progress of the latest render.
export async function GET(_req: Request, ctx: RouteContext<"/api/videos/[id]/render">) {
  return Response.json({ job: jobs.get((await ctx.params).id) ?? null });
}
