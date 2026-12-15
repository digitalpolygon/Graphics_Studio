"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, FolderTree, ImageIcon, Loader2, X } from "lucide-react";
import { Button, Segmented } from "@/components/ui";
import { kindOf, sizesFor, type PostKind, type Settings, type Size } from "@/lib/client";

export type BulkPost = { id: string; title: string; sizeId: string; kind?: PostKind; caption?: string };

type Options = {
  variations: string[];
  /** true: each post in the size it was made in; false: the sizes below (per kind of post). */
  ownSize: boolean;
  sizes: string[];
  format: "png" | "jpg";
  scale: number;
  folders: "post" | "size" | "flat";
  captions: boolean;
};
type Job = { post: BulkPost; size: Size; variation: string; path: string };

const STORE = "studio.bulkDownload";
const CONCURRENCY = 3; // renders at once: fast without swamping the shared browser

const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
const sizeFolder = (s: Size) => `${s.label.replace(/[^\w]+/g, "-")}-${s.width}x${s.height}`;

/**
 * Download many posts in one ZIP, choosing variations, sizes, format and resolution.
 * Each image is rendered by /api/export from the browser (a few at a time) and zipped here, so there's real progress,
 * it can be cancelled, and no single server request runs long enough to hit the hosting time limit.
 */
