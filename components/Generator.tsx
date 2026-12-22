"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Preview from "./Preview";
import { Clock, Copy, Download, FileText, FolderDown, Images, LayoutTemplate, Paperclip, PencilRuler, Smartphone, Sparkles, Star, Trash2, Type, Undo2, X } from "lucide-react";
import dynamic from "next/dynamic";
import EditableTitle from "./EditableTitle";
import SocialPreview from "./SocialPreview";
import TextPanel from "./TextPanel";
import { isActive, label, useQueue } from "./GenerationQueue";
import { Button, useConfirm, useToast } from "./ui";

// the canvas editor is large and only needed once someone opens it
const Editor = dynamic(() => import("./Editor"), { ssr: false });
import { NextRequestHint, PostUsage, TurnUsage, usageChanged } from "./Usage";
import { download, fetchJson, kindOf, pageOf, sizesFor, type Attachment, type Design, type PostKind, type TemplatesResponse } from "@/lib/client";

const EXAMPLES = [
  "Launch post: our new product is live, with a CTA to try it free",
  "Webinar-style post: live Q&A session on Dec 12, 6pm, with a host photo",
  "Thank-you post: 10,000 customers, thank the community",
  "Tips post: three quick tips for getting started, with a CTA to read more",
];
const BLOG_EXAMPLES = [
  "Blog post: “5 lessons from our first year”. Summary: what we learned building the product and what comes next",
  "Blog post announcing a new feature, with a product screenshot",
  "Blog post: we're hiring. Title “Come build with us”, short summary about the open roles and how to apply",
];

type DesignSummary = Pick<Design, "id" | "title" | "category" | "updatedAt" | "kind">;

/**
 * Chat-based generation: describe a graphic, get Light/Dark side by side, refine, export.
 * kind "blog" = blog post headers (/blog): one blog size only, their own post list, no social preview or templates.
 * Messages go through the app-wide generation queue (GenerationQueue), so you can leave the page or start the next
 * post while one is still being made; `jobId` shows a queued new post that the server hasn't created yet.
 */
