"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, Clapperboard, Download, Film, ImagePlus, Images, Loader2, Music, Play, Plus, RotateCcw, Sparkles, Trash2, Upload, Volume2, VolumeX, X,
} from "lucide-react";
import { Button, PageHeader, useConfirm, useToast } from "@/components/ui";
import { PushToLive } from "@/components/PushToLive";
import { fetchJson } from "@/lib/client";

type Source = { type: "asset"; key: string } | { type: "post"; designId: string; variation?: string; sizeId?: string };
type Scene = {
  id: string;
  kind: "image" | "video";
  source: Source;
  headline: string;
  subtext: string;
  duration: number;
  motion: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "none";
  fit: "auto" | "cover" | "contain";
  transition: "fade" | "slide" | "zoom" | "wipe" | "cut";
  trimStart?: number;
  keepAudio?: boolean;
  media?: { width: number; height: number; duration?: number; hasAudio?: boolean };
};
type Layout = { spacing?: number; textSize?: number; logoSize?: number; offset?: number; details?: boolean; socials?: boolean };
type Captions = { size?: number; position?: "bottom" | "middle" | "top" };
type Video = {
  id: string;
  title: string;
  /** The brand it's made with (unset on older videos = the active brand). */
  brand?: string;
  createdAt: string;
  updatedAt: string;
  intro: { enabled: boolean; title: string; subtitle: string; layout?: Layout };
  outro: { enabled: boolean; title: string; cta: string; layout?: Layout };
  captions?: Captions;
  scenes: Scene[];
  music?: { key: string; volume: number };
  render?: { key: string; at: string; duration: number; bytes: number };
};
type Summary = Pick<Video, "id" | "title" | "updatedAt" | "render"> & { scenes: number; cover?: Source };
type Job = { status: "running" | "done" | "error"; progress: number; step: string; error?: string };
type Post = { id: string; title: string; updatedAt: string };
type Size = { id: string; label: string; width: number; height: number };

const uid = () => Math.random().toString(36).slice(2, 10);
const assetUrl = (key: string) => `/${key.split("/").map(encodeURIComponent).join("/")}`;
const thumbOf = (s: Source) => (s.type === "post" ? `/api/designs/${s.designId}/thumb?variation=${s.variation ?? "light"}${s.sizeId ? `&layout=${s.sizeId}` : ""}` : assetUrl(s.key));
const MB = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none";
const select = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

/** Upload one file to assets/video with progress. */
function uploadMedia(file: File, onProgress: (pct: number) => void): Promise<{ key: string; kind: "image" | "video" | "audio"; media: Scene["media"] }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/videos/media?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
    xhr.onload = () => {
      let body: { error?: string; key?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status < 300 && body.key) resolve(body as never);
      else reject(new Error(body.error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Upload failed"));
    xhr.send(file);
  });
}

export default function VideosPage() {
  return (
    <Suspense>
      <Videos />
    </Suspense>
  );
}

function Videos() {
  const id = useSearchParams().get("v");
  return id ? <Editor key={id} id={id} /> : <VideoList />;
}

// ---------------------------------------------------------------- list

