"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { fetchJson, type Effort, type Settings } from "@/lib/client";
import { SettingsIcon } from "lucide-react";
import { Button, PageLoading, SidePanel, SideItem, useToast } from "@/components/ui";
import Connections from "@/components/Connections";
import Backup from "@/components/Backup";
import { UsagePanel } from "@/components/Usage";

type SettingsResponse = {
  settings: Settings;
  creative: string;
  themes: string[];
};

const TABS = [
  { id: "output", label: "Sizes & export", hint: "Formats, variations, quality" },
  { id: "creative", label: "Creative mode", hint: "Extra instructions for ✦ Creative" },
  { id: "connections", label: "Connections", hint: "Claude, Gemini, ChatGPT and other AIs" },
  { id: "usage", label: "Claude plan usage", hint: "Plan limits and tokens used" },
  { id: "backup", label: "Backup & restore", hint: "Export or import everything (.studio.zip)" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const input = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none";

export default function SettingsPage() {
  const [res, setRes] = useState<SettingsResponse | null>(null);
  const [tab, setTab] = useState<Tab>("output");
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && TABS.some((x) => x.id === t)) setTab(t as Tab);
  }, []);
  const [draft, setDraft] = useState<SettingsResponse | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    fetchJson<SettingsResponse>("/api/settings").then((r) => {
      setRes(r);
      setDraft(structuredClone(r));
    });
  }, []);

  const dirty = useMemo(() => {
    if (!res || !draft) return {} as Record<Tab, boolean>;
    const j = JSON.stringify;
    return {
      creative: res.creative !== draft.creative,
      output: j(res.settings) !== j(draft.settings),
    } as Record<Tab, boolean>;
  }, [res, draft]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.values(dirty).some(Boolean)) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!res || !draft) return <PageLoading label="Loading settings…" />;
  const set = (patch: Partial<SettingsResponse>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  async function save() {
    if (!draft || !res) return;
    setSaving(true);
    setStatus(null);
    // each tab saves only its own part
    const body = tab === "creative" ? { creative: draft.creative } : { settings: draft.settings };
    try {
      const r = await fetchJson<SettingsResponse>("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setRes(r);
      // keep unsaved edits on other tabs
      setDraft((d) => (d ? { ...d, ...pick(r, tab) } : d));
      setStatus({ kind: "ok", text: "Saved. The next design will use it." });
      toast("Settings saved");
    } catch (e) {
      const msg = (e as Error).message.replace(/^\d+ /, "");
      setStatus({ kind: "err", text: (() => { try { return JSON.parse(msg).error; } catch { return msg; } })() });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen">
      <SidePanel icon={SettingsIcon} title="Settings" className="w-60">
        <div className="flex flex-col gap-1">
          {TABS.map((t) => (
            <SideItem
              key={t.id}
              on={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setStatus(null);
              }}
            >
              <span className="flex items-center justify-between text-sm font-medium">
                {t.label}
                {dirty[t.id] && <span className="h-2 w-2 rounded-full bg-accent" title="Unsaved changes" />}
              </span>
              <span className={`block text-[11px] ${tab === t.id ? "text-white/60" : "text-slate-400"}`}>{t.hint}</span>
            </SideItem>
          ))}
        </div>
      </SidePanel>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200/70 px-8 py-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-navy">{TABS.find((t) => t.id === tab)!.label}</h2>
            {status && <p className={`text-xs ${status.kind === "ok" ? "text-emerald-600" : "text-red-600"}`}>{status.text}</p>}
          </div>
          <div className={`flex items-center gap-2 ${tab === "connections" || tab === "usage" || tab === "backup" ? "hidden" : ""}`}>
            {dirty[tab] && (
              <Button onClick={() => setDraft((d) => (d ? { ...d, ...pick(res, tab) } : d))}>
                Discard
              </Button>
            )}
            <Button variant="accent" onClick={save} disabled={!dirty[tab] || saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </header>

        <div className="flex-1 p-8">
          {tab === "connections" && <Connections />}
          {tab === "usage" && <UsagePanel />}
          {tab === "backup" && <Backup />}
          {tab === "creative" && (
            <div className="max-w-4xl">
              <p className="mb-3 text-sm text-slate-600">
                Added on top of the design guidelines when you pick <b>✦ Creative</b> in the chat. Use it to describe how adventurous the AI may be.
              </p>
              <textarea
                value={draft.creative}
                onChange={(e) => set({ creative: e.target.value })}
                className="h-[70vh] w-full resize-none rounded-xl border border-slate-300 bg-white p-5 font-mono text-[13px] leading-6 focus:border-brand focus:outline-none"
              />
            </div>
          )}

          {tab === "output" && (
            <div className="max-w-4xl">
              <p className="mb-5 text-sm text-slate-600">
                These settings apply to every brand. A brand&apos;s logo, colours, fonts, details and guidelines are on the <Link href="/brands" className="text-brand hover:underline">Brands</Link> page.
              </p>
              <h3 className="mb-2 text-sm font-semibold text-navy">Sizes</h3>
              <table className="w-full overflow-hidden rounded-lg bg-white text-sm ring-1 ring-slate-200">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="p-2">Default</th>
                    <th className="p-2">Name</th>
                    <th className="p-2">Width (px)</th>
                    <th className="p-2">Height (px)</th>
                    <th className="p-2" title="Blog sizes are used only on the Blog posts page; social sizes everywhere else">Type</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody>
                  {draft.settings.sizes.map((z, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="p-2"><input type="radio" checked={draft.settings.defaultSize === z.id} disabled={z.kind === "blog"} onChange={() => setOut({ defaultSize: z.id })} /></td>
                      <td className="p-2"><input value={z.label} onChange={(e) => setSize(i, { label: e.target.value })} className={input} /></td>
                      <td className="p-2"><input type="number" value={z.width} onChange={(e) => setSize(i, { width: Number(e.target.value) })} className={input} /></td>
                      <td className="p-2"><input type="number" value={z.height} onChange={(e) => setSize(i, { height: Number(e.target.value) })} className={input} /></td>
                      <td className="p-2">
                        <select value={z.kind ?? ""} onChange={(e) => setSize(i, { kind: e.target.value === "blog" ? "blog" : undefined })} className={input}>
                          <option value="">Social</option>
                          <option value="blog">Blog</option>
                        </select>
                      </td>
                      <td className="p-2 text-right">
                        <button onClick={() => setOut({ sizes: draft.settings.sizes.filter((_, j) => j !== i) })} className="px-2 text-slate-400 hover:text-red-600">×</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                onClick={() => setOut({ sizes: [...draft.settings.sizes, { id: `size-${Date.now().toString(36)}`, label: "New size", width: 1080, height: 1080 }] })}
                className="mt-2 text-sm text-brand hover:underline"
              >
                + Add size
              </button>

              <h3 className="mb-2 mt-8 text-sm font-semibold text-navy">Variations produced for every request</h3>
              <p className="mb-2 text-xs text-slate-500">Each brand&apos;s light, dark and mixed looks are made from its colours.</p>
              <div className="flex gap-4">
                {draft.themes.map((t) => (
                  <label key={t} className="flex items-center gap-2 text-sm capitalize">
                    <input
                      type="checkbox"
                      checked={draft.settings.variations.includes(t)}
                      onChange={(e) => setOut({ variations: e.target.checked ? draft.themes.filter((x) => x === t || draft.settings.variations.includes(x)) : draft.settings.variations.filter((x) => x !== t) })}
                    />
                    {t}
                  </label>
                ))}
              </div>

              <h3 className="mb-2 mt-8 text-sm font-semibold text-navy">Export & AI</h3>
              <div className="grid max-w-xl grid-cols-2 gap-4">
                <label className="text-xs font-medium text-slate-600">
                  PNG/JPG resolution
                  <select value={draft.settings.exportScale} onChange={(e) => setOut({ exportScale: Number(e.target.value) })} className={`${input} mt-1`}>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>{n}× {n === 2 ? "(recommended)" : ""}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-600">
                  JPG quality ({draft.settings.jpgQuality})
                  <input type="range" min={60} max={100} value={draft.settings.jpgQuality} onChange={(e) => setOut({ jpgQuality: Number(e.target.value) })} className="mt-2 w-full" />
                </label>
                <label className="col-span-2 flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="mt-1" checked={draft.settings.selfReview !== false} onChange={(e) => setOut({ selfReview: e.target.checked })} />
                  <span>
                    <b>AI self-check</b>: after generating, the AI looks at screenshots plus the accessibility audit and fixes problems before you see the result.
                    <span className="block text-xs text-slate-500">Better results; roughly doubles generation time. Turn off for quick drafts.</span>
                  </span>
                </label>
                {(["generate", "review"] as const).map((k) => (
                  <label key={k} className="text-xs font-medium text-slate-600">
                    {k === "generate" ? "Design thinking (Claude Code)" : "Self-check thinking (Claude Code)"}
                    <select
                      value={draft.settings.effort?.[k] ?? ""}
                      onChange={(e) => setOut({ effort: { ...draft.settings.effort, [k]: (e.target.value || undefined) as Effort | undefined } })}
                      className={`${input} mt-1`}
                    >
                      <option value="">CLI default</option>
                      {(["low", "medium", "high", "xhigh", "max"] as const).map((v) => (
                        <option key={v} value={v}>{v}{v === (k === "generate" ? "high" : "medium") ? " (recommended)" : ""}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <p className="col-span-2 -mt-2 text-xs text-slate-500">Most of the wait is the AI thinking. Lower = faster, higher = more careful designs.</p>
              </div>
            </div>
          )}
        </div>
      </section>

    </div>
  );

  function setOut(patch: Partial<Settings>) {
    set({ settings: { ...draft!.settings, ...patch } });
  }
  function setSize(i: number, patch: Partial<Settings["sizes"][number]>) {
    setOut({ sizes: draft!.settings.sizes.map((z, j) => (j === i ? { ...z, ...patch } : z)) });
  }
}

/** The saved values of one tab, keeping the draft's other tabs. */
function pick(r: SettingsResponse, tab: Tab): Partial<SettingsResponse> {
  return tab === "creative" ? { creative: r.creative } : { settings: structuredClone(r.settings) };
}
