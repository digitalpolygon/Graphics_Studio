import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { activeBrandId, findSize, getBrand, getGuidelines, keys } from "./config";
import { getDesign, inlineOf } from "./designs";
import { context, screenshot } from "./export";
import { renderDocument } from "./render";
import { storage } from "./storage";
import { H, W, scenePage, type CaptionStyle, type Fit, type Layout, type Motion, type ScenePage } from "./videoScenes";
import { hosted } from "./host";

/**
 * Videos: short 9:16 motion graphics made from images, History posts and video clips, with a branded intro and outro,
 * transitions and optional (uploaded) music. Each video belongs to a brand, whose logo, facts, colours and fonts its intro,
 * outro and caption cards use. Saved in data/videos/<id>.json; the rendered MP4 in data/videos/renders/<id>.mp4.
 *
 * Rendering (on a computer with ffmpeg):
 * 1. every part becomes a short MP4 clip: intro, outro and image scenes are HTML animations captured frame by frame
 *    with Chromium; video clips are cropped to 9:16 by ffmpeg with the caption card laid over them;
 * 2. ffmpeg joins the clips with the chosen transitions (xfade) and mixes in the music.
 */
export const FPS = 30;
export const VIDEOS = `${keys.data}/videos`;
export const RENDERS = `${VIDEOS}/renders`;
export const MEDIA = `${keys.assets}/video`;
const INTRO_S = 3.5;
const OUTRO_S = 4;
const OVERLAY_S = 1.4; // the caption card's entrance; its last frame then stays over the clip

export type Transition = "fade" | "slide" | "zoom" | "wipe" | "cut";
/** A post is re-rendered at `sizeId` (a social size from Settings, e.g. "story" to fill the screen); unset: its own size. */
export type SceneSource = { type: "asset"; key: string } | { type: "post"; designId: string; variation?: string; sizeId?: string };
export type Scene = {
  id: string;
  kind: "image" | "video";
  source: SceneSource;
  headline: string;
  subtext: string;
  /** Seconds on screen (a clip uses at most its own length after trimStart). */
  duration: number;
  motion: Motion;
  fit: "auto" | Fit;
  /** How this scene hands over to the next one. */
  transition: Transition;
  trimStart?: number;
  keepAudio?: boolean;
  /** Clip facts from ffprobe, filled in on upload. */
  media?: { width: number; height: number; duration?: number; hasAudio?: boolean };
};
export type Video = {
  id: string;
  title: string;
  /** The brand it's made with (a folder under brands/); unset (older videos) = the active brand. */
  brand?: string;
  createdAt: string;
  updatedAt: string;
  intro: { enabled: boolean; title: string; subtitle: string; layout?: Layout };
  outro: { enabled: boolean; title: string; cta: string; layout?: Layout };
  /** How caption cards look on every scene. */
  captions?: CaptionStyle;
  scenes: Scene[];
  music?: { key: string; volume: number };
  render?: { key: string; at: string; duration: number; bytes: number };
};
export type VideoSummary = Pick<Video, "id" | "title" | "brand" | "createdAt" | "updatedAt" | "render"> & { scenes: number; cover?: SceneSource };

const file = (id: string) => `${VIDEOS}/${path.basename(id)}.json`;
// rendering needs ffmpeg, which hosting platforms don't have
export const canRender = !hosted;

export function newVideo(brand: string, title = "Untitled video"): Video {
  const now = new Date().toISOString();
  const id = `${now.slice(0, 10)}-${crypto.randomBytes(3).toString("hex")}`;
  return {
    id,
    title,
    brand,
    createdAt: now,
    updatedAt: now,
    intro: { enabled: true, title, subtitle: "" },
    outro: { enabled: true, title: "Thanks for watching", cta: "" },
    scenes: [],
  };
}

export const getVideo = (id: string) => storage.readJson<Video | null>(file(id), null);

export async function saveVideo(v: Video) {
  v.updatedAt = new Date().toISOString();
  await storage.writeJson(file(v.id), v);
  return v;
}

