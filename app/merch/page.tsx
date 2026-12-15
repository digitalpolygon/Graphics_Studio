"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import { Copy, Download, FileDown, Loader2, Package, Pencil, Plus, QrCode, Shirt, Sparkles, Trash2, Upload, Users, X } from "lucide-react";
import { Button, PageHeader, Tabs, useConfirm, useToast } from "@/components/ui";
import { usageChanged } from "@/components/Usage";
import { fetchJson } from "@/lib/client";
import {
  BADGE_TYPES, DEFAULT_QR, DPI, PRODUCTS, SLEEVES, isLight, printPixels, qrText, surfaceQuery, surfacesOf,
  type BadgeType, type Person, type Product, type Sponsor, type Surface, type Variation,
} from "@/lib/merch";

type State = { sponsor: Sponsor; variations: Variation[]; brand: { id: string; name: string; primary?: string; typeColors: Record<BadgeType, string> } };
/** The people with named ID cards and what their QR codes hold (/api/merch/people). */
type Badges = { people: Person[]; qrTemplate: string };
type GFile = { path: string; name: string; kind: string };

const TABS: Product[] = ["idcard", "tshirt", "tote", "cap"];
const input = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Rows of a CSV file (quoted fields, commas and newlines inside quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** People from a ticketing export: the columns are found by their headings (name, organisation, type, ticket / code). */
function peopleFromCsv(text: string): Omit<Person, "id">[] {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!head) return [];
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (...names: RegExp[]) => h.findIndex((x) => names.some((n) => n.test(x)));
  const name = col(/^(full )?name$/, /attendee name/, /^name/);
  const first = col(/^first/), last = col(/^last/, /^surname/);
  const org = col(/organi[sz]ation/, /company/, /^org/);
  const type = col(/badge/, /^type$/, /ticket type/, /^role$/, /category/);
  const code = col(/^code$/, /ticket (id|no|number|code)/, /^ticket$/, /order (id|no)/, /^id$/);
  if (name < 0 && first < 0) throw new Error("No Name column found. The first row should have headings: Name, Organisation, Type, Ticket ID.");
  return rows.map((r) => ({
    name: name >= 0 ? r[name] ?? "" : `${r[first] ?? ""} ${last >= 0 ? r[last] ?? "" : ""}`,
    org: org >= 0 ? r[org] ?? "" : "",
    type: (type >= 0 ? (Object.keys(BADGE_TYPES) as BadgeType[]).find((t) => (r[type] ?? "").toLowerCase().includes(t.toLowerCase())) : undefined) ?? "Attendee",
    code: code >= 0 ? r[code] ?? "" : "",
  })).filter((p) => p.name.trim());
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Print studio: ID cards (with lanyard), T-shirts, tote bags and caps. Brand designs plus AI variations, previewed flat on the product and exported as 300 dpi print files. */
export default function MerchPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Product>("idcard");
  const [state, setState] = useState<State | null>(null);
  const [fabric, setFabric] = useState<Record<Product, string>>(() => Object.fromEntries(TABS.map((p) => [p, PRODUCTS[p].fabrics[0]?.hex ?? "#FFFFFF"])) as Record<Product, string>);
  const [type, setType] = useState<BadgeType>("Attendee");
  const [view, setView] = useState<"product" | "file">("product");
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(3);
  const [base, setBase] = useState<Variation | null>(null);
  const [generating, setGenerating] = useState<{ product: Product; count: number; started: number } | null>(null);
  const [progress, setProgress] = useState<{ id: string; done: number; total: number } | null>(null);
  const [editSponsor, setEditSponsor] = useState(false);
  const [badges, setBadges] = useState<Badges | null>(null);
  const [person, setPerson] = useState("");
  const [editPeople, setEditPeople] = useState(false);
  const aiBox = useRef<HTMLTextAreaElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Product | null;
    fetchJson<State>("/api/merch").then((s) => {
      setState(s);
      if (t && TABS.includes(t)) setTab(t);
    });
    fetchJson<Badges>("/api/merch/people").then(setBadges, () => setBadges({ people: [], qrTemplate: DEFAULT_QR }));
  }, []);

  function pick(p: Product) {
    setTab(p);
    setBase(null);
    window.history.replaceState(null, "", `?tab=${p}`);
  }

  const spec = PRODUCTS[tab];
  const list = state?.variations.filter((v) => v.product === tab) ?? [];
  const prefix = slug(state?.brand.name ?? "") || "merch";
  // the stock garment colours, plus the brand's own colour
  const fabrics = spec.fabrics.length && state?.brand.primary && !spec.fabrics.some((f) => f.hex.toLowerCase() === state.brand.primary!.toLowerCase())
    ? [...spec.fabrics, { hex: state.brand.primary, label: "Brand colour" }]
    : spec.fabrics;
  // previews reload when the sponsor changes
  const bust = state ? `${state.sponsor.name}|${state.sponsor.role}|${state.sponsor.logo}|${badges?.qrTemplate}|${badges?.people.find((x) => x.id === person)?.code ?? ""}` : "";

  async function generate() {
    const job = { product: tab, count, started: Date.now() };
    setGenerating(job);
    try {
      const r = await fetchJson<{ variations: Variation[]; notes: string[] }>("/api/merch/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: job.product, prompt, count, baseId: base?.id }),
      });
      setState((s) => (s ? { ...s, variations: [...r.variations, ...s.variations] } : s));
      toast(`${r.variations.length} new ${PRODUCTS[job.product].label} design${r.variations.length === 1 ? "" : "s"}`);
      r.notes.forEach((n) => toast(n, "info"));
      setBase(null);
    } catch (e) {
      const msg = (e as Error).message.replace(/^\d+ /, "");
      toast((() => { try { return JSON.parse(msg).error; } catch { return msg; } })(), "err");
    } finally {
      setGenerating(null);
      usageChanged();
    }
  }

  /** Every print file of these designs (ID cards: all four badge types), plus a specs sheet. Named cards print per person (printNamed). */
  async function download(variations: Variation[], id: string, name: string) {
    const jobs = variations.filter((v) => !v.personal).flatMap((v) =>
      surfacesOf(v.product).filter((s) => v.surfaces[s]).flatMap((s) =>
        (v.product === "idcard" && s !== "lanyard" ? (Object.keys(BADGE_TYPES) as BadgeType[]) : [undefined]).map((t) => ({ v, s, t })),
      ),
    );
    setProgress({ id, done: 0, total: jobs.length });
    try {
      const zip = new JSZip();
      const specs = [`${state?.brand.name ?? "Merch"} · ${PRODUCTS[variations[0]!.product].label} print files`, `PNG at ${DPI} dpi, final print size${fabrics.length ? `, transparent background (fabric: ${fabrics.find((f) => f.hex === fabric[tab])?.label ?? fabric[tab]})` : ""}.`, ""];
      let done = 0;
      for (const { v, s, t } of jobs) {
        const res = await fetch(`/api/merch/print?${surfaceQuery(v.id, s, { type: t, fabric: fabric[v.product] })}`);
        if (!res.ok) throw new Error(await res.text());
        const sp = PRODUCTS[v.product].surfaces[s]!;
        const px = printPixels(v.product, s);
        const file = `${slug(v.name)}/${slug(`${sp.label} ${t ?? ""}`)}.png`;
        zip.file(variations.length > 1 ? file : file.split("/")[1]!, await res.blob());
        specs.push(`${file}: ${s === "lanyard" ? `${(sp.inches[0] * 6).toFixed(1)} × ${sp.inches[1]} in strap` : `${sp.inches[0]} × ${sp.inches[1]} in`} (${px.width} × ${px.height} px)${sp.note ? ` · ${sp.note}` : ""}`);
        setProgress({ id, done: ++done, total: jobs.length });
      }
      zip.file("specs.txt", specs.join("\n"));
      save(await zip.generateAsync({ type: "blob" }), `${name}.zip`);
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "err");
    } finally {
      setProgress(null);
    }
  }

  async function saveBadges(next: Badges) {
    const saved = await fetchJson<Badges>("/api/merch/people", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    setBadges(saved);
    return saved;
  }

  /** Adds the people in a ticketing CSV to the list (anyone whose ticket code is already on it is skipped). */
  async function importCsv(file: File) {
    try {
      const rows = peopleFromCsv(await file.text());
      if (!rows.length) throw new Error("No people found in that file.");
      const have = new Set(badges?.people.map((p) => p.code));
      const fresh = rows.filter((r) => !r.code.trim() || !have.has(r.code.trim()));
      const saved = await saveBadges({ people: [...(badges?.people ?? []), ...(fresh as Person[])], qrTemplate: badges?.qrTemplate ?? DEFAULT_QR });
      toast(`Added ${fresh.length} ${fresh.length === 1 ? "person" : "people"}${rows.length > fresh.length ? ` (${rows.length - fresh.length} already on the list)` : ""} · ${saved.people.length} in all`);
    } catch (e) {
      toast(`Import failed: ${(e as Error).message}`, "err");
    }
  }

  /** The list for check-in: each person's name, organisation, badge type, code and exactly what their QR holds. */
  function checkInList() {
    if (!badges?.people.length) return;
    const q = (x: string) => `"${x.replace(/"/g, '""')}"`;
    const rows = [["Name", "Organisation", "Badge type", "Code", "QR content"], ...badges.people.map((p) => [p.name, p.org, p.type, p.code, qrText(badges.qrTemplate, p)])];
    save(new Blob([rows.map((r) => r.map(q).join(",")).join("\n") + "\n"], { type: "text/csv" }), `${prefix}-check-in-list.csv`);
  }

  /** One PDF of every person's named card, front then back, ready for double-sided printing. */
  async function printNamed(v: Variation) {
    setProgress({ id: v.id, done: 0, total: badges?.people.length ?? 0 });
    try {
      const res = await fetch(`/api/merch/badges?v=${encodeURIComponent(v.id)}`);
      if (!res.ok) throw new Error(await res.text());
      save(await res.blob(), `${prefix}-named-id-cards-${slug(v.name)}.pdf`);
    } catch (e) {
      toast(`Named cards failed: ${(e as Error).message}`, "err");
    } finally {
      setProgress(null);
    }
  }

  async function remove(v: Variation) {
    if (!(await confirm({ title: `Delete “${v.name}”?`, body: "This AI design is removed for good.", confirmLabel: "Delete", danger: true }))) return;
    setState(await fetchJson<State>(`/api/merch?id=${encodeURIComponent(v.id)}`, { method: "DELETE" }));
  }

  async function rename(v: Variation, name: string) {
    setState(await fetchJson<State>("/api/merch", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: v.id, name }) }));
  }

  function moreLike(v: Variation) {
    setBase(v);
    aiBox.current?.focus();
    aiBox.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const busy = !!generating || !!progress;
  const elapsed = useElapsed(generating?.started);

  return (
    <div className="flex min-h-screen flex-col">
      <PageHeader
        icon={Shirt}
        title="Merch & print"
        description="Print designs in the active brand: pick a built-in design or generate variations with AI, then download 300 dpi print files."
        actions={<Button variant="accent" onClick={() => download(list, "all", `${prefix}-${slug(spec.label)}-print-files`)} disabled={busy || !list.length}>
            {progress?.id === "all" ? <Loader2 size={15} className="animate-spin" /> : <Package size={15} />}
            {progress?.id === "all" ? `Preparing ${progress.done}/${progress.total}…` : `Download all ${spec.label} files`}
          </Button>}
      >
        <Tabs value={tab} onChange={pick} options={TABS.map((p) => ({ id: p, label: PRODUCTS[p].label, count: state?.variations.filter((v) => v.product === p).length ?? 0 }))} />
      </PageHeader>

      <div className="flex-1 space-y-6 p-8">
        <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,26rem)]">
          {/* AI */}
          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">
              <Sparkles size={16} className="text-accent" /> Generate {spec.label} designs with AI
            </h2>
            {base && (
              <div className="mb-2 flex items-center gap-2 rounded-md bg-blue-50 px-2.5 py-1.5 text-xs text-slate-700">
                <Copy size={12} /> Variations of <b>{base.name}</b>
                <button onClick={() => setBase(null)} className="ml-auto text-slate-400 hover:text-navy" title="Start fresh instead"><X size={14} /></button>
              </div>
            )}
            <textarea
              ref={aiBox}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && !busy && generate()}
              rows={2}
              placeholder={`Describe the look (optional), ${spec.aiHint}`}
              className={`${input} resize-none`}
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-[11px] text-slate-400">Follows the brand&apos;s design guidelines, colours and fonts. {tab === "idcard" && "Cards keep write-on Name and Organisation lines and highlight the lanyard sponsor."}</p>
              <div className="flex shrink-0 items-center gap-2">
                <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm" title="How many variations">
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>{n} variation{n === 1 ? "" : "s"}</option>
                  ))}
                </select>
                <Button variant="primary" onClick={generate} disabled={busy}>
                  {generating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {generating ? `Designing… ${elapsed}` : "Generate"}
                </Button>
              </div>
            </div>
          </section>

          {/* preview options */}
          <section className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-600">Preview</span>
              <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                {(["product", "file"] as const).map((v) => (
                  <button key={v} onClick={() => setView(v)} className={`rounded-md px-2.5 py-1 ${view === v ? "bg-navy text-white" : "text-slate-600"}`}>
                    {v === "product" ? "On the product" : "Print file"}
                  </button>
                ))}
              </div>
            </div>
            {tab === "idcard" ? (
              <>
                <div>
                  <span className="text-xs font-medium text-slate-600">Badge type</span>
                  <div className="mt-1 grid grid-cols-4 gap-1.5">
                    {(Object.keys(BADGE_TYPES) as BadgeType[]).map((t) => (
                      <button key={t} onClick={() => setType(t)} className={`flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-[11px] ring-1 ${type === t ? "bg-navy/5 font-semibold text-navy ring-2 ring-brand" : "text-slate-600 ring-slate-300 hover:ring-brand"}`}>
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: state?.brand.typeColors[t] }} /> {t}
                      </button>
                    ))}
                  </div>
                </div>
                {state && (
                  <div className="flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                    {state.sponsor.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/assets/${state.sponsor.logo}`} alt="" className="h-7 w-auto max-w-24 object-contain" />
                    ) : (
                      <span className="text-xs text-slate-400">No sponsor</span>
                    )}
                    <span className="min-w-0 flex-1 text-xs text-slate-600">
                      <b className="text-navy">{state.sponsor.name || "Sponsor"}</b> · {state.sponsor.role || "Lanyard partner"}
                    </span>
                    <button onClick={() => setEditSponsor(true)} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white hover:text-navy">
                      <Pencil size={12} /> Edit
                    </button>
                  </div>
                )}
                {badges && (
                  <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
                    <div className="flex items-center gap-2">
                      <QrCode size={15} className="text-brand" />
                      <span className="min-w-0 flex-1 text-xs text-slate-600"><b className="text-navy">{badges.people.length}</b> {badges.people.length === 1 ? "person" : "people"} with named cards and entry QR codes</span>
                      <button onClick={() => setEditPeople(true)} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white hover:text-navy"><Users size={12} /> List</button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" onClick={() => csvInput.current?.click()} title="A CSV from ticketing with Name, Organisation, Type and Ticket ID columns"><Upload size={12} /> Import CSV</Button>
                      <Button size="sm" onClick={checkInList} disabled={!badges.people.length} title="Names, codes and QR contents for the check-in team"><FileDown size={12} /> Check-in list</Button>
                      <input ref={csvInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importCsv(f); }} />
                    </div>
                    {badges.people.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-slate-600">
                        Preview as
                        <select value={person} onChange={(e) => setPerson(e.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs">
                          <option value="">Sample name</option>
                          {badges.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div>
                <span className="text-xs font-medium text-slate-600">{spec.label} colour <span className="font-normal text-slate-400">· {fabrics.find((f) => f.hex === fabric[tab])?.label}</span></span>
                <div className="mt-1.5 flex gap-1.5">
                  {fabrics.map((f) => (
                    <button
                      key={f.hex}
                      onClick={() => setFabric((x) => ({ ...x, [tab]: f.hex }))}
                      title={f.label}
                      aria-label={f.label}
                      className={`h-7 w-7 rounded-full ring-1 ring-slate-300 transition ${fabric[tab] === f.hex ? "ring-2 ring-brand ring-offset-2" : "hover:scale-110"}`}
                      style={{ background: f.hex }}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {!state ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <div className={`grid gap-5 ${tab === "tote" || tab === "cap" ? "md:grid-cols-2 2xl:grid-cols-3" : tab === "idcard" ? "xl:grid-cols-2" : "mx-auto max-w-5xl"}`}>
            {generating?.product === tab &&
              Array.from({ length: generating.count }, (_, i) => (
                <div key={`pending-${i}`} className="grid min-h-72 place-items-center rounded-xl bg-white ring-1 ring-slate-200">
                  <span className="flex flex-col items-center gap-2 text-sm text-slate-500">
                    <Loader2 size={20} className="animate-spin text-brand" /> Designing variation {i + 1}…
                  </span>
                </div>
              ))}
            {list.map((v) => (
              <VariationCard
                key={v.id}
                v={v}
                view={view}
                fabric={fabric[tab]}
                type={type}
                bust={bust}
                person={person}
                named={badges?.people.length ?? 0}
                progress={progress?.id === v.id ? progress : undefined}
                busy={busy}
                onDownload={() => (v.personal ? printNamed(v) : download([v], v.id, `${prefix}-${slug(spec.label)}-${slug(v.name)}`))}
                onMore={() => moreLike(v)}
                onDelete={() => remove(v)}
                onRename={(n) => rename(v, n)}
              />
            ))}
          </div>
        )}
      </div>

      {editPeople && badges && (
        <PeopleDialog
          badges={badges}
          onClose={() => setEditPeople(false)}
          onSave={async (next) => {
            try {
              await saveBadges(next);
              setEditPeople(false);
              toast("Saved the list");
            } catch (e) {
              toast(`Not saved: ${(e as Error).message}`, "err");
            }
          }}
        />
      )}
      {editSponsor && state && (
        <SponsorDialog
          sponsor={state.sponsor}
          onClose={() => setEditSponsor(false)}
          onSave={async (sponsor) => {
            setState(await fetchJson<State>("/api/merch", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sponsor }) }));
            setEditSponsor(false);
            toast("Sponsor updated");
          }}
        />
      )}
    </div>
  );
}

function useElapsed(since?: number) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since || !now) return "";
  const s = Math.max(0, Math.round((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function VariationCard(props: {
  v: Variation; view: "product" | "file"; fabric: string; type: BadgeType; bust: string; person: string; named: number; progress?: { done: number; total: number }; busy: boolean;
  onDownload: () => void; onMore: () => void; onDelete: () => void; onRename: (name: string) => void;
}) {
  const { v } = props;
  const src = (s: Surface, repeat = 1) => `/api/merch/doc?${surfaceQuery(v.id, s, { type: props.type, fabric: props.fabric, bust: props.bust, person: v.personal ? props.person : undefined })}&repeat=${repeat}`;
  const [editing, setEditing] = useState(false);
  const main = surfacesOf(v.product).filter((s) => v.surfaces[s] && !isSleeve(s));
  const sleeves = SLEEVES.filter((s) => v.surfaces[s] && PRODUCTS[v.product].surfaces[s]);
  const sleevesOnView = ([l, r]: Surface[]) => ({ left: sleeves.includes(l as never) ? src(l!) : undefined, right: sleeves.includes(r as never) ? src(r!) : undefined });
  return (
    <article className="flex flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {editing ? (
              <input
                autoFocus
                defaultValue={v.name}
                onBlur={(e) => { setEditing(false); if (e.target.value.trim() && e.target.value !== v.name) props.onRename(e.target.value); }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="rounded border border-slate-300 px-1.5 py-0.5 text-sm font-semibold text-navy"
              />
            ) : (
              <h3 onDoubleClick={() => v.source === "ai" && setEditing(true)} className="truncate text-sm font-semibold text-navy">{v.name}</h3>
            )}
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${v.source === "ai" ? "bg-orange-50 text-accent" : "bg-slate-100 text-slate-500"}`}>{v.source === "ai" ? "AI" : "Brand"}</span>
          </div>
          {v.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{v.description}</p>}
        </div>
      </div>

      <div className="flex-1 p-4">
        {v.product === "idcard" ? (
          <IdCardMockup src={src} view={props.view} />
        ) : (
          <>
            <div className={`grid gap-3 ${main.length > 1 ? "grid-cols-2" : ""}`}>
              {(props.view === "product" ? main : [...main, ...sleeves]).map((s) => (
                <figure key={s} className={isSleeve(s) ? "mx-auto w-1/2" : ""}>
                  {props.view === "product" ? (
                    // facing the front, the wearer's right sleeve is on the viewer's left
                    <ProductMockup product={v.product} surface={s} fabric={props.fabric} src={src(s)} sleeves={sleevesOnView(s === "back" ? ["leftSleeve", "rightSleeve"] : ["rightSleeve", "leftSleeve"])} />
                  ) : (
                    <FlatFile product={v.product} surface={s} src={src(s)} />
                  )}
                  <figcaption className="mt-1.5 text-center text-[11px] text-slate-400">{PRODUCTS[v.product].surfaces[s]!.label} · {PRODUCTS[v.product].surfaces[s]!.inches.join(" × ")} in</figcaption>
                </figure>
              ))}
            </div>
            {props.view === "product" && sleeves.length > 0 && (
              <p className="mt-2 text-center text-[11px] text-slate-400">Sleeve prints shown on the arms · {PRODUCTS[v.product].surfaces[sleeves[0]!]!.inches.join(" × ")} in each</p>
            )}
          </>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-slate-100 px-4 py-2.5">
        {v.personal ? (
          <Button size="sm" variant="primary" onClick={props.onDownload} disabled={props.busy || !props.named} title={props.named ? "One PDF: each person's card, front then back, 75 × 100 mm pages" : "Import the people first"}>
            {props.progress ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            {props.progress ? `Rendering ${props.named} cards…` : `Print all named cards (${props.named})`}
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={props.onDownload} disabled={props.busy}>
            {props.progress ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            {props.progress ? `${props.progress.done}/${props.progress.total}` : "Print files"}
          </Button>
        )}
        {!v.personal && (
          <Button size="sm" onClick={props.onMore} disabled={props.busy} title="Generate new AI variations based on this design">
            <Sparkles size={13} /> More like this
          </Button>
        )}
        {v.source === "ai" && (
          <>
            <button onClick={() => setEditing(true)} title="Rename" className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy"><Pencil size={14} /></button>
            <button onClick={props.onDelete} title="Delete" className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
          </>
        )}
      </footer>
    </article>
  );
}

/** An HTML print surface in an iframe, scaled to the width of its box. */
function PrintFrame({ src, width, height, className = "", style }: { src: string; width: number; height: number; className?: string; style?: React.CSSProperties }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const measure = useCallback(() => box.current && setW(box.current.clientWidth), []);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [measure]);
  return (
    <div ref={box} className={`overflow-hidden ${/\babsolute\b/.test(className) ? "" : "relative"} ${className}`} style={{ aspectRatio: `${width} / ${height}`, ...style }}>
      {w > 0 && (
        <iframe
          title="print preview"
          src={src}
          loading="lazy"
          sandbox="allow-same-origin"
          onLoad={() => setLoaded(true)}
          className={`pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-transparent transition-opacity ${loaded ? "opacity-100" : "opacity-0"}`}
          style={{ width, height, transform: `scale(${w / width})`, colorScheme: "normal" }}
        />
      )}
    </div>
  );
}

const CHECKER = "bg-[repeating-conic-gradient(#e2e8f0_0_25%,#f8fafc_0_50%)] bg-[length:16px_16px]";

function FlatFile({ product, surface, src }: { product: Product; surface: Surface; src: string }) {
  const s = PRODUCTS[product].surfaces[surface]!;
  return <PrintFrame src={src} width={s.width} height={s.height} className={`rounded-lg ring-1 ring-slate-200 ${s.transparent ? CHECKER : ""}`} />;
}

/** Shirt / bag / cap drawn flat in the fabric colour, with the print placed at its real size. */
const isSleeve = (s: Surface) => (SLEEVES as readonly Surface[]).includes(s);

const SHAPES: Record<Exclude<Product, "idcard">, {
  view: [number, number]; path: (s: Surface) => string; extra?: (fabric: string, s: Surface) => React.ReactNode; area: Partial<Record<Surface, [number, number, number, number]>>;
  /** Sleeve print on the viewer's left arm: centre x, y and rotation (bottom edge along the hem); the right arm mirrors it. */
  sleeve?: [number, number, number];
}> = {
  // 320 units across the body ≈ 20 in chest (16 units per inch)
  tshirt: {
    view: [600, 640],
    path: (s) => `M215 40 Q300 ${s === "back" ? 62 : 104} 385 40 L505 82 Q540 140 570 230 L475 268 L460 205 L462 600 Q300 612 138 600 L140 205 L125 268 L30 230 Q60 140 95 82 Z`,
    extra: (f, s) => (
      <>
        <path d={`M215 40 Q300 ${s === "back" ? 62 : 104} 385 40`} fill="none" stroke={isLight(f) ? "#0002" : "#fff3"} strokeWidth="9" />
        <path d="M140 205 Q145 150 125 100 M460 205 Q455 150 475 100" fill="none" stroke={isLight(f) ? "#0001" : "#fff1"} strokeWidth="3" />
      </>
    ),
    area: { front: [220, 118, 160, 192], back: [204, 96, 192, 224] },
    sleeve: [94, 198, 22],
  },
  // 380 units ≈ 15 in bag (25.3 units per inch)
  tote: {
    view: [600, 700],
    path: () => "M110 230 H490 L484 668 Q300 676 116 668 Z",
    extra: (f) => <path d="M215 232 C215 60 385 60 385 232" fill="none" stroke={f} strokeWidth="24" style={{ filter: "brightness(.92)" }} />,
    area: { front: [173.5, 300, 253, 253] },
  },
  // front panel ≈ 6 in across (43 units per inch)
  cap: {
    view: [600, 420],
    path: () => "M92 300 Q96 66 300 58 Q504 66 508 300 Z",
    extra: (f) => (
      <>
        <path d="M58 302 Q300 246 542 302 Q560 350 300 366 Q40 350 58 302 Z" fill={f} style={{ filter: "brightness(.85)" }} />
        <path d="M300 60 V290 M200 74 Q170 180 182 292 M400 74 Q430 180 418 292" fill="none" stroke={isLight(f) ? "#0001" : "#fff1"} strokeWidth="3" />
        <circle cx="300" cy="60" r="11" fill={f} style={{ filter: "brightness(.9)" }} />
      </>
    ),
    area: { front: [214, 150, 172, 97] },
  },
};

function ProductMockup({ product, surface, fabric, src, sleeves }: { product: Product; surface: Surface; fabric: string; src: string; sleeves?: { left?: string; right?: string } }) {
  const shape = SHAPES[product as Exclude<Product, "idcard">];
  const [vw, vh] = shape.view;
  const [x, y, w] = shape.area[surface]!;
  const s = PRODUCTS[product].surfaces[surface]!;
  const id = `shade-${product}-${surface}`;
  return (
    <div className="relative rounded-lg bg-[radial-gradient(ellipse_at_50%_40%,#ffffff,#eef3fa)] ring-1 ring-slate-200" style={{ aspectRatio: `${vw} / ${vh}` }}>
      <svg viewBox={`0 0 ${vw} ${vh}`} className="absolute inset-0 h-full w-full drop-shadow-[0_8px_14px_rgba(2,25,74,0.12)]">
        <path d={shape.path(surface)} fill={fabric} stroke={isLight(fabric) ? "#cbd5e1" : "none"} strokeWidth="2" />
        {shape.extra?.(fabric, surface)}
      </svg>
      <PrintFrame src={src} width={s.width} height={s.height} className="absolute" style={{ left: `${(x / vw) * 100}%`, top: `${(y / vh) * 100}%`, width: `${(w / vw) * 100}%` }} />
      {shape.sleeve &&
        (["left", "right"] as const).map((side) => {
          const url = sleeves?.[side];
          const sp = PRODUCTS[product].surfaces.leftSleeve;
          if (!url || !sp) return null;
          const [cx, cy, deg] = shape.sleeve!;
          const size = sp.inches[0] * 16; // the shirt is drawn at 16 units per inch
          const left = side === "left" ? cx : vw - cx;
          return (
            <PrintFrame
              key={side}
              src={url}
              width={sp.width}
              height={sp.height}
              className="absolute"
              style={{ left: `${((left - size / 2) / vw) * 100}%`, top: `${((cy - size / 2) / vh) * 100}%`, width: `${(size / vw) * 100}%`, transform: `rotate(${side === "left" ? deg : -deg}deg)` }}
            />
          );
        })}
      {/* soft fabric shading over the print */}
      <svg viewBox={`0 0 ${vw} ${vh}`} className="pointer-events-none absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id={id} x1="0" x2="1">
            <stop offset="0" stopColor="#000" stopOpacity=".07" />
            <stop offset=".3" stopColor="#000" stopOpacity="0" />
            <stop offset=".7" stopColor="#000" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <path d={shape.path(surface)} fill={`url(#${id})`} />
      </svg>
    </div>
  );
}

function IdCardMockup({ src, view }: { src: (s: Surface, repeat?: number) => string; view: "product" | "file" }) {
  const card = PRODUCTS.idcard.surfaces.front!;
  const lan = PRODUCTS.idcard.surfaces.lanyard!;
  const product = view === "product";
  return (
    <div className={`rounded-lg p-4 ${product ? "bg-[radial-gradient(ellipse_at_50%_30%,#ffffff,#eef3fa)] ring-1 ring-slate-200" : ""}`}>
      <div className="grid grid-cols-2 gap-5">
        {(["front", "back"] as const).map((s) => (
          <figure key={s} className="flex flex-col items-center">
            {product ? (
              <>
                {/* lanyard hook clipped into the slot of a clear sleeve; the card sits inside */}
                <span className="relative z-10 -mb-5 flex flex-col items-center">
                  <span className="h-4 w-1.5 rounded-full bg-slate-300" />
                  <span className="h-6 w-3 rounded-full border-[3px] border-slate-400" />
                </span>
                <div className="relative w-full max-w-64 rounded-[10px] bg-white/40 px-[5%] pb-[5%] pt-[13%] shadow-[0_10px_24px_rgba(2,25,74,0.16)] ring-1 ring-slate-300/80 backdrop-blur-[1px]">
                  <span className="absolute left-1/2 top-[4%] h-2 w-14 -translate-x-1/2 rounded-full bg-white ring-1 ring-slate-300" />
                  <span className="absolute left-[7%] top-[4%] h-2 w-2 rounded-full bg-white ring-1 ring-slate-300" />
                  <span className="absolute right-[7%] top-[4%] h-2 w-2 rounded-full bg-white ring-1 ring-slate-300" />
                  <div className="overflow-hidden rounded-[2px] shadow-[0_1px_3px_rgba(2,25,74,0.2)]">
                    <PrintFrame src={src(s)} width={card.width} height={card.height} />
                  </div>
                  <span className="pointer-events-none absolute inset-0 rounded-[10px] bg-[linear-gradient(125deg,rgba(255,255,255,0.45),transparent_35%,transparent_70%,rgba(255,255,255,0.25))]" />
                </div>
              </>
            ) : (
              <div className="relative w-full max-w-64 overflow-hidden rounded-md ring-1 ring-slate-200">
                <PrintFrame src={src(s)} width={card.width} height={card.height} />
              </div>
            )}
            <figcaption className="mt-1.5 text-[11px] text-slate-400">{s === "front" ? "Front" : "Back"} · 75 × 100 mm</figcaption>
          </figure>
        ))}
      </div>
      <figure className="mt-4">
        <div className={`overflow-hidden ${product ? "rounded-md shadow-[0_4px_10px_rgba(2,25,74,0.15)]" : "ring-1 ring-slate-200"}`}>
          <PrintFrame src={src("lanyard", 3)} width={lan.width * 3} height={lan.height} />
        </div>
        <figcaption className="mt-1.5 text-center text-[11px] text-slate-400">Lanyard · 20 mm strap (section shown)</figcaption>
      </figure>
    </div>
  );
}

function SponsorDialog({ sponsor, onClose, onSave }: { sponsor: Sponsor; onClose: () => void; onSave: (s: Sponsor) => void }) {
  const [draft, setDraft] = useState(sponsor);
  const [images, setImages] = useState<GFile[] | null>(null);
  useEffect(() => {
    fetchJson<{ files: GFile[] }>("/api/gallery?root=assets").then(
      (r) => setImages(r.files.filter((f) => f.kind === "image" && /^(logos|uploads|brands)\//.test(f.path) && !f.path.includes("/_old/"))),
      () => setImages([]),
    );
  }, []);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-navy/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="font-semibold text-navy">Lanyard sponsor</h2>
            <p className="text-xs text-slate-500">Shown on the lanyard and the ID cards. Upload new logos on the Gallery page.</p>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-navy"><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-600">
              Sponsor name
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`${input} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Label on the print
              <input value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} placeholder="Lanyard partner" className={`${input} mt-1`} />
            </label>
          </div>
          <div>
            <span className="text-xs font-medium text-slate-600">Logo</span>
            <div className="mt-1 grid grid-cols-4 gap-2">
              <button onClick={() => setDraft({ ...draft, logo: "" })} className={`grid h-16 place-items-center rounded-lg text-xs text-slate-500 ring-1 ${!draft.logo ? "ring-2 ring-brand" : "ring-slate-200 hover:ring-brand"}`}>No logo</button>
              {images === null && <p className="col-span-3 self-center text-xs text-slate-400">Loading…</p>}
              {images?.map((f) => (
                <button key={f.path} onClick={() => setDraft({ ...draft, logo: f.path })} title={f.path} className={`grid h-16 place-items-center rounded-lg bg-slate-50 p-2 ring-1 ${draft.logo === f.path ? "ring-2 ring-brand" : "ring-slate-200 hover:ring-brand"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/assets/${f.path}`} alt={f.name} loading="lazy" className="max-h-full max-w-full object-contain" />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave(draft)}>Save</Button>
        </div>
      </div>
    </div>
  );
}

/** The people with named cards: edit names, organisations and badge types, add or remove people, and what the QR holds. */
function PeopleDialog({ badges, onClose, onSave }: { badges: Badges; onClose: () => void; onSave: (b: Badges) => void }) {
  const [draft, setDraft] = useState(badges);
  const [filter, setFilter] = useState("");
  const set = (id: string, patch: Partial<Person>) => setDraft({ ...draft, people: draft.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const shown = draft.people.filter((p) => !filter || `${p.name} ${p.org} ${p.code}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-navy/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="font-semibold text-navy">Named ID cards</h2>
            <p className="text-xs text-slate-500">Each person&apos;s card is printed with their name and a QR code only they have, for check-in at the entrance. New people get a code when you save.</p>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-navy"><X size={18} /></button>
        </div>
        <div className="space-y-3 overflow-y-auto p-5">
          <label className="block text-xs font-medium text-slate-600">
            What each QR code holds
            <input value={draft.qrTemplate} onChange={(e) => setDraft({ ...draft, qrTemplate: e.target.value })} placeholder={DEFAULT_QR} className={`${input} mt-1 font-mono`} />
            <span className="mt-1 block font-normal text-slate-400">{"{code}"} is the person&apos;s code: leave it as {"{code}"} for the code alone, or put it in a link, e.g. https://example.org/check-in?c={"{code}"}, if the scanners open a check-in page. Ask the venue or check-in team which they need.</span>
          </label>
          <div className="flex items-center gap-2">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search names, organisations, codes" className={`${input} flex-1`} />
            <Button size="sm" onClick={() => setDraft({ ...draft, people: [{ id: Math.random().toString(36).slice(2, 10), name: "", org: "", type: "Attendee", code: "" }, ...draft.people] })}><Plus size={12} /> Add person</Button>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr><th className="py-1.5 pr-2">Name</th><th className="pr-2">Organisation</th><th className="pr-2">Badge type</th><th className="pr-2">Code</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1 pr-2"><input value={p.name} onChange={(e) => set(p.id, { name: e.target.value })} placeholder="Name" className={input} /></td>
                  <td className="pr-2"><input value={p.org} onChange={(e) => set(p.id, { org: e.target.value })} className={input} /></td>
                  <td className="pr-2">
                    <select value={p.type} onChange={(e) => set(p.id, { type: e.target.value as BadgeType })} className={input}>
                      {(Object.keys(BADGE_TYPES) as BadgeType[]).map((t) => <option key={t}>{t}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap pr-2 font-mono text-xs text-slate-600">{p.code || <span className="text-slate-400">on save</span>}</td>
                  <td><button onClick={() => setDraft({ ...draft, people: draft.people.filter((x) => x.id !== p.id) })} title="Remove" className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={5} className="py-6 text-center text-slate-500">{draft.people.length ? "No one matches." : "No one yet: import a CSV from ticketing or add people here."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <span className="text-xs text-slate-500">{draft.people.length} {draft.people.length === 1 ? "person" : "people"}</span>
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="accent" onClick={() => onSave(draft)}>Save</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
