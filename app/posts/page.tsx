"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, Copy, DatabaseBackup, Download, ExternalLink, FolderDown, LayoutGrid, Loader2, Pencil, RotateCcw, Search, Sparkles, Star, Trash2, X } from "lucide-react";
import { Button, PageHeader, Segmented, SelectionBar, Tabs, useConfirm, useToast } from "@/components/ui";
import { exportBackup } from "@/components/Backup";
import { PushToLive } from "@/components/PushToLive";
import { fetchJson, kindOf, pageOf, type Category, type PostKind, type Settings, type TemplateMeta } from "@/lib/client";
import BulkDownload from "@/components/BulkDownload";
import { fmtTokens } from "@/components/Usage";
import EditableTitle from "@/components/EditableTitle";
import TemplateGrid from "@/components/TemplateGrid";

type Summary = {
  id: string;
  title: string;
  category: string;
  firstPrompt: string;
  sizeId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  mode?: "brand" | "creative";
  kind?: PostKind;
  templateId?: string;
  messageCount: number;
  tokens?: number;
  favorite?: boolean;
  caption?: string;
  empty?: "pending" | "failed";
};

export default function PostsPage() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [view, setView] = useState<"all" | "templates" | "trash">("all");
  const [items, setItems] = useState<Summary[] | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [templates, setTemplates] = useState<TemplateMeta[] | null>(null);
  const [tplCategory, setTplCategory] = useState("");
  const [editingCats, setEditingCats] = useState(false);
  const [q, setQ] = useState("");
  const [type, setType] = useState<"" | PostKind>("");
  const [sort, setSort] = useState<"updated" | "created" | "title">("updated");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<Settings | null>(null);
  const [starred, setStarred] = useState(false);
  const [thumbVariation, setThumbVariation] = useState("light");
  const [downloading, setDownloading] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const lastClicked = useRef<string | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "templates" || t === "trash") setView(t);
  }, []);

  const load = useCallback(async () => {
    const r = await fetchJson<{ designs: Summary[]; trashCount: number }>(`/api/designs${view === "trash" ? "?trash=1" : ""}`);
    setItems(r.designs);
    setTrashCount(r.trashCount);
  }, [view]);

  useEffect(() => {
    setItems(null);
    setSelected(new Set());
    load();
  }, [load]);
  useEffect(() => {
    fetchJson<{ templates: TemplateMeta[]; categories: Category[]; settings: Settings }>("/api/templates").then((r) => {
      setTemplates(r.templates);
      setCategories(r.categories);
      setSettings(r.settings);
    });
  }, []);

  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? (id || "Uncategorised");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (items ?? []).filter(
      (d) => (!type || kindOf(d) === type) && (!starred || d.favorite) && (!needle || `${d.title} ${d.firstPrompt} ${d.caption ?? ""}`.toLowerCase().includes(needle)),
    );
    return [...list].sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title) : (sort === "created" ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt))));
  }, [items, q, type, sort, starred]);

  async function saveCategories(list: Category[]) {
    try {
      setCategories(await fetchJson<Category[]>("/api/categories", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(list) }));
    } catch (e) {
      toast(`Couldn't save categories: ${(e as Error).message}`, "err");
    }
  }
  const tplCounts = useMemo(() => {
    const c: Record<string, number> = {};
    templates?.forEach((t) => (c[t.category] = (c[t.category] ?? 0) + 1));
    return c;
  }, [templates]);

  const shownTemplates = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (templates ?? []).filter((t) => (!tplCategory || t.category === tplCategory) && (!needle || `${t.name} ${catName(t.category)}`.toLowerCase().includes(needle)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templates, q, tplCategory, categories]);

  /** Click toggles one post; shift-click selects every post between it and the last one clicked. */
  function toggle(id: string, range: boolean) {
    const ids = shown.map((d) => d.id);
    const from = lastClicked.current ? ids.indexOf(lastClicked.current) : -1;
    const to = ids.indexOf(id);
    setSelected((s) => {
      const next = new Set(s);
      if (range && from >= 0 && to >= 0) ids.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x));
      else if (!next.delete(id)) next.add(id);
      return next;
    });
    lastClicked.current = id;
  }

  // "/" searches, Esc clears the selection, Ctrl/⌘+A selects every post shown (not while typing or in a dialog)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (downloading || el.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog]")) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "Escape") setSelected(new Set());
      else if (view !== "templates" && e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSelected(new Set(shown.map((d) => d.id)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, downloading, view]);

  const groups = useMemo(() => {
    if (sort === "title") return [["", shown]] as [string, Summary[]][];
    const key = (d: Summary) => dayGroup(sort === "created" ? d.createdAt : d.updatedAt);
    const map = new Map<string, Summary[]>();
    shown.forEach((d) => map.set(key(d), [...(map.get(key(d)) ?? []), d]));
    return [...map.entries()];
  }, [shown, sort]);

  async function remove(d: Summary) {
    const ok = await confirm({
      title: `Delete “${d.title}”?`,
      body: <>It moves to the <b>Trash</b>, where you can restore it at any time. Nothing is ever deleted automatically.</>,
      confirmLabel: "Move to Trash",
      danger: true,
    });
    if (!ok) return;
    await fetchJson(`/api/designs/${d.id}?confirm=yes`, { method: "DELETE" });
    toast(`“${d.title}” moved to Trash`);
    load();
  }

  async function purge(d: Summary) {
    const ok = await confirm({
      title: `Permanently delete “${d.title}”?`,
      body: "This removes the post, its chat and all its versions from this computer. It can't be undone.",
      confirmLabel: "Delete forever",
      danger: true,
      typeToConfirm: "DELETE",
    });
    if (!ok) return;
    await fetchJson(`/api/designs/${d.id}/purge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
    toast("Permanently deleted");
    load();
  }

  /** Act on every selected post: move to Trash, restore, or delete forever (both after confirming where it matters). */
  async function bulk(action: "trash" | "restore" | "purge") {
    const ids = [...selected];
    const n = ids.length === 1 ? "1 post" : `${ids.length} posts`;
    if (action !== "restore") {
      const ok = await confirm(
        action === "trash"
          ? { title: `Move ${n} to the Trash?`, body: <>They can be restored from the <b>Trash</b> at any time.</>, confirmLabel: "Move to Trash", danger: true }
          : {
              title: `Permanently delete ${n}?`,
              body: "This removes them, their chats, versions and thumbnails for everyone using this app. It can't be undone.",
              confirmLabel: "Delete forever",
              danger: true,
              typeToConfirm: "DELETE",
            },
      );
      if (!ok) return;
    }
    setBusy("bulk");
    try {
      const confirmWord = action === "trash" ? "yes" : action === "purge" ? "DELETE" : undefined;
      await fetchJson("/api/designs/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ids, confirm: confirmWord }) });
      toast(action === "trash" ? `${n} moved to Trash` : action === "restore" ? `${n} restored` : `${n} permanently deleted`);
      setSelected(new Set());
      load();
    } catch (e) {
      toast(`Couldn't finish: ${(e as Error).message}`, "err");
      load();
    } finally {
      setBusy("");
    }
  }

  async function rename(d: Summary, title: string) {
    try {
      await fetchJson(`/api/designs/${d.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
      setItems((cur) => cur?.map((x) => (x.id === d.id ? { ...x, title } : x)) ?? cur);
      toast("Renamed");
    } catch (e) {
      toast(`Couldn't rename: ${(e as Error).message}`, "err");
    }
  }

  async function restore(d: Summary) {
    await fetchJson(`/api/designs/${d.id}/restore`, { method: "POST" });
    toast(`“${d.title}” restored`);
    load();
  }

  async function duplicate(d: Summary) {
    const c = await fetchJson<Summary>(`/api/designs/${d.id}/duplicate`, { method: "POST" });
    toast("Duplicated");
    router.push(`${pageOf(kindOf(c))}?d=${c.id}`);
  }

  async function zip(d: Summary) {
    setBusy(d.id);
    try {
      await downloadUrl(`/api/designs/${d.id}/zip`, `${d.title}.zip`);
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="min-h-screen">
      <PageHeader
        icon={LayoutGrid}
        title="Posts"
        description="Everything you've created. Select posts to download them, push them to live or tidy up."
        actions={(
          <>
            <Button
              onClick={() => exportBackup().then(() => toast("Backup downloaded"), (e) => toast(`Backup failed: ${(e as Error).message}`, "err"))}
              title="Download everything (posts, brands, settings, media) as one backup .zip. Import it in Settings → Backup & restore."
            >
              <DatabaseBackup size={16} /> Backup everything
            </Button>
            <PushToLive label="Push all changes to live" />
            <Link href="/generate"><Button variant="accent"><Sparkles size={16} /> New post</Button></Link>
          </>
        )}
      >
        <Tabs
          value={view}
          onChange={setView}
          options={[
            { id: "all", label: "All posts", count: view === "all" && items ? items.length : undefined },
            { id: "templates", label: "Templates", count: templates?.length },
            { id: "trash", label: "Trash", count: trashCount || undefined },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <label className="relative">
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={view === "templates" ? "Search templates" : "Search title, prompt, caption"} title={view === "templates" ? "Search template names (press /)" : "Search title, prompt or caption (press /)"} className="field w-64 pl-8 pr-8 focus:w-72" />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-medium text-slate-400">/</kbd>
          </label>
          {view === "templates" ? (
            <select value={tplCategory} onChange={(e) => setTplCategory(e.target.value)} className="field py-1.5" title="Category">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({tplCounts[c.id] ?? 0})</option>)}
            </select>
          ) : (
            <Segmented value={type || "any"} onChange={(v) => setType(v === "any" ? "" : v)} title="Type of post" options={[["any", "All"], ["social", "Social"], ["blog", "Blog"]]} />
          )}
          {settings && settings.variations.length > 1 && (
            <Segmented value={thumbVariation} onChange={setThumbVariation} title="Preview thumbnails in this variation" options={settings.variations.map((v) => [v, <span key={v} className="capitalize">{v}</span>])} />
          )}
          {view !== "templates" && <>
          <button
            onClick={() => setStarred((v) => !v)}
            aria-pressed={starred}
            title="Show only starred posts"
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ring-1 transition ${starred ? "bg-amber-50 text-amber-700 ring-amber-300" : "bg-white/85 text-slate-600 ring-slate-300 hover:ring-amber-300"}`}
          >
            <Star size={14} className={`transition ${starred ? "scale-110 fill-amber-400 text-amber-500" : ""}`} /> Starred
          </button>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="field py-1.5" title="Sort">
            <option value="updated">Last edited</option>
            <option value="created">Date created</option>
            <option value="title">Title A–Z</option>
          </select>
          </>}
          {view === "templates" && (
            <Button onClick={() => setEditingCats((v) => !v)} aria-pressed={editingCats} title="Rename, add or delete template categories">
              {editingCats ? <><X size={14} /> Done</> : <><Pencil size={14} /> Edit categories</>}
            </Button>
          )}
        </div>
      </PageHeader>

      {view === "templates" ? (
        <div className="p-8">
          {editingCats && (
            <div className="mb-6 flex animate-rise flex-wrap items-center gap-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
              {categories.map((c, i) => (
                <div key={c.id} className="flex items-center rounded-lg ring-1 ring-slate-300">
                  <input
                    defaultValue={c.name}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== c.name) {
                        const next = [...categories];
                        next[i] = { ...c, name: e.target.value };
                        saveCategories(next);
                      }
                    }}
                    className="w-36 rounded-l-lg bg-transparent px-2 py-1 text-sm focus:outline-none"
                  />
                  <button
                    title={tplCounts[c.id] ? "Move its templates to another category first" : "Delete category"}
                    disabled={!!tplCounts[c.id]}
                    onClick={() => {
                      if (tplCategory === c.id) setTplCategory("");
                      saveCategories(categories.filter((x) => x.id !== c.id));
                    }}
                    className="px-2 text-slate-400 hover:text-red-600 disabled:opacity-30"
                  >
                    ×
                  </button>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.currentTarget.elements.namedItem("name") as HTMLInputElement;
                  if (input.value.trim()) saveCategories([...categories, { id: "", name: input.value }]);
                  input.value = "";
                }}
                className="flex gap-1"
              >
                <input name="name" placeholder="New category" className="field w-40 px-2 py-1" />
                <button className="rounded-lg bg-navy px-2.5 text-sm text-white transition hover:bg-brand">Add</button>
              </form>
            </div>
          )}
          {!templates || !settings ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-square animate-shimmer rounded-xl bg-gradient-to-r from-slate-200/60 via-white/80 to-slate-200/60 bg-[length:200%_100%]" />)}</div>
          ) : shownTemplates.length ? (
            <TemplateGrid templates={shownTemplates} categories={categories} settings={settings} variation={thumbVariation} animKey={tplCategory} />
          ) : (
            <div className="grid animate-rise place-items-center rounded-2xl border-2 border-dashed border-slate-300 bg-white/50 py-20 text-center text-slate-500">
              {templates.length ? "No templates match your filters." : "No templates yet. Use Save as template on any post to add one."}
            </div>
          )}
        </div>
      ) : (
      <div className={`p-8 ${selected.size ? "pb-28" : ""}`}>
        {!items && <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-[4/5] animate-shimmer rounded-2xl bg-gradient-to-r from-slate-200/60 via-white/80 to-slate-200/60 bg-[length:200%_100%]" />)}</div>}
        {items && !shown.length && (
          <div className="grid animate-rise place-items-center rounded-2xl border-2 border-dashed border-slate-300 bg-white/50 py-20 text-center text-slate-500">
            {view === "trash" ? <><Archive className="mb-2" /> Trash is empty.</> : items.length ? "No posts match your filters." : <>No posts yet. <Link href="/generate" className="text-brand underline">Create your first one</Link>.</>}
          </div>
        )}
        {view === "trash" && !!shown.length && (
          <p className="mb-6 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">Posts in the Trash stay here until you restore them or delete them forever. Nothing is removed automatically.</p>
        )}

        {groups.map(([label, list]) => (
          <section key={label} className="mb-10">
            {label && <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</h2>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-6">
              {list.map((d, i) => (
                <article
                  key={d.id}
                  style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                  className={`group relative flex animate-rise flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-navy/10 ${selected.has(d.id) ? "ring-2 ring-brand shadow-lg shadow-brand/15" : "ring-slate-200 hover:ring-brand/40"}`}
                >
                  <label
                    title="Select (to download, push to live or move to Trash). Shift-click selects a range."
                    className={`absolute left-3 top-3 z-10 grid h-7 w-7 cursor-pointer place-items-center rounded-md bg-white/90 shadow ring-1 ring-slate-300 transition ${selected.has(d.id) || selected.size ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
                  >
                    <input type="checkbox" checked={selected.has(d.id)} onClick={(e) => toggle(d.id, e.shiftKey)} onChange={() => {}} className="h-4 w-4 accent-[var(--color-brand)]" />
                  </label>
                  <button onClick={() => view === "all" && router.push(`${pageOf(kindOf(d))}?d=${d.id}`)} className="relative block aspect-square overflow-hidden bg-slate-100" disabled={view === "trash"}>
                    {d.empty ? (
                      <span className="grid h-full place-items-center p-6 text-center text-sm text-slate-500">
                        {d.empty === "pending" ? <span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> The AI is designing this post…</span> : <span>No design yet: the AI couldn&apos;t finish. Open the post to send the message again.</span>}
                      </span>
                    ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={`/api/designs/${d.id}/thumb?variation=${thumbVariation}&v=${encodeURIComponent(d.updatedAt)}`} alt={d.title} loading="lazy" decoding="async" className={`h-full w-full object-contain transition duration-500 group-hover:scale-[1.04] ${view === "trash" ? "opacity-60 grayscale" : ""}`} />
                    )}
                    {view === "all" && (
                      <span className="absolute inset-0 grid place-items-center bg-navy/0 text-sm font-semibold text-white opacity-0 transition group-hover:bg-navy/45 group-hover:opacity-100">
                        <span className="flex items-center gap-1.5"><ExternalLink size={16} /> Open</span>
                      </span>
                    )}
                  </button>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      {kindOf(d) === "blog" && <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-accent">Blog</span>}
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-brand">{catName(d.category)}</span>
                      {d.templateId && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Template</span>}
                    </div>
                    <h3 className="flex min-w-0 items-center font-semibold leading-snug text-navy">
                      {d.favorite && <span title="Favourite: used as an example for every AI" className="mr-1 text-amber-500">★</span>}
                      {view === "all" ? <EditableTitle value={d.title} onSave={(t) => rename(d, t)} className="-ml-1 px-1" inputClassName="text-sm font-semibold text-navy" /> : <span className="line-clamp-2">{d.title}</span>}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500" title={d.firstPrompt}>“{d.firstPrompt}”</p>
                    <p className="mt-2 text-[11px] text-slate-400">
                      {view === "trash" && d.deletedAt ? <>Deleted {fmt(d.deletedAt)}</> : <>Created {fmt(d.createdAt)}{d.updatedAt !== d.createdAt && <> · edited {fmt(d.updatedAt)}</>}</>}
                      {!!d.tokens && <> · {fmtTokens(d.tokens)} tokens</>}
                    </p>
                    <div className="mt-auto flex gap-1.5 pt-3">
                      {view === "all" ? (
                        <>
                          <Link href={`${pageOf(kindOf(d))}?d=${d.id}`} className="flex-1"><Button variant="primary" size="sm" className="w-full">Open</Button></Link>
                          <Button size="sm" onClick={() => duplicate(d)} title="Duplicate"><Copy size={14} /></Button>
                          <Button size="sm" onClick={() => zip(d)} disabled={busy === d.id} title="Download every variation as ZIP"><Download size={14} /></Button>
                          <PushToLive ids={[d.id]} label="" size="sm" />
                          <Button size="sm" variant="danger" onClick={() => remove(d)} title="Delete"><Trash2 size={14} /></Button>
                        </>
                      ) : (
                        <>
                          <Button variant="primary" size="sm" className="flex-1" onClick={() => restore(d)}><RotateCcw size={14} /> Restore</Button>
                          <Button size="sm" variant="danger" onClick={() => purge(d)}><Trash2 size={14} /> Delete forever</Button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
      )}
      <SelectionBar count={selected.size} noun="post" onClear={() => setSelected(new Set())}>
        {selected.size < shown.length && <Button variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={() => setSelected(new Set(shown.map((d) => d.id)))}>Select all {shown.length}</Button>}
        {view === "all" ? (
          <>
            <PushToLive ids={[...selected]} label="Push to live" onDone={() => setSelected(new Set())} />
            <Button variant="danger" onClick={() => bulk("trash")} disabled={busy === "bulk"}><Trash2 size={16} /> Move to Trash</Button>
            <Button variant="accent" onClick={() => setDownloading(true)} disabled={!settings} title="Choose variations, sizes and format, then download one ZIP">
              <FolderDown size={16} /> Download
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => bulk("restore")} disabled={busy === "bulk"}><RotateCcw size={16} /> Restore</Button>
            <Button variant="danger" onClick={() => bulk("purge")} disabled={busy === "bulk"}><Trash2 size={16} /> Delete forever</Button>
          </>
        )}
      </SelectionBar>
      {downloading && settings && (
        <BulkDownload posts={(items ?? []).filter((d) => selected.has(d.id))} settings={settings} toast={toast} onClose={() => setDownloading(false)} />
      )}
    </div>
  );
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function dayGroup(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "This week";
  return d.toLocaleString(undefined, { month: "long", year: "numeric" });
}

async function downloadUrl(url: string, fallback: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(await res.text());
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallback;
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
