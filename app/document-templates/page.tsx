"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import { BookOpen, Check, CheckCircle2, Download, FileText, FileType2, Images, Loader2, Moon, Package, Presentation, Sun, XCircle } from "lucide-react";
import { Button, PageHeader, Segmented, Tabs, useToast } from "@/components/ui";
import { fetchJson } from "@/lib/client";
import {
  DONTS, DOS, KINDS, SAMPLE, THEMES, checklist, fileName, guidelines, guidelinesText, kitQuery,
  type Details, type Kind, type KitBrand, type Theme,
} from "@/lib/speakerKit";

type Meta = { id: string; kind: Kind; name: string; description: string; best: string };
type BrandInfo = KitBrand & { info: { dates: string; venue: string; city: string; website: string }; colors: { key: string; hex: string; label: string }[]; fontCss: string };
type Tab = Kind | "guide";

const TABS: Tab[] = ["deck", "doc", "guide"];
const input = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function fetchBlob(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.blob();
}

/** Document templates: branded slide and documentation templates (Light and Dark) and the guidelines speakers follow for their submission. */
export default function DocumentTemplatesPage() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("deck");
  const [data, setData] = useState<{ templates: Meta[]; brand: BrandInfo } | null>(null);
  const [theme, setTheme] = useState<Theme>("light");
  const [blank, setBlank] = useState(false);
  const [draft, setDraft] = useState<Details>({});
  const [details, setDetails] = useState<Details>({});
  const [progress, setProgress] = useState<{ id: string; done: number; total: number } | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    fetchJson<{ templates: Meta[]; brand: BrandInfo }>("/api/speaker-kit").then((d) => {
      setData(d);
      if (t && TABS.includes(t)) setTab(t);
    });
  }, []);

  // previews follow the typed details after a short pause
  useEffect(() => {
    const t = setTimeout(() => setDetails(draft), 500);
    return () => clearTimeout(t);
  }, [draft]);

  function pick(t: Tab) {
    setTab(t);
    window.history.replaceState(null, "", `?tab=${t}`);
  }

  const kind = tab === "guide" ? null : KINDS[tab];
  const list = data?.templates.filter((t) => t.kind === tab) ?? [];
  const prefix = data?.brand.slug ?? "document-templates";
  const guide = () => new Blob([data ? guidelinesText(data.brand) : ""], { type: "text/plain" });

  /** Runs export jobs one at a time into a ZIP, with progress on `id`. */
  async function zipUp(id: string, name: string, jobs: { file: string; url: string }[]) {
    setProgress({ id, done: 0, total: jobs.length });
    try {
      const zip = new JSZip();
      let done = 0;
      for (const j of jobs) {
        zip.file(j.file, await fetchBlob(j.url));
        setProgress({ id, done: ++done, total: jobs.length });
      }
      zip.file("GUIDELINES.txt", guide());
      save(await zip.generateAsync({ type: "blob" }), `${name}.zip`);
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "err");
    } finally {
      setProgress(null);
    }
  }

  /** Background-only PNGs of every layout in both themes. */
  function backgrounds(t: Meta) {
    const k = KINDS[t.kind];
    const jobs = THEMES.flatMap((th) =>
      k.layouts.map((l, i) => ({
        file: `${th}/${String(i + 1).padStart(2, "0")}-${slug(l.label)}.png`,
        url: `/api/speaker-kit/export?${kitQuery(t.id, l.id, th, { blank: true })}&format=png`,
      })),
    );
    // plus the sample, so speakers see where everything goes
    jobs.push({ file: `sample-${theme}.pdf`, url: `/api/speaker-kit/export?${kitQuery(t.id, "all", theme, { details })}&format=pdf` });
    return zipUp(t.id, `${prefix}-${t.kind === "deck" ? "slides" : "docs"}-${slug(t.name)}`, jobs);
  }

  /** One file, with progress on `id`. */
  async function single(id: string, url: string, name: string) {
    setProgress({ id, done: 0, total: 1 });
    try {
      save(await fetchBlob(url), name);
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "err");
    } finally {
      setProgress(null);
    }
  }

  const officeExt = (t: Meta) => (t.kind === "deck" ? "pptx" : "docx");
  const officeUrl = (t: Meta, th: Theme) => `/api/speaker-kit/office?${kitQuery(t.id, "all", th, { details })}`;
  const samplePdf = (t: Meta) => single(`${t.id}-pdf`, `/api/speaker-kit/export?${kitQuery(t.id, "all", theme, { details })}&format=pdf`, `${prefix}-${slug(t.name)}-${theme}.pdf`);
  const office = (t: Meta) => single(`${t.id}-office`, officeUrl(t, theme), `${prefix}-${slug(t.name)}-${theme}.${officeExt(t)}`);

  /** Every template of this tab as an editable file (PowerPoint or Word) in both themes, plus the guidelines. */
  function wholeKit() {
    if (!kind) return;
    const jobs = list.flatMap((t) => THEMES.map((th) => ({ file: `${slug(t.name)}-${th}.${officeExt(t)}`, url: officeUrl(t, th) })));
    return zipUp("all", `${prefix}-document-templates-${tab === "deck" ? "presentations" : "documentation"}`, jobs);
  }

  const busy = !!progress;

  return (
    <div className="flex min-h-screen flex-col">
      <PageHeader
        icon={Presentation}
        title="Document templates"
        description={`Presentation and documentation templates for speakers in the ${data?.brand.name ?? "active brand"} look, in Light and Dark, with the guidelines to follow for a consistent submission.`}
        actions={
          kind && (
            <Button variant="accent" onClick={wholeKit} disabled={busy || !list.length}>
              {progress?.id === "all" ? <Loader2 size={15} className="animate-spin" /> : <Package size={15} />}
              {progress?.id === "all" ? `Preparing ${progress.done}/${progress.total}…` : `Download all as ${tab === "deck" ? "PowerPoint" : "Word"}`}
            </Button>
          )
        }
      >
        <Tabs
          value={tab}
          onChange={pick}
          options={[
            { id: "deck", label: "Presentation", count: data?.templates.filter((t) => t.kind === "deck").length ?? 0 },
            { id: "doc", label: "Documentation", count: data?.templates.filter((t) => t.kind === "doc").length ?? 0 },
            { id: "guide", label: "Speaker guidelines" },
          ]}
        />
      </PageHeader>

      <div className="flex-1 space-y-6 p-8">
        {tab === "guide" ? (
          <Guidelines brand={data?.brand} details={draft} onDetails={setDraft} />
        ) : (
          <>
            <section className="grid gap-4 rounded-xl bg-white p-4 ring-1 ring-slate-200 lg:grid-cols-[auto_auto_1fr]">
              <div>
                <span className="text-xs font-medium text-slate-600">Theme</span>
                <div className="mt-1">
                  <Segmented value={theme} onChange={setTheme} options={[["light", <><Sun size={14} /> Light</>], ["dark", <><Moon size={14} /> Dark</>]]} />
                </div>
              </div>
              <div>
                <span className="text-xs font-medium text-slate-600">Show</span>
                <div className="mt-1">
                  <Segmented value={blank ? "bg" : "sample"} onChange={(v) => setBlank(v === "bg")} options={[["sample", "Sample content"], ["bg", "Background only"]]} />
                </div>
              </div>
              <div>
                <span className="text-xs font-medium text-slate-600">Preview with a talk <span className="font-normal text-slate-400">· optional, also used in the sample PDFs</span></span>
                <div className="mt-1 grid gap-2 sm:grid-cols-3">
                  <input value={draft.title ?? ""} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Talk title (*word* = accent colour)" className={input} />
                  <input value={draft.speaker ?? ""} onChange={(e) => setDraft({ ...draft, speaker: e.target.value })} placeholder="Speaker name" className={input} />
                  <input value={draft.role ?? ""} onChange={(e) => setDraft({ ...draft, role: e.target.value })} placeholder="Role, Company" className={input} />
                </div>
              </div>
            </section>

            <p className="text-xs text-slate-500">
              {kind!.size} · {kind!.layouts.length} {kind!.noun} layouts per template. <b>{tab === "deck" ? "PowerPoint" : "Word"}</b> is the editable file in the chosen theme{tab === "deck" ? ", with every layout as a slide master so new slides keep the design" : ", with the design behind every page"}. <b>Backgrounds</b> gives every layout without text as images, for any other tool.
            </p>

            {!data ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : (
              <div className={`grid gap-5 ${tab === "deck" ? "2xl:grid-cols-2" : "xl:grid-cols-2 2xl:grid-cols-3"}`}>
                {list.map((t) => (
                  <TemplateCard
                    key={t.id}
                    t={t}
                    theme={theme}
                    blank={blank}
                    details={details}
                    busy={busy}
                    progress={progress?.id.startsWith(t.id) ? progress : undefined}
                    onPdf={() => samplePdf(t)}
                    onOffice={() => office(t)}
                    onBackgrounds={() => backgrounds(t)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function TemplateCard(props: {
  t: Meta; theme: Theme; blank: boolean; details: Details; busy: boolean; progress?: { id: string; done: number; total: number };
  onPdf: () => void; onOffice: () => void; onBackgrounds: () => void;
}) {
  const { t } = props;
  const k = KINDS[t.kind];
  const [layout, setLayout] = useState(k.layouts[0]!.id);
  const src = (l: string) => `/api/speaker-kit/doc?${kitQuery(t.id, l, props.theme, { blank: props.blank, details: props.details })}`;
  const deck = t.kind === "deck";
  return (
    <article className="flex flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-navy">{t.name}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{t.description}</p>
        </div>
        <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-accent">{t.best}</span>
      </div>

      <div className={`flex-1 p-4 ${deck ? "" : "grid grid-cols-[minmax(0,1fr)_7rem] gap-3"}`}>
        <div className={deck ? "" : "mx-auto w-full max-w-sm"}>
          <Frame src={src(layout)} width={k.width} height={k.height} className="rounded-lg shadow-[0_6px_18px_rgba(2,25,74,0.12)] ring-1 ring-slate-200" />
          <p className="mt-1.5 text-center text-[11px] text-slate-400">{k.layouts.find((l) => l.id === layout)?.label} · {props.theme === "light" ? "Light" : "Dark"}</p>
        </div>
        <div className={deck ? "mt-3 grid grid-cols-5 gap-2 sm:grid-cols-9" : "flex flex-col gap-2"}>
          {k.layouts.map((l) => (
            <button key={l.id} onClick={() => setLayout(l.id)} title={l.label} className={`group rounded-md p-0.5 ring-1 transition ${layout === l.id ? "ring-2 ring-brand" : "ring-slate-200 hover:ring-brand"}`}>
              <Frame src={src(l.id)} width={k.width} height={k.height} className="rounded-[4px]" />
              <span className="mt-0.5 block truncate text-[9px] text-slate-500 group-hover:text-navy">{l.label}</span>
            </button>
          ))}
        </div>
      </div>

      <footer className="flex items-center gap-2 border-t border-slate-100 px-4 py-2.5">
        <Button size="sm" variant="primary" onClick={props.onOffice} disabled={props.busy} title={`Editable ${deck ? "PowerPoint deck (also opens in Keynote and Google Slides)" : "Word document (also opens in Pages and Google Docs)"}, ${props.theme === "light" ? "Light" : "Dark"} theme`}>
          {props.progress?.id === `${t.id}-office` ? <Loader2 size={13} className="animate-spin" /> : <FileType2 size={13} />} {deck ? "PowerPoint" : "Word"}
        </Button>
        <Button size="sm" onClick={props.onBackgrounds} disabled={props.busy} title="Every layout without sample text, in Light and Dark (PNG), plus the sample PDF and the guidelines">
          {props.progress?.id === t.id ? <Loader2 size={13} className="animate-spin" /> : <Images size={13} />}
          {props.progress?.id === t.id ? `${props.progress.done}/${props.progress.total}` : "Backgrounds"}
        </Button>
        <Button size="sm" onClick={props.onPdf} disabled={props.busy} title={`Every layout with sample content, ${props.theme === "light" ? "Light" : "Dark"} theme`}>
          {props.progress?.id === `${t.id}-pdf` ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />} Sample PDF
        </Button>
        <span className="ml-auto text-[11px] text-slate-400">{k.layouts.length} {k.noun}s</span>
      </footer>
    </article>
  );
}

/** A rendered page in an iframe, scaled to the width of its box. */
function Frame({ src, width, height, className = "" }: { src: string; width: number; height: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [loaded, setLoaded] = useState<string | null>(null);
  const measure = useCallback(() => box.current && setW(box.current.clientWidth), []);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [measure]);
  return (
    <div ref={box} className={`relative overflow-hidden bg-slate-100 ${className}`} style={{ aspectRatio: `${width} / ${height}` }}>
      {w > 0 && (
        <iframe
          title="template preview"
          src={src}
          loading="lazy"
          sandbox="allow-same-origin"
          onLoad={() => setLoaded(src)}
          className={`pointer-events-none absolute left-0 top-0 origin-top-left border-0 transition-opacity ${loaded === src ? "opacity-100" : "opacity-60"}`}
          style={{ width, height, transform: `scale(${w / width})`, colorScheme: "normal" }}
        />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- guidelines */

function Guidelines({ brand, details, onDetails }: { brand?: BrandInfo; details: Details; onDetails: (d: Details) => void }) {
  const kb: KitBrand = brand ?? { name: "the event", slug: "event", fonts: { heading: "", display: "", body: "" } };
  const sections = guidelines(kb);
  const checks = checklist(kb);
  const [done, setDone] = useState<boolean[]>(() => checks.map(() => false));
  const name = fileName(kb.slug, details.speaker?.trim() || "your-name", details.title?.trim() || "talk-title");
  const where = brand && [brand.info.dates, [brand.info.venue, brand.info.city].filter(Boolean).join(", ")].filter(Boolean);
  return (
    <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-5">
        <section className="relative overflow-hidden rounded-xl bg-gradient-to-br from-navy to-[#0B2D72] p-6 text-white">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-accent/30 blur-3xl" />
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-300">Speaker guidelines</p>
          <h2 className="mt-1 text-2xl font-bold">{brand?.name ?? "…"}</h2>
          <p className="mt-2 max-w-2xl text-sm text-white/80">
            Please build your slides and session documentation with the templates in this kit. {where?.length ? <>{where.join(" · ")}.</> : null}
          </p>
        </section>

        {brand?.fontCss && <style>{brand.fontCss}</style>}
        {sections.map((s, i) => (
          <section key={s.id} className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
            <h3 className="flex items-center gap-2.5 font-semibold text-navy">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-xs font-bold text-white">{i + 1}</span>
              {s.title}
            </h3>
            {s.intro && <p className="mt-2 text-sm text-slate-600">{s.intro}</p>}
            <ul className="mt-3 space-y-2 text-sm text-slate-700">
              {s.points.map((p) => (
                <li key={p} className="flex gap-2.5">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            {s.id === "type" && brand && (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {brand.colors.map((c) => (
                    <div key={c.key} className="overflow-hidden rounded-lg ring-1 ring-slate-200">
                      <div className="h-12" style={{ background: c.hex }} />
                      <div className="px-2 py-1.5">
                        <b className="block text-[11px] capitalize text-navy">{c.key}</b>
                        <span className="font-mono text-[10px] text-slate-500">{c.hex}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {([
                    [brand.fonts.display, "Headlines", 800],
                    [brand.fonts.heading, "Labels and names", 700],
                    [brand.fonts.body, "Body text", 400],
                  ] as const).filter(([f]) => f).map(([f, use, weight]) => (
                    <div key={use} className="rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
                      <p className="truncate text-2xl text-navy" style={{ fontFamily: `"${f}"`, fontWeight: weight }}>Aa {brand.name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500"><b className="text-slate-700">{f}</b> · {use}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}

        <div className="grid gap-5 sm:grid-cols-2">
          {([["Do", DOS, true], ["Don't", DONTS, false]] as const).map(([title, items, ok]) => (
            <section key={title} className={`rounded-xl p-5 ring-1 ${ok ? "bg-emerald-50/60 ring-emerald-200" : "bg-red-50/60 ring-red-200"}`}>
              <h3 className={`font-semibold ${ok ? "text-emerald-800" : "text-red-800"}`}>{title}</h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {items.map((p) => (
                  <li key={p} className="flex gap-2">
                    {ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-red-500" />}
                    {p}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      <aside className="space-y-5 lg:sticky lg:top-40 lg:self-start">
        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h3 className="flex items-center gap-2 font-semibold text-navy"><BookOpen size={16} className="text-accent" /> Submission checklist</h3>
          <ul className="mt-3 space-y-1.5">
            {checks.map((c, i) => (
              <li key={c}>
                <button onClick={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))} className="flex w-full gap-2.5 rounded-md px-1.5 py-1 text-left text-sm text-slate-700 hover:bg-slate-50">
                  <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded ring-1 ${done[i] ? "bg-brand text-white ring-brand" : "ring-slate-300"}`}>{done[i] && <Check size={12} strokeWidth={3} />}</span>
                  <span className={done[i] ? "text-slate-400 line-through" : ""}>{c}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-slate-400">{done.filter(Boolean).length} of {checks.length} done</p>
        </section>

        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h3 className="font-semibold text-navy">File name</h3>
          <div className="mt-2 space-y-2">
            <input value={details.speaker ?? ""} onChange={(e) => onDetails({ ...details, speaker: e.target.value })} placeholder={SAMPLE.speaker} className={input} />
            <input value={details.title ?? ""} onChange={(e) => onDetails({ ...details, title: e.target.value })} placeholder="Talk title" className={input} />
          </div>
          <p className="mt-3 break-all rounded-md bg-slate-50 px-2.5 py-2 font-mono text-xs text-navy ring-1 ring-slate-200">{name}.pdf</p>
        </section>

        <section className="rounded-xl bg-white p-5 text-sm text-slate-600 ring-1 ring-slate-200">
          <h3 className="flex items-center gap-2 font-semibold text-navy"><Download size={16} className="text-accent" /> Sharing the kit</h3>
          <p className="mt-2">Every download from the Presentation and Documentation tabs includes these guidelines as <b>GUIDELINES.txt</b>, so you can send speakers one ZIP.</p>
        </section>
      </aside>
    </div>
  );
}
