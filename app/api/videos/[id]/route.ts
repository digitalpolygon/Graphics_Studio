import { deleteVideo, getVideo, jobs, saveVideo, type Scene, type Video } from "@/lib/video";
import type { Layout } from "@/lib/videoScenes";

export const runtime = "nodejs";

// GET: the video and its render job (if one ran since the server started).
export async function GET(_req: Request, ctx: RouteContext<"/api/videos/[id]">) {
  const { id } = await ctx.params;
  const v = await getVideo(id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ video: v, job: jobs.get(id) ?? null });
}

const num = (n: unknown, min: number, max: number, dflt: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt);
const text = (s: unknown, max = 300) => (typeof s === "string" ? s.slice(0, max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[], dflt: T): T => (list.includes(v as T) ? (v as T) : dflt);

function cleanScene(s: Partial<Scene>): Scene | null {
  const src = s.source;
  const source =
    src?.type === "post" && /^[\w-]+$/.test(src.designId)
      ? { type: "post" as const, designId: src.designId, variation: src.variation === "dark" ? "dark" : "light", ...(typeof src.sizeId === "string" && /^[\w-]+$/.test(src.sizeId) ? { sizeId: src.sizeId } : {}) }
    : src?.type === "asset" && typeof src.key === "string" && src.key.startsWith("assets/") && !src.key.includes("..") ? { type: "asset" as const, key: src.key }
    : null;
  if (!source) return null;
  return {
    id: text(s.id, 40) || Math.random().toString(36).slice(2, 10),
    kind: s.kind === "video" ? "video" : "image",
    source,
    headline: text(s.headline, 160),
    subtext: text(s.subtext, 240),
    duration: num(s.duration, 1.5, 60, 4),
    motion: oneOf(s.motion, ["zoom-in", "zoom-out", "pan-left", "pan-right", "none"] as const, "zoom-in"),
    fit: oneOf(s.fit, ["auto", "cover", "contain"] as const, "auto"),
    transition: oneOf(s.transition, ["fade", "slide", "zoom", "wipe", "cut"] as const, "fade"),
    trimStart: num(s.trimStart, 0, 3600, 0),
    keepAudio: !!s.keepAudio,
    media: s.media && typeof s.media.width === "number" ? s.media : undefined,
  };
}

function cleanLayout(l: Layout | undefined): Layout | undefined {
  if (!l || typeof l !== "object") return undefined;
  return {
    spacing: num(l.spacing, 0.4, 2, 1),
    textSize: num(l.textSize, 0.6, 1.5, 1),
    logoSize: num(l.logoSize, 0.5, 1.4, 1),
    offset: num(l.offset, -400, 400, 0),
    details: l.details !== false,
    socials: l.socials !== false,
  };
}

// PUT: save the editor's state (title, intro, outro, scenes, music). The render result is kept.
export async function PUT(req: Request, ctx: RouteContext<"/api/videos/[id]">) {
  const v = await getVideo((await ctx.params).id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as Partial<Video>;
  v.title = text(b.title, 120).trim() || v.title;
  if (b.intro) v.intro = { enabled: !!b.intro.enabled, title: text(b.intro.title, 160), subtitle: text(b.intro.subtitle, 200), layout: cleanLayout(b.intro.layout) };
  if (b.outro) v.outro = { enabled: !!b.outro.enabled, title: text(b.outro.title, 160), cta: text(b.outro.cta, 80), layout: cleanLayout(b.outro.layout) };
  if (b.captions) v.captions = { size: num(b.captions.size, 0.7, 1.4, 1), position: oneOf(b.captions.position, ["bottom", "middle", "top"] as const, "bottom") };
  if (Array.isArray(b.scenes)) v.scenes = b.scenes.map(cleanScene).filter((s): s is Scene => !!s).slice(0, 40);
  if ("music" in b)
    v.music = b.music && typeof b.music.key === "string" && b.music.key.startsWith("assets/") && !b.music.key.includes("..") ? { key: b.music.key, volume: num(b.music.volume, 0, 1.5, 0.8) } : undefined;
  return Response.json(await saveVideo(v));
}

// DELETE ?confirm=yes: remove the video and its rendered MP4 (uploaded media stay in assets/video).
export async function DELETE(req: Request, ctx: RouteContext<"/api/videos/[id]">) {
  if (new URL(req.url).searchParams.get("confirm") !== "yes") return Response.json({ error: "Confirmation required" }, { status: 400 });
  await deleteVideo((await ctx.params).id);
  return Response.json({ ok: true });
}
