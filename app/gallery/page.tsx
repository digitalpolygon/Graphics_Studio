"use client";

import {
  ArrowLeft, Check, Copy, Download, ExternalLink, FileText, Folder, FolderInput, FolderOpen, FolderPlus, ImageIcon, Pencil, RotateCcw,
  Search, Trash2, Upload, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, SidePanel, SideItem, useConfirm, useToast } from "@/components/ui";
import { fetchJson } from "@/lib/client";

type Root = "assets" | "reference";
type GFile = { path: string; name: string; folder: string; size: number; mtime: string; kind: "image" | "pdf" | "file"; usedBy: string[] };
type Listing = { folders: { path: string; count: number }[]; files: GFile[] };
type TrashEntry = { id: string; root: Root; path: string; deletedAt: string; size: number };

const ROOTS: { id: Root; label: string; hint: string }[] = [
  { id: "assets", label: "Design assets", hint: "Photos, logos, backgrounds used in graphics" },
  { id: "reference", label: "Reference designs", hint: "PDFs and screenshots the AI can study" },
];
const urlOf = (root: Root, p: string) => `/${root === "assets" ? "assets" : "reference"}/${p.split("/").map(encodeURIComponent).join("/")}`;
const fmtSize = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Gallery: the photos, logos and reference files the designs use. Upload, organise, preview, delete (restorable). */
export default function GalleryPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [root, setRoot] = useState<Root>("assets");
  const [data, setData] = useState<Listing | null>(null);
  const [folder, setFolder] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<GFile | null>(null);
  const [dims, setDims] = useState<string>("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState<{ kind: "mkdir" } | { kind: "move"; files: GFile[] } | { kind: "rename"; file: GFile } | null>(null);
  const [trash, setTrash] = useState<TrashEntry[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async (r: Root = root) => {
    const d = await fetchJson<Listing>(`/api/gallery?root=${r}`);
    setData(d);
    return d;
  }, [root]);

  useEffect(() => {
    let alive = true;
    fetchJson<Listing>(`/api/gallery?root=${root}`).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [root]);

  const files = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.files.filter((f) => (q ? f.path.toLowerCase().includes(q) : f.folder === folder));
  }, [data, folder, query]);
  const subfolders = useMemo(
    () => (data && !query ? data.folders.filter((f) => f.path && f.path.split("/").slice(0, -1).join("/") === folder) : []),
    [data, folder, query],
  );
  const pickedFiles = files.filter((f) => picked.has(f.path));

  // ---- actions
  async function upload(list: FileList | File[] | null) {
    const arr = Array.from(list ?? []);
    if (!arr.length) return;
    setBusy("upload");
    try {
      const fd = new FormData();
      fd.append("root", root);
      fd.append("folder", folder);
      arr.forEach((f) => fd.append("files", f));
      const r = await fetchJson<{ saved: string[]; skipped: number }>("/api/gallery", { method: "POST", body: fd });
      await load();
      toast(`Added ${r.saved.length} file${r.saved.length === 1 ? "" : "s"} to ${folder || "the top folder"}${r.skipped ? ` (${r.skipped} skipped: only images and PDFs)` : ""}`);
    } catch (e) {
      toast(`Upload failed: ${(e as Error).message.replace(/^\d+ /, "")}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function remove(list: GFile[]) {
    if (!list.length) return;
    const used = list.filter((f) => f.usedBy.length);
    const ok = await confirm({
      title: list.length === 1 ? `Delete “${list[0].name}”?` : `Delete ${list.length} files?`,
      body: (
        <>
          {used.length > 0 && (
            <span className="mb-2 block rounded-lg bg-amber-50 p-2 text-amber-800">
              <b>{used.length === 1 ? "This file is" : `${used.length} of these files are`} used in:</b> {[...new Set(used.flatMap((f) => f.usedBy))].slice(0, 6).join(", ")}. Those graphics would show an empty spot.
            </span>
          )}
          The files move to the <b>Gallery trash</b>, where you can restore them at any time.
        </>
      ),
      confirmLabel: "Move to trash",
      danger: true,
    });
    if (!ok) return;
    await fetchJson("/api/gallery", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, paths: list.map((f) => f.path), confirm: "yes" }) });
    setPicked(new Set());
    setPreview(null);
    await load();
    toast(`Moved ${list.length} file${list.length === 1 ? "" : "s"} to the Gallery trash`);
  }

  async function patch(body: object) {
    return fetchJson<{ path?: string; folder?: string }>("/api/gallery", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, ...body }) });
  }

  async function removeFolder(path: string) {
    const ok = await confirm({ title: `Remove the empty folder “${path.split("/").pop()}”?`, confirmLabel: "Remove folder" });
    if (!ok) return;
    try {
      await patch({ action: "rmdir", folder: path });
      if (folder === path) setFolder(path.split("/").slice(0, -1).join("/"));
      await load();
    } catch (e) {
      toast((e as Error).message.replace(/^\d+ /, "").replace(/^\{"error":"|"\}$/g, ""), "err");
    }
  }

  async function openTrash() {
    setTrash((await fetchJson<{ trash: TrashEntry[] }>("/api/gallery?trash=1")).trash);
  }
  async function trashAction(e: TrashEntry, action: "restore" | "purge") {
    if (action === "purge") {
      const ok = await confirm({ title: `Delete “${e.path.split("/").pop()}” forever?`, body: <>This can&apos;t be undone.</>, confirmLabel: "Delete forever", danger: true, typeToConfirm: "DELETE" });
      if (!ok) return;
    }
    try {
      await fetchJson(`/api/gallery/trash/${e.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, confirm: action === "purge" ? "DELETE" : undefined }) });
      toast(action === "restore" ? `Restored to ${e.root === "assets" ? "assets" : "reference-designs"}/${e.path}` : "Deleted forever");
      await openTrash();
      if (e.root === root) await load();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }

  const crumbs = folder ? folder.split("/") : [];

  return (
    <div
      className="flex min-h-screen"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files") && !trash) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!trash) upload(e.dataTransfer.files);
      }}
    >
      {/* ---------- folders ---------- */}
      <SidePanel icon={ImageIcon} title="Gallery">
        <div className="mb-4 flex flex-col gap-1">
          {ROOTS.map((r) => (
            <SideItem
              key={r.id}
              on={root === r.id && !trash}
              onClick={() => {
                setTrash(null);
                if (r.id === root) return;
                setData(null);
                setFolder("");
                setPicked(new Set());
                setRoot(r.id);
              }}
            >
              <span className="block text-sm font-medium">{r.label}</span>
              <span className={`block text-[11px] ${root === r.id && !trash ? "text-white/60" : "text-slate-400"}`}>{r.hint}</span>
            </SideItem>
          ))}
        </div>
        {!trash && data && (
          <>
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Folders</h2>
              <button onClick={() => setDialog({ kind: "mkdir" })} title="New folder" className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-brand"><FolderPlus size={15} /></button>
            </div>
            <ul className="mb-4 max-h-[50vh] overflow-y-auto text-sm">
              {data.folders.map((f) => {
                const depth = f.path ? f.path.split("/").length : 0;
                const on = folder === f.path && !query;
                return (
                  <li key={f.path} className="group flex items-center">
                    <button
                      onClick={() => {
                        setQuery("");
                        setFolder(f.path);
                        setPicked(new Set());
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-2 py-1 text-left ${on ? "bg-blue-50 font-semibold text-navy" : "text-slate-700 hover:bg-slate-50"}`}
                      style={{ paddingLeft: 8 + depth * 12 }}
                    >
                      {on ? <FolderOpen size={14} className="shrink-0 text-brand" /> : <Folder size={14} className="shrink-0 text-slate-400" />}
                      <span className="truncate">{f.path ? f.path.split("/").pop() : root === "assets" ? "assets" : "reference-designs"}</span>
                      <span className="ml-auto text-[11px] text-slate-400">{f.count}</span>
                    </button>
                    {f.path && f.count === 0 && (
                      <button onClick={() => removeFolder(f.path)} title="Remove empty folder" className="rounded p-1 text-slate-300 opacity-0 hover:text-red-600 group-hover:opacity-100"><X size={12} /></button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <button onClick={openTrash} className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm ${trash ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          <Trash2 size={15} /> Gallery trash
        </button>
      </SidePanel>

      {/* ---------- main ---------- */}
      <section className="relative min-w-0 flex-1 p-8">
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-blue-50/90 text-center text-brand">
            <div>
              <Upload className="mx-auto mb-2" size={32} />
              <p className="text-lg font-semibold">Drop to add to {root === "assets" ? "assets" : "reference-designs"}/{folder}</p>
              <p className="text-sm text-slate-500">Images and PDFs</p>
            </div>
          </div>
        )}

        {trash ? (
          <>
            <header className="mb-6 flex items-center gap-3">
              <Button onClick={() => setTrash(null)}><ArrowLeft size={15} /> Back</Button>
              <div>
                <h2 className="text-xl font-bold text-navy">Gallery trash</h2>
                <p className="text-sm text-slate-500">Deleted files stay here until you restore them or delete them forever. Nothing is removed automatically.</p>
              </div>
            </header>
            {trash.length === 0 ? (
              <p className="rounded-xl border-2 border-dashed border-slate-200 p-10 text-center text-slate-400">The trash is empty.</p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
                {trash.map((e) => (
                  <figure key={e.id} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
                    <div className="grid aspect-square place-items-center bg-slate-100">
                      {/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(e.path) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/gallery/trash/${e.id}`} alt="" loading="lazy" className="h-full w-full object-contain opacity-70 grayscale" />
                      ) : (
                        <FileText size={40} className="text-red-400" />
                      )}
                    </div>
                    <figcaption className="p-3 text-xs">
                      <p className="truncate font-semibold text-navy" title={e.path}>{e.path.split("/").pop()}</p>
                      <p className="truncate text-slate-500">{e.root === "assets" ? "assets" : "reference-designs"}/{e.path.split("/").slice(0, -1).join("/")}</p>
                      <p className="text-slate-400">Deleted {fmtDate(e.deletedAt)} · {fmtSize(e.size)}</p>
                      <div className="mt-2 flex gap-1.5">
                        <Button size="sm" variant="primary" className="flex-1" onClick={() => trashAction(e, "restore")}><RotateCcw size={13} /> Restore</Button>
                        <Button size="sm" variant="danger" onClick={() => trashAction(e, "purge")} title="Delete forever"><Trash2 size={13} /></Button>
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <header className="mb-5 flex flex-wrap items-center gap-3">
              <div className="mr-auto min-w-0">
                <div className="flex flex-wrap items-center gap-1 text-sm text-slate-500">
                  <button onClick={() => setFolder("")} className="hover:text-brand">{root === "assets" ? "assets" : "reference-designs"}</button>
                  {crumbs.map((c, i) => (
                    <span key={i} className="flex items-center gap-1">
                      /<button onClick={() => setFolder(crumbs.slice(0, i + 1).join("/"))} className={i === crumbs.length - 1 ? "font-semibold text-navy" : "hover:text-brand"}>{c}</button>
                    </span>
                  ))}
                </div>
                <h2 className="text-xl font-bold text-navy">{query ? `Search: “${query}”` : folder ? folder.split("/").pop() : ROOTS.find((r) => r.id === root)!.label}</h2>
              </div>
              <label className="relative">
                <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search all files…" className="w-56 rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm focus:border-brand focus:outline-none" />
              </label>
              <Button onClick={() => setDialog({ kind: "mkdir" })}><FolderPlus size={15} /> New folder</Button>
              <input ref={input} type="file" multiple accept="image/*,.svg,.pdf" hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
              <Button variant="accent" onClick={() => input.current?.click()} disabled={busy === "upload"}><Upload size={15} /> {busy === "upload" ? "Uploading…" : "Upload"}</Button>
            </header>

            {pickedFiles.length > 0 && (
              <div className="sticky top-2 z-20 mb-4 flex items-center gap-2 rounded-xl bg-navy px-4 py-2 text-sm text-white shadow-lg">
                <b>{pickedFiles.length} selected</b>
                <button onClick={() => setPicked(new Set())} className="text-white/70 hover:text-white">Clear</button>
                <span className="ml-auto flex gap-2">
                  <button onClick={() => setDialog({ kind: "move", files: pickedFiles })} className="flex items-center gap-1 rounded-md bg-white/10 px-3 py-1 hover:bg-white/20"><FolderInput size={14} /> Move</button>
                  <button onClick={() => remove(pickedFiles)} className="flex items-center gap-1 rounded-md bg-red-500 px-3 py-1 hover:bg-red-600"><Trash2 size={14} /> Delete</button>
                </span>
              </div>
            )}

            {!data ? (
              <p className="text-slate-500">Loading…</p>
            ) : (
              <>
                {subfolders.length > 0 && (
                  <div className="mb-5 flex flex-wrap gap-2">
                    {subfolders.map((f) => (
                      <button key={f.path} onClick={() => setFolder(f.path)} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-slate-200 hover:ring-brand">
                        <Folder size={16} className="text-amber-500" /> {f.path.split("/").pop()} <span className="text-xs text-slate-400">{f.count}</span>
                      </button>
                    ))}
                  </div>
                )}
                {files.length === 0 && subfolders.length > 0 && !query ? (
                  <p className="text-sm text-slate-500">Open a folder above to see its files, or drop files here to add them to this folder.</p>
                ) : files.length === 0 ? (
                  <button onClick={() => input.current?.click()} className="grid w-full place-items-center rounded-2xl border-2 border-dashed border-slate-300 p-12 text-center text-slate-400 hover:border-brand hover:text-brand">
                    <span>
                      <Upload className="mx-auto mb-2" size={28} />
                      {query ? "No files match your search." : "No files here yet. Click or drop images / PDFs to add them."}
                    </span>
                  </button>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
                    {files.map((f) => {
                      const on = picked.has(f.path);
                      return (
                        <figure key={f.path} className={`group relative overflow-hidden rounded-xl bg-white shadow-sm ring-2 transition ${on ? "ring-brand" : "ring-transparent hover:ring-slate-300"}`}>
                          <button
                            onClick={() => {
                              setDims("");
                              setPreview(f);
                            }}
                            className="block aspect-square w-full bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px]"
                          >
                            {f.kind === "image" ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={urlOf(root, f.path)} alt={f.name} loading="lazy" className="h-full w-full object-contain" />
                            ) : (
                              <span className="grid h-full place-items-center"><FileText size={44} className="text-red-500" /></span>
                            )}
                          </button>
                          <button
                            onClick={() => setPicked((s) => { const n = new Set(s); if (n.has(f.path)) n.delete(f.path); else n.add(f.path); return n; })}
                            title="Select"
                            className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-md border-2 ${on ? "border-brand bg-brand text-white" : "border-white/90 bg-black/20 text-transparent opacity-0 group-hover:opacity-100"}`}
                          >
                            <Check size={14} />
                          </button>
                          {f.usedBy.length > 0 && (
                            <span title={`Used in: ${f.usedBy.join(", ")}`} className="absolute right-2 top-2 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              In use · {f.usedBy.length}
                            </span>
                          )}
                          <figcaption className="p-2.5 text-xs">
                            <p className="truncate font-medium text-navy" title={f.name}>{f.name}</p>
                            <p className="flex justify-between text-slate-400">
                              <span className="truncate">{query ? f.folder || "/" : fmtDate(f.mtime)}</span>
                              <span>{fmtSize(f.size)}</span>
                            </p>
                          </figcaption>
                        </figure>
                      );
                    })}
                  </div>
                )}
                <p className="mt-6 text-xs text-slate-400">
                  Tip: drop files anywhere on this page to add them to the open folder. New photos appear in the canvas editor&apos;s image picker straight away.
                </p>
              </>
            )}
          </>
        )}
      </section>

      {/* ---------- preview ---------- */}
      {preview && (
        <div className="fixed inset-0 z-50 flex bg-slate-900/60" onClick={() => setPreview(null)}>
          <div className="m-auto flex max-h-[90vh] w-full max-w-5xl overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="grid min-h-[50vh] flex-1 place-items-center bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:20px_20px] p-4">
              {preview.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={urlOf(root, preview.path)} alt={preview.name} onLoad={(e) => setDims(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}px`)} className="max-h-[80vh] max-w-full object-contain" />
              ) : (
                <iframe src={urlOf(root, preview.path)} title={preview.name} className="h-[80vh] w-full rounded bg-white" />
              )}
            </div>
            <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto p-5 text-sm">
              <div className="flex items-start justify-between gap-2">
                <h3 className="break-all font-semibold text-navy">{preview.name}</h3>
                <button onClick={() => setPreview(null)} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-slate-400">Folder</dt><dd className="break-all">{preview.folder || "(top)"}</dd>
                <dt className="text-slate-400">Size</dt><dd>{fmtSize(preview.size)}{dims && ` · ${dims}`}</dd>
                <dt className="text-slate-400">Added</dt><dd>{fmtDate(preview.mtime)}</dd>
                <dt className="text-slate-400">Path</dt><dd className="break-all font-mono">{preview.path}</dd>
              </dl>
              {root === "assets" && (
                <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
                  <b className="mb-1 block text-slate-600">{preview.usedBy.length ? `Used in ${preview.usedBy.length} place${preview.usedBy.length === 1 ? "" : "s"}` : "Not used in any post or template yet"}</b>
                  {preview.usedBy.length > 0 && <ul className="list-disc pl-4 text-slate-500">{preview.usedBy.slice(0, 10).map((u) => <li key={u}>{u}</li>)}</ul>}
                </div>
              )}
              <div className="mt-auto flex flex-col gap-2">
                <Button onClick={() => { navigator.clipboard.writeText(preview.path); toast("Path copied"); }}><Copy size={14} /> Copy path</Button>
                <div className="grid grid-cols-2 gap-2">
                  <a href={urlOf(root, preview.path)} target="_blank" rel="noreferrer"><Button className="w-full"><ExternalLink size={14} /> Open</Button></a>
                  <a href={urlOf(root, preview.path)} download={preview.name}><Button className="w-full"><Download size={14} /> Download</Button></a>
                  <Button onClick={() => setDialog({ kind: "rename", file: preview })}><Pencil size={14} /> Rename</Button>
                  <Button onClick={() => setDialog({ kind: "move", files: [preview] })}><FolderInput size={14} /> Move</Button>
                </div>
                <Button variant="danger" onClick={() => remove([preview])}><Trash2 size={14} /> Delete</Button>
              </div>
            </aside>
          </div>
        </div>
      )}

      {dialog && data && (
        <FileDialog
          dialog={dialog}
          folders={data.folders.map((f) => f.path)}
          current={folder}
          root={root}
          onClose={() => setDialog(null)}
          onDone={async (msg, newFolder) => {
            setDialog(null);
            setPicked(new Set());
            setPreview(null);
            await load();
            if (newFolder !== undefined) setFolder(newFolder);
            toast(msg);
          }}
          onError={(m) => toast(m, "err")}
          patch={patch}
        />
      )}
    </div>
  );
}

/** New folder / rename / move dialog. */
function FileDialog({
  dialog,
  folders,
  current,
  root,
  onClose,
  onDone,
  onError,
  patch,
}: {
  dialog: { kind: "mkdir" } | { kind: "move"; files: GFile[] } | { kind: "rename"; file: GFile };
  folders: string[];
  current: string;
  root: Root;
  onClose: () => void;
  onDone: (msg: string, folder?: string) => void;
  onError: (msg: string) => void;
  patch: (b: object) => Promise<{ path?: string; folder?: string }>;
}) {
  const [name, setName] = useState(dialog.kind === "rename" ? dialog.file.name.replace(/\.[^.]+$/, "") : "");
  const [target, setTarget] = useState(dialog.kind === "move" ? dialog.files[0].folder : current);
  const [saving, setSaving] = useState(false);
  const top = root === "assets" ? "assets" : "reference-designs";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (dialog.kind === "mkdir") {
        const r = await patch({ action: "mkdir", folder: current ? `${current}/${name}` : name });
        onDone(`Folder created: ${top}/${r.folder}`, r.folder);
      } else if (dialog.kind === "rename") {
        await patch({ action: "move", from: dialog.file.path, toFolder: dialog.file.folder, name });
        onDone("Renamed. Posts that used the old name need the image picked again.");
      } else {
        for (const f of dialog.files) await patch({ action: "move", from: f.path, toFolder: target });
        onDone(`Moved ${dialog.files.length} file${dialog.files.length === 1 ? "" : "s"} to ${top}/${target}`);
      }
    } catch (err) {
      onError((err as Error).message.replace(/^\d+ /, ""));
      setSaving(false);
    }
  }

  const usedCount = dialog.kind === "rename" ? dialog.file.usedBy.length : dialog.kind === "move" ? dialog.files.filter((f) => f.usedBy.length).length : 0;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/40 p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-bold text-navy">{dialog.kind === "mkdir" ? "New folder" : dialog.kind === "rename" ? "Rename file" : `Move ${dialog.files.length} file${dialog.files.length === 1 ? "" : "s"}`}</h2>
        {dialog.kind === "move" ? (
          <label className="mt-4 block text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">To folder</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2">
              {folders.map((f) => <option key={f} value={f}>{top}/{f}</option>)}
            </select>
          </label>
        ) : (
          <label className="mt-4 block text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{dialog.kind === "mkdir" ? `Name (inside ${top}/${current})` : "New name"}</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={dialog.kind === "mkdir" ? "e.g. workshops" : ""} className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none" />
            {root === "assets" && <span className="mt-1 block text-xs text-slate-400">Saved in lowercase-with-hyphens so the AI can use it reliably.</span>}
          </label>
        )}
        {usedCount > 0 && (
          <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
            {usedCount === 1 && dialog.kind === "rename" ? "This file is" : `${usedCount} file${usedCount === 1 ? " is" : "s are"}`} used in posts or templates. They keep pointing to the old location, so pick the image again in those posts afterwards.
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={saving || (dialog.kind !== "move" && !name.trim())}>{saving ? "Saving…" : dialog.kind === "mkdir" ? "Create" : dialog.kind === "rename" ? "Rename" : "Move"}</Button>
        </div>
      </form>
    </div>
  );
}