function VideoList() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [res, setRes] = useState<{ videos: Summary[]; canRender: boolean } | null>(null);
  const [ai, setAi] = useState(false);
  const load = useCallback(() => fetchJson<{ videos: Summary[]; canRender: boolean }>("/api/videos").then(setRes), []);
  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    const v = await fetchJson<Video>("/api/videos", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    router.push(`/videos?v=${v.id}`);
  }
  async function remove(v: Summary) {
    const ok = await confirm({ title: `Delete “${v.title}”?`, body: "The video and its rendered MP4 are deleted. Uploaded clips and images stay in assets/video.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    await fetchJson(`/api/videos/${v.id}?confirm=yes`, { method: "DELETE" });
    toast("Video deleted");
    load();
  }

  return (
    <div className="min-h-screen">
      <PageHeader
        icon={Clapperboard}
        title="Videos"
        description="Short 9:16 videos for Reels, Stories and Shorts: your images, posts and clips with your brand's intro and outro, transitions and music."
        actions={res?.canRender && (
          <>
            <Button onClick={() => setAi(true)}>
              <Sparkles size={16} /> Create with AI
            </Button>
            <Button variant="accent" onClick={create}>
              <Plus size={16} /> New video
            </Button>
          </>
        )}
      />
      <div className="p-8">
        {res && !res.canRender && (
          <p className="mb-6 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">Videos are made in the app on a computer (it needs ffmpeg). Open the local app to create or render one.</p>
        )}
        {res && !res.videos.length && res.canRender && (
          <div className="grid place-items-center rounded-2xl border-2 border-dashed border-slate-300 py-20 text-center text-slate-500">
            <Clapperboard className="mb-2" />
            No videos yet.
            <span className="mt-1">
              <button onClick={create} className="text-brand underline">Make your first one</button> or{" "}
              <button onClick={() => setAi(true)} className="text-brand underline">create one with AI from your posts</button>
            </span>
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-6">
          {res?.videos.map((v) => (
            <article key={v.id} className="group flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 hover:shadow-md">
              <Link href={`/videos?v=${v.id}`} className="relative block aspect-[9/16] bg-navy">
                {v.render ? (
                  <video src={`/api/videos/${v.id}/file#t=1.5`} preload="metadata" muted className="h-full w-full object-cover" />
                ) : v.cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbOf(v.cover)} alt="" className="h-full w-full object-contain opacity-70" />
                ) : (
                  <span className="grid h-full place-items-center text-white/40"><Film size={40} /></span>
                )}
                <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {v.render ? `${v.render.duration}s` : "Not rendered"}
                </span>
              </Link>
              <div className="flex items-start gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-navy">{v.title}</h3>
                  <p className="text-[11px] text-slate-400">{v.scenes} scenes · {fmt(v.updatedAt)}</p>
                </div>
                <PushToLive ids={[v.id]} noun="video" label="" size="sm" />
                <button onClick={() => remove(v)} title="Delete" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button>
              </div>
            </article>
          ))}
        </div>
      </div>
      {ai && <AiVideo onClose={() => setAi(false)} onDone={(v) => router.push(`/videos?v=${v.id}`)} />}
    </div>
  );
}

const STYLES: { id: "mix" | "photos" | "posts"; label: string; hint: string }[] = [
  { id: "mix", label: "Photo, then post", hint: "Each post's photo full screen with a caption, then the post itself" },
  { id: "photos", label: "Photos with captions", hint: "Each post's photo full screen with a caption (posts without a photo are shown whole)" },
  { id: "posts", label: "Posts as slides", hint: "Each post shown whole, as you designed it" },
];

/** Pick posts and a style; one AI call plans the video (title, intro, captions, outro), then it opens in the editor. */
function AiVideo({ onClose, onDone }: { onClose: () => void; onDone: (v: Video) => void }) {
  const toast = useToast();
  const [style, setStyle] = useState<(typeof STYLES)[number]["id"]>("mix");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  async function make(posts: Post[], variation: string, sizeId: string) {
    setBusy(true);
    try {
      const v = await fetchJson<Video>("/api/videos/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designIds: posts.map((p) => p.id), variation, sizeId, style, brief }),
      });
      toast("Video planned. Check it, then render.");
      onDone(v);
    } catch (e) {
      toast(`Couldn't create the video: ${(e as Error).message}`, "err");
      setBusy(false);
    }
  }
  return (
    <PostPicker heading="Create a video with AI" actionLabel="Create video" busy={busy} onClose={onClose} onPick={make}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-blue-50/60 px-4 py-3">
        <Sparkles size={16} className="text-brand" />
        <input value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="What's the video about? (optional, e.g. Highlights from our launch week)" className={`${input} min-w-60 flex-1 bg-white`} />
        <div className="flex gap-1 rounded-lg bg-white p-1 text-sm ring-1 ring-slate-200">
          {STYLES.map((s) => (
            <button key={s.id} title={s.hint} onClick={() => setStyle(s.id)} className={`rounded-md px-3 py-1 ${style === s.id ? "bg-navy font-semibold text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {s.label}
            </button>
          ))}
        </div>
        <p className="w-full text-xs text-slate-500">{STYLES.find((s) => s.id === style)!.hint}. AI writes the title, intro, captions and outro; you can change anything before rendering.</p>
      </div>
    </PostPicker>
  );
}

// ---------------------------------------------------------------- editor

function Editor({ id }: { id: string }) {
  const toast = useToast();
  const [video, setVideo] = useState<Video | null>(null);
  const [canRender, setCanRender] = useState(true);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [saved, setSaved] = useState(true);
  const [job, setJob] = useState<Job | null>(null);
  const [part, setPart] = useState("intro");
  const [replay, setReplay] = useState(0);
  const [tab, setTab] = useState<"scene" | "video">("scene");
  const [uploads, setUploads] = useState<{ name: string; pct: number }[]>([]);
  const [picker, setPicker] = useState(false);
  const [brief, setBrief] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<Video | null>(null);

  useEffect(() => {
    fetchJson<{ video: Video; job: Job | null }>(`/api/videos/${id}`).then((r) => {
      setVideo(r.video);
      latest.current = r.video;
      if (r.job?.status === "running") setJob(r.job);
      if (r.video.render) setTab("video");
    });
    fetchJson<{ canRender: boolean; sizes: Size[] }>("/api/videos").then((r) => (setCanRender(r.canRender), setSizes(r.sizes)));
  }, [id]);

  const save = useCallback(async () => {
    if (!latest.current) return;
    await fetchJson(`/api/videos/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(latest.current) });
    setSaved(true);
    setReplay((r) => r + 1);
  }, [id]);

  /** Change the video; saved automatically a moment later. */
  const update = useCallback(
    (fn: (v: Video) => Video) => {
      setVideo((cur) => {
        if (!cur) return cur;
        const next = fn(cur);
        latest.current = next;
        return next;
      });
      setSaved(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => save().catch((e) => toast(`Couldn't save: ${(e as Error).message}`, "err")), 700);
    },
    [save, toast],
  );
  const show = (p: string) => {
    setPart(p);
    setTab("scene");
  };
  const setScene = (i: number, patch: Partial<Scene>) => update((v) => ({ ...v, scenes: v.scenes.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const move = (i: number, d: number) =>
    update((v) => {
      const scenes = [...v.scenes];
      const [s] = scenes.splice(i, 1);
      scenes.splice(i + d, 0, s);
      return { ...v, scenes };
    });

  // render progress
  useEffect(() => {
    if (job?.status !== "running") return;
    const t = setInterval(async () => {
      const r = await fetchJson<{ job: Job | null }>(`/api/videos/${id}/render`);
      setJob(r.job);
      if (r.job?.status === "done") {
        const fresh = await fetchJson<{ video: Video }>(`/api/videos/${id}`);
        setVideo((cur) => (cur ? { ...cur, render: fresh.video.render } : cur));
        setTab("video");
        toast("Video ready");
      } else if (r.job?.status === "error") toast(`Render failed: ${r.job.error}`, "err");
    }, 1500);
    return () => clearInterval(t);
  }, [job?.status, id, toast]);

  async function render() {
    if (timer.current) {
      clearTimeout(timer.current);
      await save();
    }
    try {
      const r = await fetchJson<{ job: Job }>(`/api/videos/${id}/render`, { method: "POST" });
      setJob(r.job);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      setUploads((u) => [...u, { name: f.name, pct: 0 }]);
      try {
        const r = await uploadMedia(f, (pct) => setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, pct } : x))));
        if (r.kind === "audio") update((v) => ({ ...v, music: { key: r.key, volume: v.music?.volume ?? 0.8 } }));
        else {
          show(String(latest.current?.scenes.length ?? 0));
          update((v) => ({
            ...v,
            scenes: [
              ...v.scenes,
              {
                id: uid(), kind: r.kind as "image" | "video", source: { type: "asset", key: r.key }, headline: "", subtext: "",
                duration: r.kind === "video" ? Math.min(8, Math.round((r.media?.duration ?? 6) * 10) / 10) : 3.5,
                motion: "zoom-in", fit: "auto", transition: "fade", keepAudio: false, media: r.media,
              },
            ],
          }));
        }
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, "err");
      } finally {
        setUploads((u) => u.filter((x) => x.name !== f.name));
      }
    }
  }

  async function uploadMusic(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (!/\.(mp3|m4a|aac|wav)$/i.test(f.name)) return toast("Choose an MP3, M4A or WAV file", "err");
    await addFiles(files);
  }

  async function suggest() {
    if (timer.current) {
      clearTimeout(timer.current);
      await save();
    }
    setSuggesting(true);
    try {
      const v = await fetchJson<Video>(`/api/videos/${id}/suggest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief }) });
      setVideo(v);
      latest.current = v;
      setReplay((r) => r + 1);
      toast("Text written. Edit anything you like.");
    } catch (e) {
      toast(`Couldn't suggest text: ${(e as Error).message}`, "err");
    } finally {
      setSuggesting(false);
    }
  }

  if (!video) return <div className="grid h-screen place-items-center text-slate-400"><Loader2 className="animate-spin" /></div>;
  const total =
    (video.intro.enabled ? 3.5 : 0) + (video.outro.enabled ? 4 : 0) + video.scenes.reduce((n, s) => n + s.duration, 0) - Math.max(0, video.scenes.length + (video.intro.enabled ? 1 : 0) + (video.outro.enabled ? 1 : 0) - 1) * 0.6;
  const rendering = job?.status === "running";

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3">
        <Link href="/videos" className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="All videos"><ArrowLeft size={18} /></Link>
        <input
          value={video.title}
          onChange={(e) => update((v) => ({ ...v, title: e.target.value }))}
          className="min-w-0 flex-1 rounded-md border border-transparent px-2 py-1 text-lg font-bold text-navy hover:border-slate-200 focus:border-brand focus:outline-none"
        />
        <span className="text-xs text-slate-400">{saved ? "Saved ✓" : "Saving…"} · about {Math.max(0, Math.round(total))}s</span>
        {video.render && (
          <a href={`/api/videos/${id}/file?download=1`}>
            <Button><Download size={16} /> Download MP4</Button>
          </a>
        )}
        {!rendering && <PushToLive ids={[id]} noun="video" />}
        <Button variant="accent" onClick={render} disabled={!canRender || rendering || !video.scenes.length}>
          {rendering ? <Loader2 size={16} className="animate-spin" /> : <Clapperboard size={16} />} {rendering ? `Rendering ${Math.round((job?.progress ?? 0) * 100)}%` : video.render ? "Render again" : "Render video"}
        </Button>
      </header>
      {rendering && (
        <div className="h-1 bg-slate-100">
          <div className="h-1 bg-accent transition-all" style={{ width: `${Math.round((job?.progress ?? 0) * 100)}%` }} />
        </div>
      )}
      {!canRender && <p className="mx-6 mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">Videos are rendered in the app on a computer (it needs ffmpeg).</p>}

      <div className="flex flex-col gap-6 p-6 xl:flex-row xl:items-start">
        <div className="min-w-0 flex-1 space-y-4">
          {/* AI text */}
          <section className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 p-4">
            <Sparkles size={16} className="text-brand" />
            <input value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="What's the video about? (optional, e.g. Day 2 panel speakers)" className={`${input} min-w-60 flex-1 bg-white`} />
            <Button onClick={suggest} disabled={suggesting || !video.scenes.length} title="One small AI call writes the intro, caption and outro text">
              {suggesting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {suggesting ? "Writing…" : "Suggest text"}
            </Button>
          </section>

          <Part title="Intro" active={part === "intro"} onPreview={() => show("intro")} enabled={video.intro.enabled} onToggle={(on) => update((v) => ({ ...v, intro: { ...v.intro, enabled: on } }))}>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={input} value={video.intro.title} placeholder="Title, e.g. Meet our speakers" onChange={(e) => update((v) => ({ ...v, intro: { ...v.intro, title: e.target.value } }))} />
              <input className={input} value={video.intro.subtitle} placeholder="Subtitle (optional)" onChange={(e) => update((v) => ({ ...v, intro: { ...v.intro, subtitle: e.target.value } }))} />
            </div>
            <p className="mt-2 text-xs text-slate-400">3.5 s: the logo animates in, then your title and the event dates and venue.</p>
            <LayoutControls value={video.intro.layout} details="Dates and venue chip" onChange={(layout) => (setPart("intro"), update((v) => ({ ...v, intro: { ...v.intro, layout } })))} />
          </Part>

          {video.scenes.map((s, i) => (
            <section key={s.id} onFocusCapture={() => part !== String(i) && show(String(i))} className={`rounded-xl bg-white p-4 ring-1 ${part === String(i) ? "ring-2 ring-brand" : "ring-slate-200"}`}>
              <div className="flex gap-4">
                <button onClick={() => show(String(i))} className="relative h-32 w-[72px] shrink-0 overflow-hidden rounded-lg bg-navy" title="Preview this scene">
                  {s.kind === "video" ? (
                    <video src={`${assetUrl((s.source as { key: string }).key)}#t=0.5`} preload="metadata" muted className="h-full w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbOf(s.source)} alt="" className={`h-full w-full ${s.source.type === "post" ? "object-contain" : "object-cover"}`} />
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] font-bold text-white">{i + 1}</span>
                  {s.kind === "video" && <Film size={14} className="absolute bottom-1 right-1 text-white" />}
                </button>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      {s.source.type === "post" ? "Post" : s.kind === "video" ? "Video clip" : "Image"}
                    </span>
                    <button onClick={() => show(String(i))} className="ml-auto flex items-center gap-1 rounded px-2 py-0.5 text-sm text-brand hover:bg-blue-50"><Play size={14} /> Preview</button>
                    <span className="flex gap-0.5">
                      <IconBtn title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></IconBtn>
                      <IconBtn title="Move down" disabled={i === video.scenes.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></IconBtn>
                      <IconBtn title="Remove scene" danger onClick={() => update((v) => ({ ...v, scenes: v.scenes.filter((_, j) => j !== i) }))}><X size={15} /></IconBtn>
                    </span>
                  </div>
                  <input className={input} value={s.headline} placeholder="Caption headline (optional)" onChange={(e) => setScene(i, { headline: e.target.value })} />
                  <input className={input} value={s.subtext} placeholder="Caption text (optional)" onChange={(e) => setScene(i, { subtext: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600">
                    <label className="flex items-center gap-1.5">
                      Length
                      <input type="number" min={1.5} max={60} step={0.5} value={s.duration} onChange={(e) => setScene(i, { duration: Number(e.target.value) || 3.5 })} className={`${select} w-20`} /> s
                    </label>
                    {s.kind === "image" ? (
                      <label className="flex items-center gap-1.5">
                        Motion
                        <select value={s.motion} onChange={(e) => setScene(i, { motion: e.target.value as Scene["motion"] })} className={select}>
                          <option value="zoom-in">Slow zoom in</option>
                          <option value="zoom-out">Slow zoom out</option>
                          <option value="pan-left">Pan left</option>
                          <option value="pan-right">Pan right</option>
                          <option value="none">Still</option>
                        </select>
                      </label>
                    ) : (
                      <>
                        <label className="flex items-center gap-1.5">
                          Start at
                          <input type="number" min={0} step={0.5} value={s.trimStart ?? 0} onChange={(e) => setScene(i, { trimStart: Math.max(0, Number(e.target.value) || 0) })} className={`${select} w-20`} /> s
                        </label>
                        {s.media?.hasAudio !== false && (
                          <button onClick={() => setScene(i, { keepAudio: !s.keepAudio })} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100">
                            {s.keepAudio ? <Volume2 size={15} /> : <VolumeX size={15} />} {s.keepAudio ? "Clip sound on" : "Clip muted"}
                          </button>
                        )}
                      </>
                    )}
                    {s.source.type === "post" && (
                      <label className="flex items-center gap-1.5" title="The size the post is laid out in. Story fills the screen; other sizes are shown whole over a blurred copy.">
                        Layout
                        <select
                          value={s.source.sizeId ?? ""}
                          onChange={(e) => {
                            const sizeId = e.target.value || undefined;
                            setScene(i, { source: { ...(s.source as Extract<Source, { type: "post" }>), sizeId }, fit: "auto", ...(sizeId === "story" ? { motion: "none" } : {}) });
                          }}
                          className={select}
                        >
                          <option value="">Post&apos;s own size</option>
                          {sizes.map((z) => <option key={z.id} value={z.id}>{z.label} ({z.width}×{z.height})</option>)}
                        </select>
                      </label>
                    )}
                    <label className="flex items-center gap-1.5">
                      Fit
                      <select value={s.fit} onChange={(e) => setScene(i, { fit: e.target.value as Scene["fit"] })} className={select}>
                        <option value="auto">Auto</option>
                        <option value="cover">Fill screen</option>
                        <option value="contain">Show whole</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5">
                      Then
                      <select value={s.transition} onChange={(e) => setScene(i, { transition: e.target.value as Scene["transition"] })} className={select}>
                        <option value="fade">Fade</option>
                        <option value="slide">Slide</option>
                        <option value="zoom">Zoom</option>
                        <option value="wipe">Wipe</option>
                        <option value="cut">Cut</option>
                      </select>
                    </label>
                    {s.kind === "video" && s.media?.duration && <span className="text-xs text-slate-400">clip is {Math.round(s.media.duration)}s</span>}
                  </div>
                </div>
              </div>
            </section>
          ))}

          {video.scenes.some((s) => s.headline || s.subtext) && (
            <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-white px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-200">
              <span className="font-semibold text-navy">Caption cards</span>
              <label className="flex items-center gap-1.5">
                Position
                <select
                  value={video.captions?.position ?? "bottom"}
                  onChange={(e) => update((v) => ({ ...v, captions: { ...v.captions, position: e.target.value as Captions["position"] } }))}
                  className={select}
                >
                  <option value="bottom">Bottom</option>
                  <option value="middle">Middle</option>
                  <option value="top">Top</option>
                </select>
              </label>
              <Slider label="Text size" min={0.7} max={1.4} step={0.05} value={video.captions?.size ?? 1} onChange={(size) => update((v) => ({ ...v, captions: { ...v.captions, size } }))} />
              <span className="text-xs text-slate-400">Applies to every scene.</span>
            </section>
          )}

          {/* add scenes */}
          <section className="rounded-xl border-2 border-dashed border-slate-300 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <label className={`inline-flex ${canRender ? "cursor-pointer" : "pointer-events-none opacity-50"}`}>
                <input type="file" multiple accept="image/*,video/mp4,video/quicktime,video/webm,.m4v" className="hidden" onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
                <span className="inline-flex items-center gap-2 rounded-md bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand"><Upload size={16} /> Upload images or clips</span>
              </label>
              <Button onClick={() => setPicker(true)}><Images size={16} /> Add posts</Button>
              <span className="text-xs text-slate-400">Posts can be laid out as a Story to fill the screen (Layout on each scene); other pictures are shown whole over a blurred background unless they&apos;re already 9:16.</span>
            </div>
            {uploads.map((u) => (
              <div key={u.name} className="mt-3 text-xs text-slate-500">
                {u.name}
                <div className="mt-1 h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-brand" style={{ width: `${u.pct}%` }} /></div>
              </div>
            ))}
          </section>

          <Part title="Outro" active={part === "outro"} onPreview={() => show("outro")} enabled={video.outro.enabled} onToggle={(on) => update((v) => ({ ...v, outro: { ...v.outro, enabled: on } }))}>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={input} value={video.outro.title} placeholder="Sign-off, e.g. Thanks for watching" onChange={(e) => update((v) => ({ ...v, outro: { ...v.outro, title: e.target.value } }))} />
              <input className={input} value={video.outro.cta} placeholder="Button text (default: the brand's website)" onChange={(e) => update((v) => ({ ...v, outro: { ...v.outro, cta: e.target.value } }))} />
            </div>
            <p className="mt-2 text-xs text-slate-400">4 s: logo, your sign-off, dates and venue, the button and social icons.</p>
            <LayoutControls value={video.outro.layout} details="Dates and venue line" socials onChange={(layout) => (setPart("outro"), update((v) => ({ ...v, outro: { ...v.outro, layout } })))} />
          </Part>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-navy"><Music size={16} /> Music</h3>
            {video.music ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <audio src={assetUrl(video.music.key)} controls className="h-9" />
                <label className="flex items-center gap-2 text-slate-600">
                  Volume
                  <input type="range" min={0.1} max={1.5} step={0.05} value={video.music.volume} onChange={(e) => update((v) => ({ ...v, music: { ...v.music!, volume: Number(e.target.value) } }))} />
                </label>
                <Button size="sm" variant="danger" onClick={() => update((v) => ({ ...v, music: undefined }))}><Trash2 size={14} /> Remove</Button>
              </div>
            ) : (
              <label className={`inline-flex ${canRender ? "cursor-pointer" : "pointer-events-none opacity-50"}`}>
                <input type="file" accept=".mp3,.m4a,.aac,.wav,audio/*" className="hidden" onChange={(e) => (uploadMusic(e.target.files), (e.target.value = ""))} />
                <span className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50"><Upload size={16} /> Upload music (MP3, M4A, WAV)</span>
              </label>
            )}
            <p className="mt-2 text-xs text-slate-400">Fades in and out, and loops if it&apos;s shorter than the video. It&apos;s turned down under clips that keep their sound. Use music you have the rights to.</p>
          </section>
        </div>

        {/* preview */}
        <aside className="w-full shrink-0 xl:sticky xl:top-20 xl:w-[380px]">
          <div className="mb-2 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
            <button onClick={() => setTab("scene")} className={`flex-1 rounded-md px-3 py-1.5 ${tab === "scene" ? "bg-white font-semibold text-navy shadow" : "text-slate-600"}`}>Scene preview</button>
            <button onClick={() => setTab("video")} disabled={!video.render} className={`flex-1 rounded-md px-3 py-1.5 disabled:opacity-40 ${tab === "video" ? "bg-white font-semibold text-navy shadow" : "text-slate-600"}`}>Rendered video</button>
          </div>
          <div className="relative mx-auto aspect-[9/16] w-[360px] overflow-hidden rounded-2xl bg-navy shadow-lg">
            {tab === "scene" ? (
              <iframe
                key={`${part}-${replay}`}
                src={`/api/videos/${id}/preview?part=${part}&r=${replay}`}
                title="Scene preview"
                className="pointer-events-none absolute left-0 top-0 h-[1920px] w-[1080px] origin-top-left border-0"
                style={{ transform: "scale(0.3333)" }}
              />
            ) : (
              video.render && <video key={video.render.at} src={`/api/videos/${id}/file?r=${encodeURIComponent(video.render.at)}`} controls autoPlay className="h-full w-full bg-black" />
            )}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-500">
            {tab === "scene" ? (
              <>
                <button onClick={() => setReplay((r) => r + 1)} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-100"><RotateCcw size={13} /> Replay</button>
                <span>Live preview of {part === "intro" ? "the intro" : part === "outro" ? "the outro" : `scene ${Number(part) + 1}`}; transitions and music are added when you render.</span>
              </>
            ) : (
              video.render && <span>{video.render.duration}s · {MB(video.render.bytes)} · rendered {fmt(video.render.at)}</span>
            )}
          </div>
          {job?.status === "running" && <p className="mt-2 text-center text-xs text-slate-500">{job.step}…</p>}
          {job?.status === "error" && <p className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">{job.error}</p>}
        </aside>
      </div>

      {picker && (
        <PostPicker
          brand={video.brand}
          onClose={() => setPicker(false)}
          onPick={(posts, variation, sizeId) => {
            show(String(video.scenes.length));
            update((v) => ({
              ...v,
              scenes: [
                ...v.scenes,
                ...posts.map((p): Scene => ({
                  id: uid(), kind: "image", source: { type: "post", designId: p.id, variation, ...(sizeId ? { sizeId } : {}) }, headline: "", subtext: "",
                  duration: sizeId === "story" ? 4.5 : 3.5, motion: sizeId === "story" ? "none" : "zoom-in", fit: "auto", transition: "slide",
                })),
              ],
            }));
            setPicker(false);
          }}
        />
      )}
    </div>
  );
}

function Part({ title, active, enabled, onToggle, onPreview, children }: { title: string; active: boolean; enabled: boolean; onToggle: (on: boolean) => void; onPreview: () => void; children: React.ReactNode }) {
  return (
    <section className={`rounded-xl bg-white p-4 ring-1 ${active ? "ring-2 ring-brand" : "ring-slate-200"}`}>
      <div className="mb-2 flex items-center gap-3">
        <h3 className="font-semibold text-navy">{title}</h3>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} /> Include
        </label>
        <button onClick={onPreview} className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-sm text-brand hover:bg-blue-50"><Play size={14} /> Preview</button>
      </div>
      <div className={enabled ? "" : "pointer-events-none opacity-40"}>{children}</div>
    </section>
  );
}

function Slider({ label, value, min, max, step, onChange, format = (n: number) => `${Math.round(n * 100)}%` }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; format?: (n: number) => string }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-24 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-32 accent-[var(--color-brand)]" />
      <span className="w-12 text-right text-xs tabular-nums text-slate-400">{format(value)}</span>
    </label>
  );
}

/** Spacing, sizes and position of the intro or outro, with show/hide for its details. */
function LayoutControls({ value = {}, details, socials, onChange }: { value?: Layout; details: string; socials?: boolean; onChange: (l: Layout) => void }) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Layout>) => onChange({ ...value, ...patch });
  const changed = ["spacing", "textSize", "logoSize"].some((k) => (value[k as keyof Layout] ?? 1) !== 1) || (value.offset ?? 0) !== 0 || value.details === false || value.socials === false;
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <button onClick={() => setOpen(!open)} className="text-sm font-medium text-brand hover:underline">
        {open ? "Hide layout" : "Adjust layout"}{changed && !open ? " (customised)" : ""}
      </button>
      {open && (
        <div className="mt-3 grid gap-x-8 gap-y-2 text-sm text-slate-600 md:grid-cols-2">
          <Slider label="Spacing" min={0.4} max={2} step={0.05} value={value.spacing ?? 1} onChange={(spacing) => set({ spacing })} />
          <Slider label="Text size" min={0.6} max={1.5} step={0.05} value={value.textSize ?? 1} onChange={(textSize) => set({ textSize })} />
          <Slider label="Logo size" min={0.5} max={1.4} step={0.05} value={value.logoSize ?? 1} onChange={(logoSize) => set({ logoSize })} />
          <Slider label="Move up/down" min={-400} max={400} step={10} value={value.offset ?? 0} onChange={(offset) => set({ offset })} format={(n) => (n === 0 ? "centre" : `${n > 0 ? "↓" : "↑"}${Math.abs(n)}`)} />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.details !== false} onChange={(e) => set({ details: e.target.checked })} /> {details}
          </label>
          {socials && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={value.socials !== false} onChange={(e) => set({ socials: e.target.checked })} /> Social icons
            </label>
          )}
          {changed && (
            <button onClick={() => onChange({})} className="flex items-center gap-1 justify-self-start text-xs text-slate-500 hover:text-navy">
              <RotateCcw size={12} /> Reset to default
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function IconBtn({ danger, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return <button {...props} className={`rounded p-1 text-slate-400 disabled:opacity-30 ${danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-slate-100 hover:text-navy"}`} />;
}

function PostPicker({
  onClose, onPick, heading = "Add posts", actionLabel = "Add", busy, children, brand,
}: { brand?: string; onClose: () => void; onPick: (posts: Post[], variation: string, sizeId: string) => void; heading?: string; actionLabel?: string; busy?: boolean; children?: React.ReactNode }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [variation, setVariation] = useState("light");
  const [sizes, setSizes] = useState<Size[]>([]);
  const [sizeId, setSizeId] = useState("story");
  useEffect(() => {
    // the video's own brand's posts (default: the active brand's)
    fetchJson<{ designs: Post[] }>(`/api/designs${brand ? `?brand=${encodeURIComponent(brand)}` : ""}`).then((r) => setPosts(r.designs));
    fetchJson<{ sizes: Size[] }>("/api/videos").then((r) => setSizes(r.sizes));
  }, [brand]);
  const shown = (posts ?? []).filter((p) => p.title.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // e.g. search "Launch", then pick the whole carousel in slide order (titles end in (1/10), (2/10)…, else by title)
  const slide = (t: string) => Number(t.match(/\((\d+)\/\d+\)\s*$/)?.[1] ?? Infinity);
  const pickShown = () =>
    setPicked([...shown].sort((a, b) => slide(a.title) - slide(b.title) || a.title.localeCompare(b.title, undefined, { numeric: true })).map((p) => p.id));

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-navy/50 p-6" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4">
          <h3 className="font-semibold text-navy">{heading}</h3>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={`${input} max-w-60`} />
          <select value={variation} onChange={(e) => setVariation(e.target.value)} className={select}>
            <option value="light">Light version</option>
            <option value="dark">Dark version</option>
          </select>
          <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} className={select} title="The size posts are laid out in. Story fills the 9:16 screen.">
            {sizes.map((z) => <option key={z.id} value={z.id}>Layout: {z.label}{z.id === "story" ? " (full screen)" : ""}</option>)}
            <option value="">Layout: each post&apos;s own size</option>
          </select>
          {q.trim() && shown.length > 0 && (
            <button onClick={pickShown} className="text-sm text-brand hover:underline">Select all {shown.length} in order</button>
          )}
          <button onClick={onClose} className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        {children}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
            {!posts && <Loader2 className="animate-spin text-slate-400" />}
            {shown.map((p) => {
              const n = picked.indexOf(p.id);
              return (
                <button key={p.id} onClick={() => toggle(p.id)} className={`overflow-hidden rounded-xl text-left ring-1 ${n >= 0 ? "ring-2 ring-brand" : "ring-slate-200 hover:ring-brand/40"}`}>
                  <span className="relative block aspect-square bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/designs/${p.id}/thumb?variation=${variation}${sizeId ? `&layout=${sizeId}` : ""}&v=${encodeURIComponent(p.updatedAt)}`} alt="" loading="lazy" className="h-full w-full object-contain" />
                    {n >= 0 && <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-brand text-xs font-bold text-white">{n + 1}</span>}
                  </span>
                  <span className="block truncate p-2 text-xs font-medium text-navy">{p.title}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 p-4">
          <span className="mr-auto text-sm text-slate-500">{picked.length ? `${picked.length} selected, added in the order you picked them` : "Pick one or more posts"}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="accent" disabled={!picked.length || busy} onClick={() => onPick(picked.map((id) => posts!.find((p) => p.id === id)!), variation, sizeId)}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} {busy ? "AI is planning the video…" : `${actionLabel} ${picked.length || ""}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
