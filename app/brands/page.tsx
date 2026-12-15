"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Download, FileUp, Loader2, Palette, Plus, Trash2, Upload } from "lucide-react";
import { fetchJson, type RenderSpec } from "@/lib/client";
import { Button, PageLoading, SideItem, SidePanel, Tabs, useConfirm, useToast } from "@/components/ui";
import Preview from "@/components/Preview";

type Social = { icon: string; label: string; handle: string };
type Logos = Partial<Record<"main" | "white" | "stacked" | "stackedWhite" | "mark" | "markWhite", string>>;
type Font = { family: string; file: string; weights: number[] };
type Brand = {
  id: string;
  name: string;
  logo: Logos;
  info: { socials: Social[] } & Record<string, unknown>;
  colors: Record<string, { hex: string; label: string }>;
  fonts: Record<string, Font>;
  rules: string[];
};
type Summary = Pick<Brand, "id" | "name" | "logo" | "colors">;
type Full = { brand: Brand; guidelines: string; defaultGuidelines: string; history: string[]; fonts: Font[] };
type Draft = { brand: Brand; guidelines: string };

const TABS = [
  { id: "identity", label: "Name & logo" },
  { id: "colors", label: "Colours" },
  { id: "fonts", label: "Fonts" },
  { id: "details", label: "Details" },
  { id: "guidelines", label: "Brand instructions" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const CORE = ["primary", "secondary", "accent", "dark", "light", "text", "muted", "white"];
const FONT_ROLES: [string, string][] = [
  ["heading", "Headings and logo text"],
  ["display", "Big marketing headlines"],
  ["condensed", "Short caps labels"],
  ["body", "Body copy and captions"],
];
const LOGO_SLOTS: { key: keyof Logos; label: string; hint: string; dark?: boolean }[] = [
  { key: "main", label: "Logo", hint: "Wide logo for light backgrounds. Used everywhere." },
  { key: "white", label: "Logo (white)", hint: "Optional. Empty = the logo turned white on dark designs.", dark: true },
  { key: "stacked", label: "Stacked logo", hint: "Optional. Square version (merch, video intro)." },
  { key: "stackedWhite", label: "Stacked logo (white)", hint: "Optional.", dark: true },
  { key: "mark", label: "Icon / mark", hint: "Optional. The symbol on its own." },
  { key: "markWhite", label: "Icon / mark (white)", hint: "Optional.", dark: true },
];
const DETAILS: [string, string, string][] = [
  ["tagline", "Tagline", "Ideas worth sharing"],
  ["website", "Website", "example.com"],
  ["dates", "Event dates (long)", "Optional, e.g. 12 – 14 March 2027"],
  ["datesShort", "Event dates (short)", "Optional, e.g. 12 – 14 March"],
  ["venue", "Venue", "Optional"],
  ["city", "City", "Optional"],
];

const input = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none";
const errText = (e: unknown) => {
  const msg = (e as Error).message.replace(/^\d+ /, "");
  try {
    return JSON.parse(msg).error as string;
  } catch {
    return msg;
  }
};

export default function BrandsPage() {
  const [brands, setBrands] = useState<Summary[] | null>(null);
  const [active, setActive] = useState("");
  const [id, setId] = useState("");
  const [saved, setSaved] = useState<Full | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<Tab>("identity");
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState<"" | "new" | "import">("");
  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    fetchJson<{ active: string; brands: Summary[] }>("/api/brands").then((r) => {
      setBrands(r.brands);
      setActive(r.active);
      setId(new URLSearchParams(window.location.search).get("brand") ?? r.active);
    });
  }, []);

  useEffect(() => {
    if (!id) return;
    fetchJson<Full>(`/api/brands/${id}`).then((r) => {
      setSaved(r);
      setDraft({ brand: structuredClone(r.brand), guidelines: r.guidelines });
    });
  }, [id]);

  const dirty = useMemo(() => !!saved && !!draft && (JSON.stringify(saved.brand) !== JSON.stringify(draft.brand) || saved.guidelines !== draft.guidelines), [saved, draft]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Shows another brand (loading until its data arrives). */
  function open(next: string) {
    setSaved(null);
    setId(next);
  }

  async function pick(next: string) {
    if (next === id) return;
    if (dirty && !(await confirm({ title: "Discard unsaved changes?", body: "Your changes to this brand haven't been saved.", confirmLabel: "Discard", danger: true }))) return;
    open(next);
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const r = await fetchJson<Full>(`/api/brands/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
      setSaved(r);
      setDraft({ brand: structuredClone(r.brand), guidelines: r.guidelines });
      setBrands((b) => b?.map((x) => (x.id === id ? { id, name: r.brand.name, logo: r.brand.logo, colors: r.brand.colors } : x)) ?? b);
      setVersion((v) => v + 1);
      window.dispatchEvent(new Event("brands-changed"));
      toast("Brand saved. The next design will use it.");
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      setSaving(false);
    }
  }

  async function makeActive() {
    const r = await fetchJson<{ active: string }>("/api/brands", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: id }) });
    setActive(r.active);
    window.dispatchEvent(new Event("brands-changed"));
    toast(`New posts now use ${draft?.brand.name}`);
  }

  async function remove() {
    if (!draft) return;
    const ok = await confirm({
      title: `Delete ${draft.brand.name}?`,
      body: "Its colours, fonts, details and instructions are removed. Its posts stay and open with the active brand. Uploaded logos stay in the Gallery.",
      confirmLabel: "Delete brand",
      danger: true,
      typeToConfirm: draft.brand.name,
    });
    if (!ok) return;
    try {
      await fetchJson(`/api/brands/${id}?confirm=${encodeURIComponent(id)}`, { method: "DELETE" });
      const r = await fetchJson<{ active: string; brands: Summary[] }>("/api/brands");
      setBrands(r.brands);
      setActive(r.active);
      open(r.active);
      window.dispatchEvent(new Event("brands-changed"));
      toast("Brand deleted");
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  if (!brands) return <PageLoading label="Loading brands…" />;
  const set = (patch: Partial<Brand>) => setDraft((d) => (d ? { ...d, brand: { ...d.brand, ...patch } } : d));
  const spec = (variation: string) => ({ templateId: "announcement", brand: id, variation, v: String(version), sizeId: undefined }) as RenderSpec & { brand: string };

  return (
    <div className="flex min-h-screen">
      <SidePanel
        icon={Palette}
        title="Brands"
        className="w-64"
        action={
          <span className="flex">
            <button onClick={() => setAdding(adding === "import" ? "" : "import")} title="Import a brand (.brand.zip)" className="rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-navy">
              <FileUp size={16} />
            </button>
            <button onClick={() => setAdding(adding === "new" ? "" : "new")} title="Add a brand" className="rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-navy">
              <Plus size={16} />
            </button>
          </span>
        }
      >
        {adding === "new" && (
          <NewBrand
            brands={brands}
            onCancel={() => setAdding("")}
            onCreated={(r) => {
              setBrands(r.brands);
              setActive(r.active);
              open(r.id);
              setTab("identity");
              setAdding("");
              window.dispatchEvent(new Event("brands-changed"));
              toast("Brand added. Upload its logo, then set its colours, fonts and instructions.");
            }}
          />
        )}
        {adding === "import" && (
          <ImportBrand
            onCancel={() => setAdding("")}
            onImported={async (r) => {
              const list = await fetchJson<{ active: string; brands: Summary[] }>("/api/brands");
              setBrands(list.brands);
              setActive(list.active);
              open(r.id);
              setAdding("");
              window.dispatchEvent(new Event("brands-changed"));
              toast(`${r.name} ${r.replaced ? "updated" : "imported"}${r.fonts.length ? ` with ${r.fonts.join(", ")}` : ""}`);
            }}
          />
        )}
        {brands.map((b) => (
          <SideItem key={b.id} on={b.id === id} onClick={() => pick(b.id)} className="flex items-center gap-2.5">
            <BrandBadge brand={b} />
            <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
            {b.id === active && <span className={`rounded-full px-1.5 text-[10px] font-semibold uppercase ${b.id === id ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-700"}`}>Active</span>}
          </SideItem>
        ))}
        <p className="mt-auto pt-4 text-xs leading-5 text-slate-500">
          The <b>active</b> brand is used for new posts, videos, merch and document templates. Switch it from the sidebar at any time. Each post keeps the brand it was made with.
        </p>
      </SidePanel>

      <section className="flex min-w-0 flex-1 flex-col">
        {!saved || !draft ? (
          <PageLoading label="Loading brand…" />
        ) : (
          <>
            <header className="glass sticky top-0 z-20 border-b border-slate-200/70 px-8 pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <BrandBadge brand={draft.brand} large />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xl font-bold tracking-tight text-navy">{draft.brand.name || "Untitled brand"}</h2>
                  <p className="text-xs text-slate-500">{id === active ? "Active: new posts use this brand" : "Not active"}</p>
                </div>
                {id !== active && (
                  <Button onClick={makeActive} disabled={dirty} title={dirty ? "Save first" : undefined}>
                    <Check size={15} /> Use for new posts
                  </Button>
                )}
                <a
                  href={dirty ? undefined : `/api/brands/${id}/export`}
                  aria-disabled={dirty}
                  title={dirty ? "Save first" : "Download this brand as one .brand.zip file (settings, instructions, logos and fonts) to import into another copy of the app"}
                  className={`inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-300 transition hover:text-navy hover:ring-brand ${dirty ? "pointer-events-none opacity-40" : ""}`}
                >
                  <Download size={15} /> Export
                </a>
                {dirty && <Button onClick={() => setDraft({ brand: structuredClone(saved.brand), guidelines: saved.guidelines })}>Discard</Button>}
                <Button variant="accent" onClick={save} disabled={!dirty || saving}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
              <div className="mt-3">
                <Tabs value={tab} options={TABS.map((t) => ({ id: t.id, label: t.label }))} onChange={setTab} />
              </div>
            </header>

            <div className="flex flex-1 gap-8 p-8">
              <div className="min-w-0 flex-1">
                {tab === "identity" && <Identity brand={draft.brand} set={set} onRemove={remove} canRemove={brands.length > 1} />}
                {tab === "colors" && <Colors brand={draft.brand} set={set} />}
                {tab === "fonts" && <Fonts brand={draft.brand} library={saved.fonts} set={set} onLibrary={(fonts) => setSaved({ ...saved, fonts })} />}
                {tab === "details" && <Details brand={draft.brand} set={set} />}
                {tab === "guidelines" && (
                  <Guidelines
                    id={id}
                    draft={draft}
                    saved={saved}
                    setGuidelines={(guidelines) => setDraft({ ...draft, guidelines })}
                    setRules={(rules) => set({ rules })}
                  />
                )}
              </div>
              <aside className="hidden w-80 shrink-0 xl:block">
                <div className="sticky top-36 flex flex-col gap-3">
                  <h3 className="text-sm font-semibold text-navy">Preview</h3>
                  <p className="-mt-2 text-xs text-slate-500">{dirty ? "Save to see your changes here." : "The sample template in this brand's light and dark looks."}</p>
                  {["light", "dark"].map((v) => (
                    <div key={v} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
                      <Preview spec={spec(v)} size={{ width: 1080, height: 1080 }} />
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

/** The brand's logo (or its initial on its primary colour). */
function BrandBadge({ brand, large }: { brand: Pick<Brand, "name" | "logo" | "colors">; large?: boolean }) {
  const src = brand.logo.mark ?? brand.logo.stacked ?? brand.logo.main;
  const box = large ? "h-11 w-11 rounded-xl" : "h-7 w-7 rounded-md";
  if (src)
    return (
      <span className={`grid shrink-0 place-items-center overflow-hidden bg-white p-1 ring-1 ring-slate-200 ${box}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/assets/${src}`} alt="" className="h-full w-full object-contain" />
      </span>
    );
  return (
    <span className={`grid shrink-0 place-items-center font-bold text-white ${box} ${large ? "text-lg" : "text-xs"}`} style={{ background: brand.colors.primary?.hex ?? "#1E1B4B" }}>
      {brand.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

function NewBrand({ brands, onCancel, onCreated }: { brands: Summary[]; onCancel: () => void; onCreated: (r: { id: string; active: string; brands: Summary[] }) => void }) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function create() {
    setBusy(true);
    try {
      onCreated(await fetchJson("/api/brands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, copyFrom: copyFrom || undefined }) }));
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create();
      }}
      className="mb-3 flex flex-col gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200"
    >
      <label className="text-xs font-medium text-slate-600">
        Brand name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Coffee" className={`${input} mt-1`} />
      </label>
      <label className="text-xs font-medium text-slate-600">
        Start from
        <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} className={`${input} mt-1`}>
          <option value="">Starter colours and fonts</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>A copy of {b.name}</option>
          ))}
        </select>
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" variant="primary" disabled={!name.trim() || busy}>{busy ? "Adding…" : "Add brand"}</Button>
      </div>
    </form>
  );
}

/**
 * What designs use for an empty logo slot (same order as logoFor in lib/render.ts): white versions fall back to the
 * white logo, then to the colour version turned white; stacked logo and mark fall back to the logo.
 */
function fallbackOf(l: Logos, key: keyof Logos): { file: string; invert: boolean; from: string } | null {
  const color = key === "stacked" || key === "stackedWhite" ? (l.stacked ? "stacked" : "main") : key === "mark" || key === "markWhite" ? (l.mark ? "mark" : "main") : "main";
  const name = (k: string) => LOGO_SLOTS.find((s) => s.key === k)!.label.toLowerCase().replace(/^logo/, "the logo").replace(/^stacked/, "the stacked").replace(/^icon/, "the icon");
  if (!key.endsWith("White")) return key !== "main" && l[color as keyof Logos] ? { file: l[color as keyof Logos]!, invert: false, from: name(color) } : null;
  if (key !== "white" && l.white) return { file: l.white, invert: false, from: name("white") };
  const c = l[color as keyof Logos];
  return c ? { file: c, invert: true, from: `${name(color)}, turned white` } : null;
}

type Imported = { id: string; name: string; replaced: boolean; fonts: string[] };

/** Brands → Import: reads a .brand.zip first, then adds it (or replaces the brand with the same id). */
function ImportBrand({ onCancel, onImported }: { onCancel: () => void; onImported: (r: Imported) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [peek, setPeek] = useState<{ id: string; name: string; exists: boolean } | null>(null);
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const send = (f: File, mode: string) => {
    const form = new FormData();
    form.append("file", f);
    form.append("mode", mode);
    return fetchJson<never>("/api/brands/import", { method: "POST", body: form });
  };
  async function choose(f: File) {
    setFile(f);
    setPeek(null);
    setBusy(true);
    try {
      setPeek(await send(f, "check"));
    } catch (e) {
      toast(errText(e), "err");
      setFile(null);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!file || !peek) return;
    setBusy(true);
    try {
      onImported(await send(file, peek.exists && replace ? "replace" : "new"));
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-3 flex flex-col gap-2 rounded-lg bg-white p-3 text-xs text-slate-600 ring-1 ring-slate-200">
      <p>Choose a <code>.brand.zip</code> exported from the Brands page of this or another copy of the app (e.g. this computer → the live app).</p>
      <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2 py-3 font-medium text-brand hover:border-brand">
        {busy && !peek ? <Loader2 size={13} className="animate-spin" /> : <FileUp size={13} />} {file ? file.name : "Choose file"}
        <input type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])} />
      </label>
      {peek && (
        <>
          <p className="text-sm text-navy"><b>{peek.name}</b></p>
          {peek.exists && (
            <div className="flex flex-col gap-1">
              <span>A brand with this id is already here.</span>
              <label className="flex items-center gap-1.5"><input type="radio" checked={replace} onChange={() => setReplace(true)} /> Replace it with this version</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={!replace} onChange={() => setReplace(false)} /> Add as a separate copy</label>
            </div>
          )}
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" variant="primary" onClick={run} disabled={!peek || busy}>{busy && peek ? "Importing…" : peek?.exists && replace ? "Replace brand" : "Import brand"}</Button>
      </div>
    </div>
  );
}

function Identity({ brand, set, onRemove, canRemove }: { brand: Brand; set: (p: Partial<Brand>) => void; onRemove: () => void; canRemove: boolean }) {
  const [busy, setBusy] = useState<keyof Logos | null>(null);
  const toast = useToast();
  async function upload(key: keyof Logos, file: File) {
    setBusy(key);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("folder", `brands/${brand.id}`);
      const r = await fetchJson<{ asset: string }>("/api/assets", { method: "POST", body: form });
      set({ logo: { ...brand.logo, [key]: r.asset } });
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="max-w-3xl">
      <label className="block max-w-md text-xs font-medium text-slate-600">
        Brand name
        <input value={brand.name} onChange={(e) => set({ name: e.target.value })} className={`${input} mt-1 text-base`} />
      </label>
      <p className="mt-1 text-xs text-slate-500">Shown in the app and used as a text logo until you upload one.</p>

      <h3 className="mb-1 mt-8 text-sm font-semibold text-navy">Logos</h3>
      <p className="mb-3 text-xs text-slate-500">SVG or a transparent PNG works best. Designs use the white version on dark backgrounds.</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {LOGO_SLOTS.map((s) => {
          const src = brand.logo[s.key];
          const shown = src ? { file: src, invert: false, from: "" } : fallbackOf(brand.logo, s.key);
          return (
            <div key={s.key} className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-navy">{s.label}</div>
                  <div className="text-xs text-slate-500">{s.hint}</div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {src && (
                    <button onClick={() => set({ logo: { ...brand.logo, [s.key]: undefined } })} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">Remove</button>
                  )}
                  <label className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-brand hover:bg-slate-100">
                    {busy === s.key ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Upload
                    <input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" className="hidden" onChange={(e) => e.target.files?.[0] && upload(s.key, e.target.files[0])} />
                  </label>
                </div>
              </div>
              <div className={`relative h-28 overflow-hidden rounded-md p-3 ${s.dark ? "bg-slate-800" : "bg-slate-50"}`}>
                {shown ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/assets/${shown.file}`} alt="" className="h-full w-full object-contain" style={shown.invert ? { filter: "brightness(0) invert(1)" } : undefined} />
                ) : (
                  <span className="grid h-full place-items-center text-xs text-slate-400">No file</span>
                )}
              </div>
              {shown?.from && <p className="mt-1.5 text-[11px] text-slate-400">Not uploaded: designs use {shown.from}.</p>}
            </div>
          );
        })}
      </div>

      {canRemove && (
        <div className="mt-12 rounded-lg border border-red-200 bg-red-50/50 p-4">
          <h3 className="text-sm font-semibold text-red-700">Delete this brand</h3>
          <p className="mb-3 text-xs text-slate-600">Its posts stay. You type the brand name to confirm.</p>
          <Button variant="danger" size="sm" onClick={onRemove}><Trash2 size={13} /> Delete brand</Button>
        </div>
      )}
    </div>
  );
}

function Colors({ brand, set }: { brand: Brand; set: (p: Partial<Brand>) => void }) {
  const [newKey, setNewKey] = useState("");
  const setColor = (k: string, patch: Partial<{ hex: string; label: string }>) => set({ colors: { ...brand.colors, [k]: { ...brand.colors[k], ...patch } } });
  const keys = [...CORE.filter((k) => brand.colors[k]), ...Object.keys(brand.colors).filter((k) => !CORE.includes(k))];
  const key = newKey.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    <div className="max-w-4xl">
      <p className="mb-5 text-sm text-slate-600">
        The only colours designs may use. The eight core colours build the light, dark and mixed looks of every template. Add extra brand colours below if you have them.
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {keys.map((k) => {
          const c = brand.colors[k];
          return (
            <div key={k} className="flex items-center gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : "#000000"} onChange={(e) => setColor(k, { hex: e.target.value.toUpperCase() })} className="h-10 w-10 cursor-pointer rounded border-0 bg-transparent" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <code className="text-xs font-semibold text-navy">{k}</code>
                  <input value={c.hex} onChange={(e) => setColor(k, { hex: e.target.value })} className="w-24 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-xs" />
                </div>
                <input value={c.label} onChange={(e) => setColor(k, { label: e.target.value })} className="mt-1 w-full rounded border border-transparent px-1 py-0.5 text-xs text-slate-500 hover:border-slate-200 focus:border-brand focus:outline-none" />
              </div>
              {!CORE.includes(k) && (
                <button
                  onClick={() => set({ colors: Object.fromEntries(Object.entries(brand.colors).filter(([x]) => x !== k)) })}
                  title="Remove colour"
                  className="px-1 text-slate-400 hover:text-red-600"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!key || brand.colors[key]) return;
          set({ colors: { ...brand.colors, [key]: { hex: "#888888", label: newKey.trim() } } });
          setNewKey("");
        }}
        className="mt-4 flex max-w-md gap-2"
      >
        <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="Extra colour name, e.g. mint" className={input} />
        <Button type="submit" disabled={!key || !!brand.colors[key]}><Plus size={14} /> Add colour</Button>
      </form>
    </div>
  );
}

function Fonts({ brand, library, set, onLibrary }: { brand: Brand; library: Font[]; set: (p: Partial<Brand>) => void; onLibrary: (f: Font[]) => void }) {
  const [family, setFamily] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // load the whole library so each choice previews in its own font
  const faces = library
    .flatMap((f) => f.weights.map((w) => `@font-face{font-family:"${f.family}";src:url("/assets/fonts/${f.weights.length === 1 && w === f.weights[0] ? `${f.file}` : `${f.file}-${w}`}.woff2") format("woff2");font-weight:${w};}`))
    .join("");
  async function add() {
    setBusy(true);
    try {
      const r = await fetchJson<{ font: Font; fonts: Font[] }>("/api/brands/fonts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ family }) });
      onLibrary(r.fonts);
      setFamily("");
      toast(`${r.font.family} added (weights ${r.font.weights.join(", ")})`);
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-3xl">
      <style>{faces}</style>
      <p className="mb-5 text-sm text-slate-600">Pick a font for each role. Fonts are stored with the app, so exports look the same on every computer.</p>
      <div className="flex flex-col gap-3">
        {FONT_ROLES.map(([role, hint]) => {
          const f = brand.fonts[role];
          return (
            <div key={role} className="flex items-center gap-4 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <div className="w-48 shrink-0">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{role}</div>
                <div className="text-xs text-slate-500">{hint}</div>
              </div>
              <div className="min-w-0 flex-1 truncate text-2xl text-navy" style={{ fontFamily: `"${f?.family}"`, fontWeight: role === "body" ? 400 : Math.max(...(f?.weights ?? [700])) }}>
                {brand.name || "The quick brown fox"}
              </div>
              <select value={f?.family ?? ""} onChange={(e) => set({ fonts: { ...brand.fonts, [role]: library.find((x) => x.family === e.target.value)! } })} className={`${input} w-48`}>
                {library.map((x) => (
                  <option key={x.family} value={x.family}>{x.family}</option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
      <h3 className="mb-1 mt-8 text-sm font-semibold text-navy">Add a font from Google Fonts</h3>
      <p className="mb-2 text-xs text-slate-500">Type its name exactly as on fonts.google.com. Every weight from 300 to 900 that it has is downloaded.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (family.trim()) add();
        }}
        className="flex max-w-md gap-2"
      >
        <input value={family} onChange={(e) => setFamily(e.target.value)} placeholder="e.g. Playfair Display" className={input} />
        <Button type="submit" disabled={!family.trim() || busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add font</Button>
      </form>
    </div>
  );
}

function Details({ brand, set }: { brand: Brand; set: (p: Partial<Brand>) => void }) {
  const info = brand.info;
  const setInfo = (patch: Record<string, unknown>) => set({ info: { ...info, ...patch } });
  const setSocial = (i: number, patch: Partial<Social>) => setInfo({ socials: info.socials.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <div className="max-w-3xl">
      <p className="mb-5 text-sm text-slate-600">Facts templates show (social footer, dates, venue) and the AI reuses. Leave out what doesn&apos;t apply.</p>
      <div className="grid grid-cols-2 gap-4">
        {DETAILS.map(([k, label, placeholder]) => (
          <label key={k} className="text-xs font-medium text-slate-600">
            {label}
            <input value={String(info[k] ?? "")} placeholder={placeholder} onChange={(e) => setInfo({ [k]: e.target.value })} className={`${input} mt-1`} />
          </label>
        ))}
      </div>
      <h3 className="mb-2 mt-8 text-sm font-semibold text-navy">Social accounts</h3>
      <div className="flex flex-col gap-2">
        {info.socials.map((s, i) => (
          <div key={i} className="grid grid-cols-[120px_140px_1fr_auto] gap-2">
            <input value={s.icon} onChange={(e) => setSocial(i, { icon: e.target.value })} placeholder="icon" className={input} title="linkedin, x, instagram, facebook, youtube, tiktok, github, mastodon, globe" />
            <input value={s.label} onChange={(e) => setSocial(i, { label: e.target.value })} placeholder="Label" className={input} />
            <input value={s.handle} onChange={(e) => setSocial(i, { handle: e.target.value })} placeholder="handle / URL" className={input} />
            <button onClick={() => setInfo({ socials: info.socials.filter((_, j) => j !== i) })} className="px-2 text-slate-400 hover:text-red-600">×</button>
          </div>
        ))}
      </div>
      <button onClick={() => setInfo({ socials: [...info.socials, { icon: "globe", label: "", handle: "" }] })} className="mt-2 text-sm text-brand hover:underline">
        + Add account
      </button>
    </div>
  );
}

function Guidelines({ id, draft, saved, setGuidelines, setRules }: { id: string; draft: Draft; saved: Full; setGuidelines: (g: string) => void; setRules: (r: string[]) => void }) {
  const [preview, setPreview] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  async function loadVersion(v: string) {
    if (!v) return;
    const r = await fetchJson<{ guidelines: string }>(`/api/brands/${id}?version=${encodeURIComponent(v)}`);
    setGuidelines(r.guidelines);
    toast(`Loaded the version from ${prettyVersion(v)}. Save to make it current.`, "info");
  }
  return (
    <div className="flex gap-6">
      <div className="min-w-0 flex-1">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button onClick={() => setPreview(false)} className={`rounded-md px-3 py-1 ${!preview ? "bg-navy text-white" : "text-slate-600"}`}>Edit</button>
            <button onClick={() => setPreview(true)} className={`rounded-md px-3 py-1 ${preview ? "bg-navy text-white" : "text-slate-600"}`}>Preview</button>
          </div>
          <select value="" onChange={(e) => loadVersion(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5">
            <option value="">Previous versions…</option>
            {saved.history.map((h) => (
              <option key={h} value={h}>{prettyVersion(h)}</option>
            ))}
          </select>
          <button
            onClick={async () => {
              if (await confirm({ title: "Start again from the template?", body: "The editor content is replaced with the starter template. Nothing is saved until you click Save, and your current version stays under Previous versions.", confirmLabel: "Use template" }))
                setGuidelines(saved.defaultGuidelines);
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5"
          >
            Start from template
          </button>
        </div>
        {preview ? (
          <article className="prose-guidelines min-h-[60vh] rounded-xl bg-white p-8 shadow-sm ring-1 ring-slate-200" dangerouslySetInnerHTML={{ __html: markdown(draft.guidelines) }} />
        ) : (
          <textarea
            value={draft.guidelines}
            onChange={(e) => setGuidelines(e.target.value)}
            spellCheck
            placeholder="Describe your brand: voice, logo use, colours, typography, imagery, layout, facts to reuse…"
            className="h-[60vh] w-full resize-none rounded-xl border border-slate-300 bg-white p-5 font-mono text-[13px] leading-6 focus:border-brand focus:outline-none"
          />
        )}
        <h3 className="mb-1 mt-6 text-sm font-semibold text-navy">Must-follow rules</h3>
        <p className="mb-2 text-xs text-slate-500">One per line. Short, hard rules the AI must never break (e.g. &ldquo;Never put the logo on a photo&rdquo;).</p>
        <textarea
          value={draft.brand.rules.join("\n")}
          onChange={(e) => setRules(e.target.value.split("\n"))}
          className="h-32 w-full resize-y rounded-xl border border-slate-300 bg-white p-4 text-sm leading-6 focus:border-brand focus:outline-none"
        />
      </div>
      <aside className="w-64 shrink-0 text-sm">
        <div className="sticky top-36 flex flex-col gap-4">
          <div className="rounded-xl bg-blue-50 p-4 text-slate-700">
            <h3 className="mb-1 font-semibold text-navy">How this is used</h3>
            <p className="text-xs leading-5">
              Before every design, refinement, self-check, caption and video text for this brand, the AI reads these instructions <b>first</b> and follows them over its defaults. Your chat requests can stay short.
            </p>
          </div>
          <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <h3 className="mb-2 font-semibold text-navy">Sections</h3>
            <ul className="flex flex-col gap-1 text-xs text-slate-600">
              {outline(draft.guidelines).map((h) => (
                <li key={h}>• {h}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl bg-white p-4 text-xs leading-5 text-slate-600 ring-1 ring-slate-200">
            <h3 className="mb-1 font-semibold text-navy">Writing tips</h3>
            <ul className="list-disc pl-4">
              <li>Use <code>## Headings</code> and <code>- bullet</code> rules.</li>
              <li>Say what to do <i>and</i> what never to do.</li>
              <li>Put facts the AI should reuse (prices, hashtags, product names) under <b>Facts to reuse</b>.</li>
              <li>Every save keeps the previous version.</li>
            </ul>
          </div>
        </div>
      </aside>
      <style>{`
        .prose-guidelines h1{font-size:1.5rem;font-weight:700;color:#02194A;margin-bottom:.75rem}
        .prose-guidelines h2{font-size:1.1rem;font-weight:700;color:#02194A;margin:1.5rem 0 .5rem;padding-top:1rem;border-top:1px solid #e2e8f0}
        .prose-guidelines h3{font-weight:600;color:#02194A;margin:1rem 0 .25rem}
        .prose-guidelines p{margin:.5rem 0;color:#334155;font-size:.9rem;line-height:1.6}
        .prose-guidelines ul{list-style:disc;padding-left:1.25rem;margin:.25rem 0;color:#334155;font-size:.9rem;line-height:1.7}
        .prose-guidelines code{background:#f1f5f9;padding:0 .3rem;border-radius:.25rem;font-size:.85em}
        .prose-guidelines strong{color:#02194A}
      `}</style>
    </div>
  );
}

function prettyVersion(f: string) {
  const m = /guidelines-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})/.exec(f);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:00Z`).toLocaleString() : f;
}

function outline(md: string) {
  return md.split("\n").filter((l) => /^##\s/.test(l)).map((l) => l.replace(/^##\s+/, ""));
}

/** Minimal markdown → HTML for the preview (headings, lists, bold, italic, code). */
function markdown(md: string) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  const out: string[] = [];
  let inList = false;
  for (const line of md.split("\n")) {
    const li = /^\s*[-*]\s+(.*)/.exec(line);
    if (li) {
      if (!inList) out.push("<ul>");
      inList = true;
      out.push(`<li>${inline(li[1])}</li>`);
      continue;
    }
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
    const h = /^(#{1,3})\s+(.*)/.exec(line);
    if (h) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}