export default function Generator({ initialId, initialEdit, jobId, kind = "social" }: { initialId?: string; initialEdit?: string; jobId?: string; kind?: PostKind }) {
  const router = useRouter();
  const blog = kind === "blog";
  const page = pageOf(kind);
  const [lib, setLib] = useState<TemplatesResponse | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [recent, setRecent] = useState<DesignSummary[]>([]);
  const [sizeId, setSizeId] = useState("");
  const [msg, setMsg] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<string | null>(initialEdit ?? null);
  const [view, setView] = useState<"graphics" | "social">("graphics");
  const [textOpen, setTextOpen] = useState(false);
  const [socialVar, setSocialVar] = useState("light");
  const [caption, setCaption] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [localNotes, setLocalNotes] = useState<Attachment[][]>([]);
  const [tplDialog, setTplDialog] = useState(false);
  const [ais, setAis] = useState<{ id: string; label: string }[]>([]);
  const [aiId, setAiId] = useState("");
  const [savedTpl, setSavedTpl] = useState<{ id: string; name: string; updated?: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const captionTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useToast();
  const confirm = useConfirm();
  const chatEnd = useRef<HTMLDivElement>(null);
  const queue = useQueue();

  useEffect(() => {
    fetchJson<TemplatesResponse>("/api/templates").then((r) => {
      setLib(r);
      const own = sizesFor(r.settings.sizes, kind);
      setSizeId((s) => s || (own.find((z) => z.id === r.settings.defaultSize) ?? own[0])?.id || "");
    });
    refreshRecent();
    fetchJson<{ connections: { id: string; label: string; enabled: boolean; provider: string; apiKey?: string; model: string }[] }>("/api/connections").then((r) => {
      const list = r.connections.filter((c) => c.enabled && (c.provider === "claude-code" || (c.apiKey && c.model)));
      setAis(list);
      try {
        const saved = localStorage.getItem("studio-ai");
        if (saved && list.some((c) => c.id === saved)) setAiId(saved);
      } catch {
        /* storage unavailable */
      }
    });
  }, []);

  useEffect(() => {
    if (!initialId) {
      setDesign(null);
      setCaption("");
      return;
    }
    fetchJson<Design>(`/api/designs/${initialId}`)
      .then((d) => {
        // a post always opens on its own kind's page (social posts on Create, blog posts on Blog posts)
        if (kindOf(d) !== kind) return router.replace(`${pageOf(kindOf(d))}?d=${d.id}${initialEdit ? `&edit=${initialEdit}` : ""}`);
        setDesign(d);
        setSizeId(d.sizeId);
        setCaption(d.caption ?? "");
        if (d.failed) {
          setError(d.failed.error);
          setMsg((m) => m || d.failed!.message);
        }
      })
      .catch(() => setError("Could not load that design."));
  }, [initialId]);

  // The AI works on the server after the request returns (see app/api/generate): the post says so with `pending`,
  // which survives a reload. Messages still waiting their turn are in the queue: this post's, or (?job=) a new post's.
  const running = design?.pending;
  const viewJob = jobId && !design ? queue.jobs.find((j) => j.id === jobId) : undefined;
  const mine = queue.jobs.filter((j) => isActive(j) && (design ? j.designId === design.id : j.id === viewJob?.id));
  const tracked = mine.some((j) => j.status === "running");
  // in order: the server's pending message (unless the queue started it), then the queue's
  const waiting = [
    ...(running && !tracked ? [{ id: "pending", text: running.message, files: [] as string[], status: "running" as const, since: running.startedAt, note: "" }] : []),
    ...mine.map((j) => ({ id: j.id, text: j.text, files: j.files.map((f) => f.name), status: j.status, since: j.startedAt, note: label(j, queue.jobs) })),
  ];
  const current = waiting.find((w) => w.status !== "queued");
  const queueBusy = queue.jobs.some(isActive);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [design?.messages.length, waiting.length]);

  const currentSince = current ? current.since ?? "now" : null;
  useEffect(() => {
    if (!currentSince) return;
    const start = currentSince === "now" ? Date.now() : Date.parse(currentSince);
    const tick = () => setElapsed(Math.max(0, Math.round((Date.now() - start) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [currentSince]);

  // A queued new post: once the server has created it, show it; if it failed before that, put the message back.
  const failedJob = viewJob?.status === "failed" && !viewJob.designId ? viewJob : undefined;
  const [restored, setRestored] = useState<string>();
  if (failedJob && restored !== failedJob.id) {
    setRestored(failedJob.id);
    setError(failedJob.error ?? "");
    setMsg(failedJob.text);
    setFiles(failedJob.files);
  }
  useEffect(() => {
    if (viewJob?.designId) router.replace(`${page}?d=${viewJob.designId}`, { scroll: false });
    else if (failedJob) {
      queue.dismiss(failedJob.id);
      router.replace(page, { scroll: false });
    }
  }, [viewJob?.designId, failedJob?.id]);

  function loaded(d: Design) {
    setDesign(d);
    setCaption(d.caption ?? "");
    setLocalNotes([]);
    refreshRecent();
    usageChanged();
    if (d.failed) {
      setError(d.failed.error);
      setMsg((m) => m || d.failed!.message);
    }
  }

  // The queue says when it starts or finishes a message for this post.
  useEffect(() => {
    if (!design) return;
    const id = design.id;
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) fetchJson<Design>(`/api/designs/${id}`).then(loaded, () => {});
    };
    window.addEventListener("design-changed", onChange);
    return () => window.removeEventListener("design-changed", onChange);
  }, [design?.id]);

  // A pending post the queue isn't following (started before a reload, or in another tab): check it every few
  // seconds until the new version (or the failure) is saved.
  useEffect(() => {
    if (!design?.pending || tracked) return;
    const id = design.id;
    let alive = true;
    const t = setInterval(async () => {
      try {
        const d = await fetchJson<Design>(`/api/designs/${id}`);
        if (alive && !d.pending) loaded(d);
      } catch {
        /* try again on the next tick */
      }
    }, 2500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [design?.id, design?.pending?.startedAt, tracked]);

  function refreshRecent() {
    fetchJson<{ designs: DesignSummary[] }>("/api/designs").then((r) => setRecent(r.designs.filter((x) => kindOf(x) === kind).slice(0, 30)));
  }

  async function send(text = msg) {
    if (!text.trim() && !files.length) return;
    if (!text.trim()) return saveFiles();
    // Generate/Refine wait their turn in the queue; the form is free again straight away
    const id = queue.enqueue({ kind, text: text.trim(), files, designId: design?.id, title: design?.title, sizeId, connectionId: aiId || undefined });
    setMsg("");
    setFiles([]);
    setError("");
    if (!design) router.replace(`${page}?job=${id}`, { scroll: false });
  }

  // Files only: just file them, no design run.
  async function saveFiles() {
    const toUpload = files;
    setBusy("files");
    setFiles([]);
    setError("");
    try {
      const fd = new FormData();
      toUpload.forEach((f) => fd.append("files", f));
      fd.append("message", "");
      if (design) fd.append("designId", design.id);
      fd.append("recordOnly", "1");
      const filed = await fetchJson<{ attachments: Attachment[] }>("/api/attachments", { method: "POST", body: fd });
      const attachments = filed.attachments;
      toast(`Saved ${attachments.length} file${attachments.length > 1 ? "s" : ""}: ${[...new Set(attachments.map((a) => a.path.split("/").slice(0, -1).join("/")))].join(", ")}`);
      if (design) setDesign(await fetchJson<Design>(`/api/designs/${design.id}`));
      else setLocalNotes((n) => [...n, attachments]);
    } catch (e) {
      setError((e as Error).message.replace(/^\d+ /, ""));
      setFiles(toUpload); // upload failed: give the files back
    } finally {
      setBusy("");
      usageChanged();
    }
  }

  function addFiles(list: FileList | File[] | null) {
    const picked = Array.from(list ?? []).filter((f) => /^image\//.test(f.type) || /\.(pdf|svg|png|jpe?g|webp|gif)$/i.test(f.name));
    if (picked.length) setFiles((cur) => [...cur, ...picked]);
    else if (list && Array.from(list).length) toast("Only images and PDFs can be attached", "err");
  }

  async function changeSize(id: string) {
    setSizeId(id);
    if (design) await fetch(`/api/designs/${design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sizeId: id }) });
  }

  async function rename(title: string) {
    if (!design) return;
    try {
      const d = await fetchJson<Design>(`/api/designs/${design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
      setDesign(d);
      refreshRecent();
      toast("Renamed");
    } catch (e) {
      toast(`Couldn't rename: ${(e as Error).message}`, "err");
    }
  }

  async function toggleFavorite() {
    if (!design) return;
    const d = await fetchJson<Design>(`/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favorite: !design.favorite }),
    });
    setDesign(d);
    toast(d.favorite ? "Added to favourites. Every AI will now use it as an example." : "Removed from favourites");
  }

  async function undo() {
    if (!design) return;
    const d = await fetchJson<Design>(`/api/designs/${design.id}/undo`, { method: "POST" });
    setDesign(d);
  }

  async function saveAsTemplate(name: string, category: string, updateId?: string) {
    if (!design) return;
    try {
      const r = await fetchJson<{ id: string; name: string; updated: boolean }>(`/api/designs/${design.id}/save-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, category, updateId }),
      });
      setSavedTpl(r);
      fetchJson<TemplatesResponse>("/api/templates").then(setLib);
      fetchJson<Design>(`/api/designs/${design.id}`).then(setDesign);
    } catch (e) {
      toast((e as Error).message, "err");
      setTplDialog(false);
    }
  }

  async function exportOne(variation: string, format: "png" | "jpg" | "html") {
    if (!design) return;
    setBusy(`${variation}-${format}`);
    try {
      const slug = design.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      await download({ designId: design.id, sizeId: size!.id, variation, format, filename: `${slug}-${variation}-${size!.id}` });
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function exportZip(all: boolean) {
    if (!design) return;
    setBusy(all ? "zip-all" : "zip");
    try {
      const res = await fetch(`/api/designs/${design.id}/zip?${all ? "sizes=all" : `size=${size!.id}`}`);
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "graphics.zip";
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
      a.click();
      toast(all ? "Downloaded every variation in every size" : "Downloaded all variations");
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function duplicate() {
    if (!design) return;
    const c = await fetchJson<Design>(`/api/designs/${design.id}/duplicate`, { method: "POST" });
    toast("Duplicated, so you're now editing the copy");
    router.push(`${page}?d=${c.id}`);
  }

  async function remove() {
    if (!design) return;
    const ok = await confirm({
      title: `Delete “${design.title}”?`,
      body: <>It moves to <b>Posts → Trash</b>, where you can restore it at any time.</>,
      confirmLabel: "Move to Trash",
      danger: true,
    });
    if (!ok) return;
    await fetchJson(`/api/designs/${design.id}?confirm=yes`, { method: "DELETE" });
    toast("Moved to Trash");
    refreshRecent();
    router.push(page);
  }

  async function suggestCaption() {
    if (!design) return;
    setBusy("caption");
    try {
      const d = await fetchJson<Design>(`/api/designs/${design.id}/caption`, { method: "POST" });
      setCaption(d.caption ?? "");
      setDesign(d);
      usageChanged();
    } catch (e) {
      toast(`Couldn't write a caption: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  function editCaption(text: string) {
    if (!design) return;
    setCaption(text);
    clearTimeout(captionTimer.current);
    captionTimer.current = setTimeout(() => {
      fetch(`/api/designs/${design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caption: text }) });
    }, 600);
  }

  const sizes = lib ? sizesFor(lib.settings.sizes, kind) : [];
  const size = sizes.find((s) => s.id === sizeId) ?? sizes[0];
  const usedTemplate = design?.body?.templateId ? lib?.templates.find((t) => t.id === design.body!.templateId)?.name : null;

  return (
    <div className="flex h-screen">
      {/* ---------- Chat ---------- */}
      <section
        className={`relative w-[400px] shrink-0 flex flex-col border-r border-slate-200 bg-white ${dragOver ? "ring-2 ring-inset ring-brand" : ""}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-blue-50/90 text-center text-sm font-medium text-brand">
            <div><Paperclip className="mx-auto mb-2" />Drop photos, logos or reference designs<br /><span className="text-xs font-normal text-slate-500">The AI files them into the right folders</span></div>
          </div>
        )}
        <header className="flex items-center gap-2 border-b border-slate-200 p-3">
          <select
            value={design?.id ?? ""}
            onChange={(e) => router.push(e.target.value ? `${page}?d=${e.target.value}` : page)}
            className="flex-1 min-w-0 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="">{blog ? "New blog post…" : "New design…"}</option>
            {recent.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <button onClick={() => router.push(page)} className="rounded-md bg-navy px-3 py-1.5 text-sm text-white hover:bg-brand">
            New
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {!design && !waiting.length && (
            <div className="text-sm text-slate-600">
              {blog ? (
                <p className="mb-3">
                  Give me the blog post&apos;s <b>title</b> and a short <b>summary</b> (or just the topic). I&apos;ll make a {size ? `${size.width}×${size.height}` : "wide"} header:
                  the image covers the whole design, with the title and summary on the right. Attach a photo to use it, or I&apos;ll pick one from the library.
                </p>
              ) : (
                <p className="mb-3">
                  Describe the graphic you need. I&apos;ll design it in your brand&apos;s style and show <b>Light</b> and <b>Dark</b> versions.
                  Keep chatting to refine it.
                </p>
              )}
              {blog && !size && (
                <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                  No blog size is set up yet. Add one in <Link href="/settings" className="underline">Settings → Sizes</Link> and set its type to Blog.
                </p>
              )}
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Try</p>
              <div className="flex flex-col gap-2">
                {(blog ? BLOG_EXAMPLES : EXAMPLES).map((ex) => (
                  <button key={ex} onClick={() => setMsg(ex)} className="rounded-lg border border-slate-200 p-2 text-left text-xs hover:border-brand hover:bg-blue-50">
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
          {design?.messages.map((m, i) => (
            <div key={i} className={`flex max-w-[90%] flex-col gap-1.5 ${m.role === "user" ? "self-end items-end" : "self-start items-start"}`}>
              {m.attachments?.length ? <AttachmentList items={m.attachments} /> : null}
              {m.text && (
                <div className={`rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-navy text-white rounded-br-sm" : "bg-slate-100 text-slate-800 rounded-bl-sm"}`}>
                  {m.text}
                </div>
              )}
              {m.role === "assistant" && <TurnUsage usage={m.usage} />}
            </div>
          ))}
          {localNotes.map((items, i) => (
            <div key={`n${i}`} className="flex max-w-[90%] flex-col items-start gap-1.5 self-start">
              <AttachmentList items={items} />
              <div className="rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm text-slate-800">
                Saved. Describe the graphic you need and I&apos;ll use {items.length > 1 ? "these files" : "this file"}. Photos are already in the image library.
              </div>
            </div>
          ))}
          {waiting.map((w) => (
            <div key={w.id} className="contents">
              <div className="flex max-w-[90%] flex-col items-end gap-1.5 self-end">
                {w.files.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-1">
                    {w.files.map((n) => (
                      <span key={n} className="flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-600"><Paperclip size={11} /> {n}</span>
                    ))}
                  </div>
                )}
                <div className={`rounded-2xl rounded-br-sm px-3 py-2 text-sm text-white whitespace-pre-wrap ${w.status === "queued" ? "bg-navy/60" : "bg-navy"}`}>{w.text}</div>
              </div>
              <div className="self-start rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm text-slate-600">
                {w.status === "queued" ? (
                  <span className="flex items-center gap-1.5"><Clock size={13} /> In the queue · {w.note.replace(/^Waiting · /, "")}</span>
                ) : (
                  <span className="inline-block animate-pulse">
                    {w.status === "uploading" ? `Looking at your files and putting them in the right folders… ${elapsed}s` : `Designing and checking the result… ${elapsed}s`}
                  </span>
                )}
                <span className="block text-[11px] text-slate-400">
                  {w.status === "queued" ? "Starts when the ones before it finish" : w.status === "uploading" ? "Usually 10–40 seconds" : "Usually 1–3 minutes"}
                  {w.status !== "queued" && <> · you can leave this page or start a <button type="button" onClick={() => router.push(page)} className="underline hover:text-brand">new post</button></>}
                </span>
              </div>
            </div>
          ))}
          {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700 whitespace-pre-wrap">{error}</div>}
          <div ref={chatEnd} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="border-t border-slate-200 p-3"
        >
          {files.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <span key={i} className="flex max-w-full items-center gap-1.5 rounded-lg bg-slate-100 py-1 pl-1 pr-2 text-xs text-slate-700">
                  {/^image\//.test(f.type) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={URL.createObjectURL(f)} alt="" className="h-7 w-7 rounded object-cover" />
                  ) : (
                    <FileText size={16} className="mx-1 text-red-600" />
                  )}
                  <span className="max-w-[160px] truncate">{f.name}</span>
                  <span className="text-slate-400">{fmtSize(f.size)}</span>
                  <button type="button" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" title="Remove">
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <NextRequestHint />
          <input ref={fileInput} type="file" multiple accept="image/*,.pdf,.svg" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          <textarea
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                addFiles(e.clipboardData.files);
              }
            }}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={3}
            placeholder={
              files.length
                ? "Say what these files are for, e.g. “team photos for the launch post”, or just send to file them"
                : design
                  ? "Refine: “make the headline shorter”, “swap the image”…"
                  : blog
                    ? "e.g. Blog post: “5 lessons from our first year”, summary: …"
                    : "e.g. Launch post: our new product is live…"
            }
            className="w-full resize-none rounded-lg border border-slate-300 p-2 text-sm focus:border-brand focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            {ais.length > 1 && (
              <select
                value={aiId}
                onChange={(e) => {
                  setAiId(e.target.value);
                  try {
                    localStorage.setItem("studio-ai", e.target.value);
                  } catch {
                    /* storage unavailable */
                  }
                }}
                title="Which AI designs this. Auto uses the order in Settings → Connections."
                className="min-w-0 max-w-[110px] rounded-lg border border-slate-300 px-1.5 py-1 text-xs"
              >
                <option value="">AI: Auto</option>
                {ais.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            )}
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy === "files"} title="Attach photos, logos or reference designs (images or PDF)" className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40">
              <Paperclip size={15} /> Attach
            </button>
            <button
              // filing files into a post the AI is still working on could overwrite its chat
              disabled={busy === "files" || (!msg.trim() && (!files.length || waiting.length > 0))}
              title={queueBusy && msg.trim() ? "Runs after the generations already in the queue" : undefined}
              className="rounded-md bg-accent px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {!msg.trim() && files.length ? (busy === "files" ? "Saving…" : "Save files") : queueBusy ? (design ? "Queue refine" : "Add to queue") : design ? "Refine" : "Generate"}
            </button>
          </div>
        </form>
      </section>

      {/* ---------- Variations / social preview ---------- */}
      <section className="flex-1 min-w-0 overflow-y-auto">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-xl font-bold text-navy">
                {design ? <EditableTitle value={design.title} onSave={rename} className="-ml-1 px-1" inputClassName="text-xl font-bold text-navy" /> : <span className="truncate">{blog ? "New blog post" : "New post"}</span>}
                {design?.body && (
                  <button
                    onClick={toggleFavorite}
                    title={design.favorite ? "Favourite: every AI uses this post as an example of the look to match. Click to remove." : "Mark as favourite: every connected AI will use this post as an example of the look to match"}
                    className={`shrink-0 rounded p-1 ${design.favorite ? "text-amber-500" : "text-slate-300 hover:text-amber-500"}`}
                  >
                    <Star size={20} fill={design.favorite ? "currentColor" : "none"} />
                  </button>
                )}
              </h1>
              {design && (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-brand">{lib?.categories.find((c) => c.id === design.category)?.name ?? (design.category || "Uncategorised")}</span>
                  <span>{usedTemplate ? `Based on “${usedTemplate}”` : "Custom layout"}</span>
                  <span>· Saved {new Date(design.updatedAt).toLocaleString()}</span>
                  <PostUsage usage={design.usage} requests={design.messages.filter((m) => m.role === "user" && m.text).length} />
                </p>
              )}
            </div>
            {design?.body && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="primary" onClick={() => setEditing(lib!.settings.variations[0])}><PencilRuler size={15} /> Edit on canvas</Button>
                {!blog && <Button onClick={() => { setTextOpen((o) => !o); setView("graphics"); }} className={textOpen ? "ring-2 ring-brand" : ""} title="Change any text in the graphic (names, titles, dates…)"><Type size={15} /> Edit text</Button>}
                <Button onClick={undo} disabled={!design.versions.length} title="Go back to the previous AI version"><Undo2 size={15} /> Undo</Button>
                <Button onClick={() => exportZip(false)} disabled={!!busy} title="All variations at this size"><Download size={15} /> {busy === "zip" ? "Preparing…" : "ZIP"}</Button>
                {sizes.length > 1 && <Button onClick={() => exportZip(true)} disabled={!!busy} title="All variations in every size"><FolderDown size={15} /> {busy === "zip-all" ? "Preparing…" : "All sizes"}</Button>}
                <Button onClick={duplicate} title="Duplicate"><Copy size={15} /></Button>
                {!blog && <Button onClick={() => { setSavedTpl(null); setTplDialog(true); }} title="Save this design as a reusable template for new posts"><LayoutTemplate size={15} /> Save as template</Button>}
                <Button variant="danger" onClick={remove} title="Delete"><Trash2 size={15} /></Button>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {!blog && <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
              {([["graphics", "Graphics", Images], ["social", "Social preview", Smartphone]] as const).map(([k, label, Icon]) => (
                <button key={k} onClick={() => setView(k)} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${view === k ? "bg-white text-navy shadow-sm" : "text-slate-500 hover:text-navy"}`}>
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>}
            {sizes.length > 1 ? (
              <select value={size?.id ?? ""} onChange={(e) => changeSize(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
                {sizes.map((s) => (
                  <option key={s.id} value={s.id}>{s.label} ({s.width}×{s.height})</option>
                ))}
              </select>
            ) : size && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-sm text-slate-600">{size.label} ({size.width}×{size.height})</span>
            )}
            {!blog && view === "social" && lib && (
              <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
                {lib.settings.variations.map((v) => (
                  <button key={v} onClick={() => setSocialVar(v)} className={`rounded-md px-2.5 py-1 capitalize ${socialVar === v ? "bg-navy text-white" : "text-slate-600"}`}>{v}</button>
                ))}
              </div>
            )}
          </div>
        </header>

        <div className="p-6">
          {!(design?.body && size) ? (
            <div className="grid h-[60vh] place-items-center rounded-2xl border-2 border-dashed border-slate-300 text-center text-sm text-slate-400">
              <div>
                <Sparkles className="mx-auto mb-2 text-slate-300" size={32} />
                {waiting.length ? "Your variations will appear here…" : "Describe a graphic in the chat to get started."}
              </div>
            </div>
          ) : !blog && view === "social" ? (
            <div className="flex flex-col gap-6">
              <label className="block max-w-3xl">
                <span className="mb-1 flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Post caption
                  <span className="flex items-center gap-3 font-normal normal-case text-slate-400">
                    Saved automatically and included in ZIP downloads.
                    <Button size="sm" type="button" disabled={busy === "caption"} onClick={suggestCaption}>
                      <Sparkles size={13} /> {busy === "caption" ? "Writing…" : caption ? "Suggest another" : "Suggest caption"}
                    </Button>
                  </span>
                </span>
                <textarea value={caption} onChange={(e) => editCaption(e.target.value)} rows={4} placeholder="Write the text that goes with the post…" className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm focus:border-brand focus:outline-none" />
              </label>
              <SocialPreview
                spec={{ designId: design.id, v: design.updatedAt, variation: socialVar }}
                size={size}
                storySize={lib!.settings.sizes.find((s) => s.width / s.height < 0.7)}
                caption={caption}
              />
            </div>
          ) : (
            <div className="flex flex-col-reverse items-start gap-5 xl:flex-row">
            <div className={`grid w-full min-w-0 flex-1 gap-5 ${size.width / size.height > 2 || textOpen ? "grid-cols-1" : size.width / size.height > 1.3 ? "grid-cols-1 2xl:grid-cols-2" : "grid-cols-1 lg:grid-cols-3"} ${textOpen && size.width / size.height <= 1.3 ? "sm:grid-cols-2" : ""}`}>
              {lib!.settings.variations.map((v) => (
                <figure key={v} className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                  <button onClick={() => setEditing(v)} className="group relative block w-full" title="Click to edit on canvas">
                    <Preview spec={{ designId: design.id, v: design.updatedAt, sizeId: size.id, variation: v }} size={size} className="rounded-lg ring-1 ring-slate-100" />
                    <span className="absolute inset-0 grid place-items-center rounded-lg bg-navy/0 text-sm font-semibold text-white opacity-0 transition group-hover:bg-navy/45 group-hover:opacity-100">
                      <span className="flex items-center gap-1.5"><PencilRuler size={16} /> Edit on canvas</span>
                    </span>
                  </button>
                  <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold capitalize text-navy">
                      {v}
                      {design.audit?.[v] && (
                        <span
                          title={design.audit[v].map((i) => `${i.type}: ${i.el}, ${i.detail}`).join("\n") || "No accessibility issues found"}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium normal-case ${design.audit[v].length ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}
                        >
                          {design.audit[v].length ? `${design.audit[v].length} a11y issue${design.audit[v].length > 1 ? "s" : ""}` : "Accessible"}
                        </span>
                      )}
                    </span>
                    <span className="flex gap-1">
                      {(["png", "jpg", "html"] as const).map((f) => (
                        <Button key={f} size="sm" variant="primary" disabled={!!busy} onClick={() => exportOne(v, f)} className="uppercase">
                          {busy === `${v}-${f}` ? "…" : f}
                        </Button>
                      ))}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
            {textOpen && lib && <TextPanel key={`${design.id}-${design.versions.length}`} design={design} lib={lib} onSaved={setDesign} onClose={() => setTextOpen(false)} />}
            </div>
          )}
        </div>
      </section>

      {tplDialog && design && lib && (
        <SaveTemplateDialog
          design={design}
          categories={lib.categories}
          templates={lib.templates}
          saved={savedTpl}
          onSave={saveAsTemplate}
          onClose={() => setTplDialog(false)}
        />
      )}

      {editing && design?.body && lib && size && (
        <Editor
          design={design}
          lib={lib}
          initialVariation={editing}
          sizeId={size.id}
          onClose={(d) => {
            setEditing(null);
            setDesign(d);
            setSizeId(d.sizeId);
            router.replace(`${page}?d=${d.id}`, { scroll: false });
          }}
        />
      )}
    </div>
  );
}

/** Name + category for a new library template; */
function SaveTemplateDialog({
  design,
  categories,
  templates,
  saved,
  onSave,
  onClose,
}: {
  design: Design;
  categories: TemplatesResponse["categories"];
  templates: TemplatesResponse["templates"];
  saved: { id: string; name: string; updated?: boolean } | null;
  onSave: (name: string, category: string, updateId?: string) => Promise<void>;
  onClose: () => void;
}) {
  // the template this post came from or was last saved as: offer to update it
  const candidate = [design.savedTemplate, design.body?.templateId].find((id) => id && templates.some((t) => t.id === id));
  const [mode, setMode] = useState<"update" | "new">(candidate ? "update" : "new");
  const [updateId, setUpdateId] = useState(candidate ?? templates[0]?.id ?? "");
  const [name, setName] = useState(design.title.replace(/\s+[–-]\s+.*$/, "").replace(/\s*\(copy\)$/, ""));
  const [category, setCategory] = useState(design.category || categories[0]?.id || "");
  const [saving, setSaving] = useState(false);
  const target = templates.find((t) => t.id === updateId);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {saved ? (
          <>
            <h2 className="text-lg font-bold text-navy">{saved.updated ? "Template updated" : "Saved to the Template library"}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {saved.updated ? (
                <>“{saved.name}” now looks like this post. Posts made from it from now on use the new version. The previous version is kept in the template&apos;s history folder.</>
              ) : (
                <>“{saved.name}” is now a template. Your text, photos and canvas changes are its starting point.</>
              )}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button onClick={onClose}>Close</Button>
              <Link href="/posts?tab=templates"><Button>Open templates</Button></Link>
            </div>
          </>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              await onSave(mode === "update" ? target?.name ?? name : name.trim() || design.title, category, mode === "update" ? updateId : undefined);
              setSaving(false);
            }}
          >
            <h2 className="text-lg font-bold text-navy">Save as template</h2>
            <p className="mt-1 text-sm text-slate-600">Reuse this design as the starting point for new posts.</p>
            <div className="mt-4 flex flex-col gap-2 text-sm">
              <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${mode === "update" ? "border-brand bg-blue-50" : "border-slate-200"}`}>
                <input type="radio" checked={mode === "update"} onChange={() => setMode("update")} className="mt-1" />
                <span className="min-w-0 flex-1">
                  <b className="text-navy">Update an existing template</b>
                  <span className="block text-xs text-slate-500">Posts made from it pick up the change. The old version is backed up.</span>
                  {mode === "update" && (
                    <select value={updateId} onChange={(e) => setUpdateId(e.target.value)} className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1.5">
                      {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === candidate ? " (this post’s template)" : ""}</option>)}
                    </select>
                  )}
                </span>
              </label>
              <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${mode === "new" ? "border-brand bg-blue-50" : "border-slate-200"}`}>
                <input type="radio" checked={mode === "new"} onChange={() => setMode("new")} className="mt-1" />
                <span>
                  <b className="text-navy">Save as a new template</b>
                  <span className="block text-xs text-slate-500">Adds a separate template to the library.</span>
                </span>
              </label>
            </div>
            {mode === "new" && (
            <>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Template name</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none" />
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2">
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            </>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" onClick={onClose}>Cancel</Button>
              <Button variant="primary" disabled={saving || (mode === "new" ? !name.trim() : !target)}>
                {saving ? "Saving…" : mode === "update" ? `Update “${target?.name ?? ""}”` : "Save template"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function fmtSize(n: number) {
  return n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Attached files with where the AI filed them; click to open. */
function AttachmentList({ items }: { items: Attachment[] }) {
  return (
    <div className="flex flex-col gap-1">
      {items.map((a) => {
        const isRef = !a.asset;
        const url = a.asset ? `/assets/${a.asset}` : `/reference/${a.path.replace(/^reference-designs\//, "")}`;
        const isImg = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(a.path);
        return (
          <a key={a.path} href={url} target="_blank" rel="noreferrer" title={a.description} className="flex max-w-[330px] items-center gap-2 rounded-xl bg-white p-1.5 pr-3 text-xs shadow-sm ring-1 ring-slate-200 hover:ring-brand">
            {isImg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600"><FileText size={18} /></span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-medium text-slate-800">{a.name}</span>
              <span className="block truncate text-[11px] text-slate-500">
                {isRef ? "Reference design" : a.kind.replace(/-/g, " ")} → <span className="font-mono">{a.path.split("/").slice(0, -1).join("/")}/</span>
              </span>
            </span>
          </a>
        );
      })}
    </div>
  );
}