export default function BulkDownload({ posts, settings, onClose, toast }: {
  posts: BulkPost[];
  settings: Settings;
  onClose: () => void;
  toast: (text: string, kind?: "ok" | "err" | "info") => void;
}) {
  const [o, setO] = useState<Options>(() => {
    const base: Options = { variations: settings.variations, ownSize: true, sizes: [], format: "png", scale: settings.exportScale, folders: "post", captions: true };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Options> | null;
      if (!saved) return base;
      const merged = { ...base, ...saved };
      // drop variations or sizes removed from Settings since last time
      merged.variations = merged.variations.filter((v) => settings.variations.includes(v));
      merged.sizes = merged.sizes.filter((id) => settings.sizes.some((s) => s.id === id));
      if (!merged.variations.length) merged.variations = settings.variations;
      return merged;
    } catch {
      return base;
    }
  });
  const set = (p: Partial<Options>) => setO((cur) => ({ ...cur, ...p }));
  const [progress, setProgress] = useState<{ done: number; total: number; current: string; failed: string[] } | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify(o)); } catch {}
  }, [o]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !progress && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [progress, onClose]);

  const kinds = useMemo(() => [...new Set(posts.map((p) => kindOf(p)))].sort() as PostKind[], [posts]);

  const jobs = useMemo(() => {
    const ownSizeOf = (p: BulkPost) => {
      const ofKind = sizesFor(settings.sizes, kindOf(p));
      return settings.sizes.find((s) => s.id === p.sizeId) ?? ofKind.find((s) => s.id === settings.defaultSize) ?? ofKind[0] ?? settings.sizes[0];
    };
    // posts with the same title get distinct folders/filenames
    const seen = new Map<string, number>();
    const out: Job[] = [];
    for (const post of posts) {
      const base = slugOf(post.title) || post.id;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const slug = n > 1 ? `${base}-${n}` : base;
      const chosen = o.ownSize ? [] : sizesFor(settings.sizes, kindOf(post)).filter((s) => o.sizes.includes(s.id));
      for (const size of chosen.length ? chosen : [ownSizeOf(post)]) {
        for (const variation of o.variations) {
          const file = `${slug}-${variation}-${size.width}x${size.height}.${o.format}`;
          const dir = o.folders === "post" ? `${slug}/` : o.folders === "size" ? `${sizeFolder(size)}/` : "";
          out.push({ post, size, variation, path: dir + file });
        }
      }
    }
    return out;
  }, [posts, o, settings]);

  async function run() {
    const ctrl = new AbortController();
    abort.current = ctrl;
    const failed: string[] = [];
    let done = 0;
    setProgress({ done, total: jobs.length, current: "", failed });
    const { default: JSZip } = await import("jszip"); // only loaded when someone downloads
    const zip = new JSZip();

    const queue = [...jobs];
    const worker = async () => {
      for (let job = queue.shift(); job && !ctrl.signal.aborted; job = queue.shift()) {
        setProgress((p) => p && { ...p, current: job!.post.title });
        try {
          const res = await fetch("/api/export", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ designId: job.post.id, sizeId: job.size.id, variation: job.variation, format: o.format, scale: o.scale }),
            signal: ctrl.signal,
          });
          if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
          zip.file(job.path, await res.blob());
        } catch (e) {
          if (ctrl.signal.aborted) return;
          failed.push(`${job.path}: ${(e as Error).message}`);
        }
        done++;
        setProgress((p) => p && { ...p, done, failed: [...failed] });
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));

    if (ctrl.signal.aborted) {
      setProgress(null);
      toast("Download cancelled", "info");
      return;
    }
    if (failed.length === jobs.length) {
      setProgress((p) => p && { ...p, current: "" });
      toast(`Nothing could be exported: ${failed[0]}`, "err");
      return;
    }
    if (o.captions) {
      const withCaption = posts.filter((p) => p.caption?.trim());
      if (o.folders === "post") {
        const dirOf = new Map(jobs.map((j) => [j.post.id, j.path.split("/")[0]]));
        withCaption.forEach((p) => zip.file(`${dirOf.get(p.id)}/caption.txt`, p.caption!));
      }
      if (withCaption.length) {
        const cell = (s: string) => `"${s.replace(/"/g, '""')}"`;
        zip.file("captions.csv", ["title,caption", ...withCaption.map((p) => `${cell(p.title)},${cell(p.caption!)}`)].join("\n"));
      }
    }
    if (failed.length) zip.file("errors.txt", failed.join("\n"));

    setProgress((p) => p && { ...p, current: "Packing ZIP…" });
    const blob = await zip.generateAsync({ type: "blob", compression: o.format === "png" ? "STORE" : "DEFLATE" }); // images are already compressed
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob),
      download: `posts-${posts.length}-post${posts.length === 1 ? "" : "s"}-${new Date().toLocaleDateString("en-CA")}.zip`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    toast(failed.length ? `Downloaded ${jobs.length - failed.length} of ${jobs.length} images (see errors.txt)` : `Downloaded ${jobs.length} images`, failed.length ? "err" : "ok");
    onClose();
  }

  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const missingKinds = !o.ownSize && kinds.filter((k) => !sizesFor(settings.sizes, k).some((s) => o.sizes.includes(s.id)));
  const pct = progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[90] grid animate-fade place-items-center bg-navy/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !progress && onClose()}>
      <div role="dialog" aria-modal aria-labelledby="bulk-title" className="flex max-h-[90vh] w-full max-w-xl animate-pop flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-r from-blue-50/80 to-orange-50/60 px-6 py-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-navy text-white shadow-md shadow-navy/30"><Download size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="bulk-title" className="text-base font-semibold text-navy">Download {posts.length} post{posts.length === 1 ? "" : "s"}</h2>
            <p className="text-sm text-slate-500">Choose what goes into the ZIP.</p>
          </div>
          {!progress && <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-navy"><X size={18} /></button>}
        </header>

        {progress ? (
          <div className="space-y-4 px-6 py-8">
            <div className="flex items-baseline justify-between text-sm">
              <span className="flex min-w-0 items-center gap-2 font-medium text-navy">
                <Loader2 size={16} className="shrink-0 animate-spin text-brand" />
                <span className="truncate">{progress.current || "Starting…"}</span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-500">{progress.done} / {progress.total}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-gradient-to-r from-brand via-sky-400 to-accent bg-[length:200%_100%] animate-shimmer transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
            {!!progress.failed.length && <p className="text-xs text-red-600">{progress.failed.length} failed so far; they&apos;re listed in errors.txt inside the ZIP.</p>}
            <div className="flex justify-end">
              <Button variant="ghost" onClick={() => abort.current?.abort()}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-6 overflow-y-auto px-6 py-5">
              <Field label="Variations">
                <div className="flex flex-wrap gap-2">
                  {settings.variations.map((v) => (
                    <Chip key={v} on={o.variations.includes(v)} onClick={() => set({ variations: toggleIn(o.variations, v) })}>
                      <span className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${v === "dark" ? "bg-navy" : v === "light" ? "bg-white" : "bg-gradient-to-br from-brand to-accent"}`} />
                      <span className="capitalize">{v}</span>
                    </Chip>
                  ))}
                </div>
              </Field>

              <Field label="Sizes">
                <div className="mb-3">
                  <Segmented value={o.ownSize ? "own" : "pick"} options={[["own", "Each post's own size"], ["pick", "Choose sizes"]]} onChange={(v) => set({ ownSize: v === "own" })} />
                </div>
                {!o.ownSize && (
                  <div className="animate-rise space-y-3">
                    {kinds.map((k) => (
                      <div key={k}>
                        {kinds.length > 1 && <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{k === "blog" ? "Blog posts" : "Social posts"}</div>}
                        <div className="grid grid-cols-2 gap-2">
                          {sizesFor(settings.sizes, k).map((s) => (
                            <Chip key={s.id} on={o.sizes.includes(s.id)} onClick={() => set({ sizes: toggleIn(o.sizes, s.id) })} className="justify-start">
                              <SizeGlyph size={s} />
                              <span className="min-w-0 text-left">
                                <span className="block truncate">{s.label}</span>
                                <span className="block text-[11px] font-normal text-slate-400">{s.width} × {s.height}</span>
                              </span>
                            </Chip>
                          ))}
                        </div>
                      </div>
                    ))}
                    {missingKinds && missingKinds.length > 0 && (
                      <p className="text-xs text-amber-700">No {missingKinds.join(" or ")} size chosen: those posts use their own size.</p>
                    )}
                  </div>
                )}
              </Field>

              <div className="grid gap-6 sm:grid-cols-2">
                <Field label="Format">
                  <Segmented value={o.format} options={[["png", "PNG"], ["jpg", "JPG"]]} onChange={(format) => set({ format })} />
                  <p className="mt-1.5 text-[11px] text-slate-400">{o.format === "png" ? "Sharpest; larger files." : "Smaller files, quick to share."}</p>
                </Field>
                <Field label="Resolution">
                  <Segmented value={String(o.scale)} options={[["1", "1×"], ["2", "2×"], ["3", "3×"]]} onChange={(v) => set({ scale: Number(v) })} />
                  <p className="mt-1.5 text-[11px] text-slate-400">{o.scale === 1 ? "Exact pixel size." : `${o.scale}× the pixels, for crisp retina screens.`}</p>
                </Field>
              </div>

              <Field label="Folders in the ZIP">
                <Segmented value={o.folders} options={[["post", "One per post"], ["size", "One per size"], ["flat", "No folders"]]} onChange={(folders) => set({ folders })} />
              </Field>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                <input type="checkbox" checked={o.captions} onChange={(e) => set({ captions: e.target.checked })} className="h-4 w-4 accent-[var(--color-brand)]" />
                Include captions (caption.txt per post and a captions.csv)
              </label>
            </div>

            <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
              <span className="flex items-center gap-1.5 text-sm text-slate-600">
                <ImageIcon size={15} className="text-slate-400" />
                <b className="tabular-nums text-navy">{jobs.length}</b> image{jobs.length === 1 ? "" : "s"}
                {o.folders !== "flat" && <><FolderTree size={15} className="ml-2 text-slate-400" /> {o.folders === "post" ? "by post" : "by size"}</>}
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={onClose}>Cancel</Button>
                <Button variant="accent" onClick={run} disabled={!jobs.length || !o.variations.length}>
                  <Download size={16} /> Download ZIP
                </Button>
              </div>
            </footer>
            {jobs.length > 80 && <p className="bg-amber-50 px-6 py-2 text-xs text-amber-800">That&apos;s a lot of images; it may take a few minutes. Keep this tab open.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      {children}
    </div>
  );
}

function Chip({ on, onClick, children, className = "" }: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ring-1 transition active:scale-[0.97] ${
        on ? "bg-blue-50 text-navy ring-2 ring-brand" : "bg-white text-slate-600 ring-slate-200 hover:ring-brand/50"
      } ${className}`}
    >
      {children}
      {on && <Check size={14} className="ml-auto shrink-0 animate-pop text-brand" />}
    </button>
  );
}

/** A tiny rectangle in the size's aspect ratio. */
function SizeGlyph({ size }: { size: Size }) {
  const r = size.width / size.height;
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center">
      <span className="rounded-[3px] border-2 border-current opacity-60" style={{ width: r >= 1 ? 22 : 22 * r, height: r >= 1 ? 22 / r : 22 }} />
    </span>
  );
}