/** Videos, newest first: one brand's (default: the active brand's; older videos without a brand count as the active one's) or "all". */
export async function listVideos(brand?: string): Promise<VideoSummary[]> {
  const active = await activeBrandId();
  const want = brand ?? active;
  const entries = (await storage.list(VIDEOS)).filter((e) => /^data\/videos\/[^/]+\.json$/.test(e.key));
  const out: VideoSummary[] = [];
  for (const e of entries) {
    try {
      const v = JSON.parse(await storage.readTextOf(e)) as Video;
      out.push({ id: v.id, title: v.title, brand: v.brand, createdAt: v.createdAt, updatedAt: v.updatedAt, render: v.render, scenes: v.scenes.length, cover: v.scenes[0]?.source });
    } catch {
      // skip a broken file
    }
  }
  return out.filter((v) => want === "all" || (v.brand ?? active) === want).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The brand's guidelines and facts for the AI that writes a video's text (they come first, so they take priority). */
export async function brandPrompt(brandId?: string): Promise<string> {
  const [brand, guidelines] = await Promise.all([getBrand(brandId), getGuidelines(brandId)]);
  return [
    guidelines.trim() && `# DESIGN GUIDELINES (they override defaults)\n${guidelines.trim()}`,
    `# Brand: ${brand.name}\nFacts (use these exactly; never invent dates, places or links):\n\`\`\`json\n${JSON.stringify(brand.info, null, 1)}\n\`\`\``,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function deleteVideo(id: string) {
  const v = await getVideo(id);
  await storage.remove([file(id), ...(v?.render ? [v.render.key] : [])]);
}

// ---------------------------------------------------------------- ffmpeg

function run(cmd: string, args: string[], input?: (stdin: NodeJS.WritableStream) => Promise<void>): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(/* turbopackIgnore: true */ cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    child.on("error", (e) =>
      reject(new Error((e as NodeJS.ErrnoException).code === "ENOENT" ? `${cmd} isn't installed. Install it with: brew install ffmpeg` : e.message)),
    );
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${err.split("\n").slice(-6).join(" ")}`))));
    if (input) input(child.stdin).then(() => child.stdin.end(), (e) => (child.kill(), reject(e)));
    else child.stdin.end();
  });
}

/** Size, length and whether a media file has sound. */
export async function probe(filePath: string): Promise<{ width: number; height: number; duration?: number; hasAudio: boolean }> {
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", filePath])) as {
    streams: { codec_type: string; width?: number; height?: number; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[];
    format: { duration?: string };
  };
  const v = j.streams.find((s) => s.codec_type === "video");
  const rot = Math.abs(Number(v?.tags?.rotate ?? v?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? 0));
  const [w, h] = rot === 90 || rot === 270 ? [v?.height ?? 0, v?.width ?? 0] : [v?.width ?? 0, v?.height ?? 0];
  const duration = Number(j.format.duration);
  return { width: w, height: h, duration: Number.isFinite(duration) ? duration : undefined, hasAudio: j.streams.some((s) => s.codec_type === "audio") };
}

/** A picture that is close to 9:16 fills the screen; anything else is shown whole over a blurred copy. */
const fitOf = (s: Scene, w?: number, h?: number): Fit =>
  s.fit !== "auto" ? s.fit : w && h && Math.abs(w / h - W / H) < 0.12 ? "cover" : "contain";

const XFADE: Record<Transition, string> = { fade: "fade", slide: "slideleft", zoom: "zoomin", wipe: "wipeleft", cut: "fade" };
const transitionSeconds = (t: Transition) => (t === "cut" ? 0.04 : 0.6);

// ---------------------------------------------------------------- rendering

export type RenderJob = { status: "running" | "done" | "error"; progress: number; step: string; error?: string; startedAt: string };
const g = globalThis as unknown as { __videoJobs?: Map<string, RenderJob> };
export const jobs = (g.__videoJobs ??= new Map());

/** A post from History as a full-size PNG, in the chosen layout (a Story fills the screen; other sizes are shown whole). */
async function postImage(designId: string, variation: string, sizeId: string | undefined, dir: string, baseUrl: string): Promise<{ path: string; width: number; height: number }> {
  const d = await getDesign(designId);
  if (!d?.body) throw new Error(`A post in this video was deleted (${designId})`);
  const size = await findSize(sizeId ?? d.sizeId, d.kind);
  const html = await renderDocument({ brand: d.brand, templateId: d.body.templateId ?? "", inline: inlineOf(d), data: d.body.data, size, variation, baseUrl, styles: d.styles, extras: d.extras, fields: d.fields });
  const scale = Math.min(2, 1080 / size.width);
  const png = await screenshot(html, size.width, size.height, { format: "png", scale });
  const out = path.join(dir, `post-${designId}-${variation}-${size.id}.png`);
  fs.writeFileSync(out, png);
  return { path: out, width: size.width, height: size.height };
}

/** Capture an HTML animation frame by frame into ffmpeg (JPEG frames, or PNG with transparency for overlays). */
async function captureFrames(html: string, seconds: number, transparent: boolean, write: (frame: Buffer) => Promise<void>, onFrame: (i: number, n: number) => void) {
  const ctx = await context({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.evaluate(() => (window as unknown as { __ready: Promise<unknown> }).__ready);
    const n = Math.max(1, Math.round(seconds * FPS));
    for (let i = 0; i < n; i++) {
      await page.evaluate((t) => (window as unknown as { __seek: (t: number) => void }).__seek(t), i / FPS);
      const shot = await page.screenshot(transparent ? { type: "png", omitBackground: true } : { type: "jpeg", quality: 92 });
      await write(shot);
      onFrame(i + 1, n);
    }
  } finally {
    await ctx.close();
  }
}

function writer(stdin: NodeJS.WritableStream) {
  return (b: Buffer) => new Promise<void>((resolve, reject) => (stdin.write(b, (e) => (e ? reject(e) : resolve()))));
}

const ENCODE = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(FPS), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];
const silence = (seconds: number) => ["-f", "lavfi", "-t", seconds.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"];

/** An HTML part (intro, outro, image scene) as an MP4 clip with a silent sound track. */
async function htmlClip(html: string, seconds: number, out: string, onFrame: (i: number, n: number) => void) {
  await run(
    "ffmpeg",
    ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", ...silence(seconds), "-map", "0:v", "-map", "1:a", ...ENCODE, "-t", seconds.toFixed(3), out],
    (stdin) => captureFrames(html, seconds, false, writer(stdin), onFrame),
  );
}

/** A video clip cropped (or fitted) to 9:16, with the caption card over it. */
async function videoClip(src: string, scene: Scene, seconds: number, fit: Fit, overlayHtml: string, out: string, hasAudio: boolean, onFrame: (i: number, n: number) => void) {
  const fitFilter =
    fit === "cover"
      ? `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}[bg]`
      : `[0:v]split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=40:4,eq=brightness=-0.12[bb];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bb][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${FPS}[bg]`;
  const audio = scene.keepAudio && hasAudio ? ["-map", "[a]"] : ["-map", "2:a"];
  const filters = [fitFilter, `[bg][1:v]overlay=0:0:format=auto,format=yuv420p[v]`];
  if (scene.keepAudio && hasAudio) filters.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo,apad[a]`);
  await run(
    "ffmpeg",
    [
      "-y",
      "-ss", String(scene.trimStart ?? 0), "-t", seconds.toFixed(3), "-i", src,
      "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
      ...silence(seconds),
      "-filter_complex", filters.join(";"),
      "-map", "[v]", ...audio,
      ...ENCODE, "-t", seconds.toFixed(3), out,
    ],
    (stdin) => captureFrames(overlayHtml, OVERLAY_S, true, writer(stdin), onFrame),
  );
}

type Part = { seconds: number; transition: Transition; make: (out: string, onFrame: (i: number, n: number) => void) => Promise<void> };

export async function renderVideo(id: string, baseUrl: string) {
  const job: RenderJob = { status: "running", progress: 0, step: "Preparing", startedAt: new Date().toISOString() };
  jobs.set(id, job);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `video-${id}-`));
  try {
    const v = await getVideo(id);
    if (!v) throw new Error("Video not found");
    if (!v.scenes.length) throw new Error("Add at least one image or clip first");
    const brand = await getBrand(v.brand);
    const html = (p: ScenePage) => scenePage(brand, p, baseUrl);
    const parts: Part[] = [];

    if (v.intro.enabled)
      parts.push({ seconds: INTRO_S, transition: "fade", make: async (out, f) => htmlClip(await html({ part: "intro", title: v.intro.title, subtitle: v.intro.subtitle, duration: INTRO_S, layout: v.intro.layout }), INTRO_S, out, f) });

    for (const [i, s] of v.scenes.entries()) {
      job.step = `Preparing scene ${i + 1}`;
      let local: string | null;
      let dims: { width: number; height: number } | undefined = s.media;
      if (s.source.type === "post") {
        const img = await postImage(s.source.designId, s.source.variation ?? "light", s.source.sizeId, dir, baseUrl);
        local = img.path;
        dims = img;
      } else local = await storage.localPath(s.source.key);
      if (!local) throw new Error(`Scene ${i + 1}: its file is missing`);
      const fit = fitOf(s, dims?.width, dims?.height);

      if (s.kind === "video") {
        const info = await probe(local);
        const seconds = Math.max(1.5, Math.min(s.duration, (info.duration ?? s.duration) - (s.trimStart ?? 0)));
        const overlay = await html({ part: "overlay", headline: s.headline, subtext: s.subtext, duration: seconds, caption: v.captions });
        const src = local;
        parts.push({ seconds, transition: s.transition, make: (out, f) => videoClip(src, s, seconds, fitOf(s, info.width, info.height), overlay, out, info.hasAudio, f) });
      } else {
        // the page loads the picture through its own URL: a data: URL keeps post renders (temporary files) working
        const mime = /\.png$/i.test(local) ? "image/png" : /\.svg$/i.test(local) ? "image/svg+xml" : /\.webp$/i.test(local) ? "image/webp" : "image/jpeg";
        const src = `data:${mime};base64,${fs.readFileSync(/* turbopackIgnore: true */ local).toString("base64")}`;
        const seconds = Math.max(1.5, s.duration);
        const page = await html({ part: "image", src, fit, motion: s.motion, headline: s.headline, subtext: s.subtext, duration: seconds, caption: v.captions });
        parts.push({ seconds, transition: s.transition, make: (out, f) => htmlClip(page, seconds, out, f) });
      }
    }

    if (v.outro.enabled)
      parts.push({ seconds: OUTRO_S, transition: "fade", make: async (out, f) => htmlClip(await html({ part: "outro", title: v.outro.title, cta: v.outro.cta, duration: OUTRO_S, layout: v.outro.layout }), OUTRO_S, out, f) });

    // 1. each part as its own clip (progress: 85% for this, the rest for joining)
    const clips: string[] = [];
    for (const [i, p] of parts.entries()) {
      job.step = `Rendering part ${i + 1} of ${parts.length}`;
      const out = path.join(dir, `part-${String(i).padStart(2, "0")}.mp4`);
      await p.make(out, (f, n) => (job.progress = ((i + f / n) / parts.length) * 0.85));
      clips.push(out);
    }

    // 2. join with transitions, add music
    job.step = "Joining scenes and adding music";
    const inputs = clips.flatMap((c) => ["-i", c]);
    const filters: string[] = [];
    let vLabel = "0:v";
    let aLabel = "0:a";
    let length = parts[0].seconds;
    for (let i = 1; i < parts.length; i++) {
      const t = parts[i - 1].transition;
      const td = Math.min(transitionSeconds(t), parts[i - 1].seconds / 2, parts[i].seconds / 2);
      filters.push(`[${vLabel}][${i}:v]xfade=transition=${XFADE[t]}:duration=${td}:offset=${(length - td).toFixed(3)}[v${i}]`);
      filters.push(`[${aLabel}][${i}:a]acrossfade=d=${td}:c1=tri:c2=tri[a${i}]`);
      vLabel = `v${i}`;
      aLabel = `a${i}`;
      length += parts[i].seconds - td;
    }
    let audioOut = aLabel;
    const musicPath = v.music ? await storage.localPath(v.music.key) : null;
    if (musicPath) {
      const keepsSound = v.scenes.some((s) => s.kind === "video" && s.keepAudio);
      const vol = (v.music!.volume ?? 0.8) * (keepsSound ? 0.45 : 1);
      inputs.push("-stream_loop", "-1", "-i", musicPath);
      const m = clips.length;
      filters.push(`[${m}:a]atrim=0:${length.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${vol.toFixed(2)},afade=t=in:d=1,afade=t=out:st=${Math.max(0, length - 2).toFixed(3)}:d=2[mus]`);
      filters.push(`[${aLabel}][mus]amix=inputs=2:duration=first:normalize=0[mix]`);
      audioOut = "mix";
    }
    const map = (l: string) => (l.includes(":") ? l : `[${l}]`);
    const final = path.join(dir, "video.mp4");
    await run("ffmpeg", [
      "-y", ...inputs,
      ...(filters.length ? ["-filter_complex", filters.join(";")] : []),
      "-map", map(vLabel), "-map", map(audioOut),
      "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS),
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", length.toFixed(3), final,
    ]);
    job.progress = 0.98;

    const key = `${RENDERS}/${v.id}.mp4`;
    const body = fs.readFileSync(final);
    await storage.write(key, body);
    const latest = (await getVideo(id)) ?? v;
    latest.render = { key, at: new Date().toISOString(), duration: Math.round(length * 10) / 10, bytes: body.length };
    await saveVideo(latest);
    Object.assign(job, { status: "done", progress: 1, step: "Done" });
  } catch (e) {
    console.error("video render failed", e);
    Object.assign(job, { status: "error", error: (e as Error).message, step: "Failed" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
