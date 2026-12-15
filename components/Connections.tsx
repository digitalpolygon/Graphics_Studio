"use client";

import { ArrowDown, ArrowUp, CheckCircle2, ExternalLink, KeyRound, Loader2, Plus, PlugZap, RefreshCw, Sparkles, Trash2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, useConfirm, useToast } from "./ui";
import { fetchJson } from "@/lib/client";

type Provider = "claude-code" | "anthropic" | "openai" | "gemini" | "openai-compatible";
type Conn = {
  id: string;
  provider: Provider;
  label: string;
  apiKey?: string;
  model: string;
  baseUrl?: string;
  enabled: boolean;
  lastTest?: { ok: boolean; at: string; message: string };
  clearKey?: boolean;
};
type ProviderInfo = { name: string; needsKey: boolean; keyUrl?: string; keyEnv?: string; defaultBaseUrl?: string };
type Res = { connections: Conn[]; fallback: boolean; envKeys: string[]; providers: Record<Provider, ProviderInfo> };

const DOT: Record<Provider, string> = { "claude-code": "bg-[#D97757]", anthropic: "bg-[#D97757]", openai: "bg-slate-900", gemini: "bg-gradient-to-br from-blue-500 to-purple-500", "openai-compatible": "bg-slate-400" };
const HINT: Partial<Record<Provider, string>> = {
  "claude-code": "Uses the Claude Code login on this computer. No API key needed. It counts towards your Claude plan limits.",
  anthropic: "Pay-as-you-go Claude through the Anthropic API. This is separate from your Claude Code plan, so it keeps working when Claude Code hits its limit.",
  openai: "ChatGPT models through the OpenAI API (pay-as-you-go). A ChatGPT Plus subscription doesn't include API use.",
  gemini: "Google Gemini. A free key from Google AI Studio works, with daily limits.",
  "openai-compatible": "Any service with an OpenAI-style API: OpenRouter, DeepSeek, Groq, Mistral, or Ollama on this computer (http://localhost:11434/v1).",
};

/** Settings → Connections: which AIs the app may use, their keys and models, and the order they're tried in. */
export default function Connections() {
  const toast = useToast();
  const confirm = useConfirm();
  const [res, setRes] = useState<Res | null>(null);
  const [draft, setDraft] = useState<Conn[]>([]);
  const [fallback, setFallback] = useState(true);
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);

  const load = (r: Res) => {
    setRes(r);
    setDraft(r.connections);
    setFallback(r.fallback);
  };
  useEffect(() => {
    fetchJson<Res>("/api/connections").then(load);
  }, []);

  const dirty = !!res && (JSON.stringify(draft) !== JSON.stringify(res.connections) || fallback !== res.fallback);
  const set = (id: string, patch: Partial<Conn>) => setDraft((d) => d.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const n = [...d];
      [n[i], n[i + by]] = [n[i + by], n[i]];
      return n;
    });

  async function save(list = draft): Promise<Res | null> {
    setBusy("save");
    try {
      const r = await fetchJson<Res>("/api/connections", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connections: list, fallback }) });
      load(r);
      return r;
    } catch (e) {
      toast(`Couldn't save: ${(e as Error).message}`, "err");
      return null;
    } finally {
      setBusy("");
    }
  }

  async function loadModels(c: Conn) {
    if (dirty && !(await save())) return;
    setBusy(`models-${c.id}`);
    try {
      const r = await fetchJson<{ models: string[] }>("/api/connections/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id }) });
      setModels((m) => ({ ...m, [c.id]: r.models }));
      if (!r.models.length) toast("No models found for this key", "err");
    } catch (e) {
      toast(`Couldn't load models: ${(e as Error).message.replace(/^\d+ /, "")}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function test(c: Conn) {
    if (dirty && !(await save())) return;
    setBusy(`test-${c.id}`);
    try {
      const r = await fetchJson<{ ok: boolean; message: string }>("/api/connections/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id }) });
      toast(`${c.label}: ${r.message}`, r.ok ? "ok" : "err");
      load(await fetchJson<Res>("/api/connections"));
    } finally {
      setBusy("");
    }
  }

  async function add(provider: Provider) {
    setAdding(false);
    const info = res!.providers[provider];
    const c: Conn = { id: Math.random().toString(16).slice(2, 10), provider, label: info.name.replace(/ \(.*\)$/, ""), model: "", enabled: true, baseUrl: provider === "openai-compatible" ? "" : undefined };
    setDraft((d) => [...d, c]);
  }

  async function remove(c: Conn) {
    const ok = await confirm({ title: `Remove the ${c.label} connection?`, body: <>Its API key is deleted from this computer. Posts it made aren&apos;t affected.</>, confirmLabel: "Remove", danger: true });
    if (ok) await save(draft.filter((x) => x.id !== c.id));
  }

  if (!res) return <p className="text-slate-500">Loading…</p>;
  const usable = (c: Conn) => c.enabled && (!res.providers[c.provider].needsKey || !!c.apiKey) && (c.provider === "claude-code" || !!c.model);

  return (
    <div className="max-w-4xl">
      <div className="mb-6 rounded-xl bg-blue-50 p-4 text-sm text-slate-700">
        <p className="mb-2 flex items-center gap-2 font-semibold text-navy"><Sparkles size={16} /> Every AI gets the same design brief</p>
        <ul className="ml-5 list-disc space-y-1">
          <li><b>What every AI receives:</b> your design guidelines, brand colours and fonts, the building blocks, the template library and your ⭐ <b>favourite posts</b> as real examples. That way Gemini or ChatGPT design in the same style as Claude.</li>
          <li><b>Checks on every answer:</b> each answer goes through the brand guard (palette and fonts only) and the accessibility check. The same AI then looks at screenshots of its own result and fixes problems. If the answer isn&apos;t usable, the app asks once more.</li>
          <li><b>Favourites:</b> star your best posts on the Create page (☆ next to the title). They become the examples every AI matches.</li>
        </ul>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-navy">Connected AIs <span className="font-normal text-slate-500">(tried top to bottom)</span></h3>
        <div className="relative flex gap-2">
          <Button onClick={() => setAdding((a) => !a)}><Plus size={15} /> Add AI</Button>
          {adding && (
            <div className="absolute right-0 top-11 z-20 w-72 rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
              {(Object.keys(res.providers) as Provider[]).filter((p) => p !== "claude-code" || !draft.some((c) => c.provider === "claude-code")).map((p) => (
                <button key={p} onClick={() => add(p)} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <span className={`h-3 w-3 shrink-0 rounded-full ${DOT[p]}`} /> {res.providers[p].name}
                </button>
              ))}
            </div>
          )}
          <Button variant="accent" onClick={() => save()} disabled={!dirty || busy === "save"}>{busy === "save" ? "Saving…" : "Save"}</Button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {draft.map((c, i) => {
          const info = res.providers[c.provider];
          const fromEnv = info.keyEnv && res.envKeys.includes(info.keyEnv);
          const list = models[c.id];
          return (
            <div key={c.id} className={`rounded-xl bg-white p-4 shadow-sm ring-1 ${usable(c) ? "ring-slate-200" : "ring-slate-200 opacity-80"}`}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">{i + 1}</span>
                <span className={`h-3 w-3 rounded-full ${DOT[c.provider]}`} />
                <input value={c.label} onChange={(e) => set(c.id, { label: e.target.value })} className="w-48 rounded-md border border-transparent px-2 py-1 font-semibold text-navy hover:border-slate-200 focus:border-brand focus:outline-none" />
                <span className="text-xs text-slate-500">{info.name}</span>
                <span className="ml-auto flex items-center gap-1">
                  {c.lastTest && (
                    <span title={`${c.lastTest.message} · ${new Date(c.lastTest.at).toLocaleString()}`} className={`mr-2 flex items-center gap-1 text-xs ${c.lastTest.ok ? "text-emerald-700" : "text-red-600"}`}>
                      {c.lastTest.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />} {c.lastTest.ok ? "Working" : "Failed"}
                    </span>
                  )}
                  <label className="mr-2 flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" checked={c.enabled} onChange={(e) => set(c.id, { enabled: e.target.checked })} /> On
                  </label>
                  <button disabled={i === 0} onClick={() => move(i, -1)} title="Try earlier" className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={15} /></button>
                  <button disabled={i === draft.length - 1} onClick={() => move(i, 1)} title="Try later" className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={15} /></button>
                  <button onClick={() => remove(c)} title="Remove" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button>
                </span>
              </div>
              {HINT[c.provider] && <p className="mt-2 text-xs text-slate-500">{HINT[c.provider]}</p>}

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {c.provider === "openai-compatible" && (
                  <label className="text-xs sm:col-span-2">
                    <span className="mb-1 block font-semibold uppercase tracking-wide text-slate-500">API address</span>
                    <input value={c.baseUrl ?? ""} onChange={(e) => set(c.id, { baseUrl: e.target.value })} placeholder="https://openrouter.ai/api/v1" className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </label>
                )}
                {info.needsKey && (
                  <label className="text-xs">
                    <span className="mb-1 flex items-center justify-between font-semibold uppercase tracking-wide text-slate-500">
                      API key
                      {info.keyUrl && <a href={info.keyUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-normal normal-case text-brand hover:underline">Get a key <ExternalLink size={11} /></a>}
                    </span>
                    <span className="flex gap-1.5">
                      <input
                        type="password"
                        autoComplete="off"
                        value={c.apiKey ?? ""}
                        onChange={(e) => set(c.id, { apiKey: e.target.value, clearKey: false })}
                        placeholder={fromEnv ? `Using ${info.keyEnv} from .env.local` : "Paste your key"}
                        className="min-w-0 flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                      />
                      {c.apiKey && <button onClick={() => set(c.id, { apiKey: "", clearKey: true })} title="Remove key" className="rounded-md border border-slate-300 px-2 text-slate-500 hover:text-red-600"><KeyRound size={14} /></button>}
                    </span>
                  </label>
                )}
                <label className="text-xs">
                  <span className="mb-1 flex items-center justify-between font-semibold uppercase tracking-wide text-slate-500">
                    Model
                    {c.provider !== "claude-code" && (
                      <button onClick={() => loadModels(c)} disabled={!!busy || (info.needsKey && !c.apiKey)} className="flex items-center gap-1 font-normal normal-case text-brand hover:underline disabled:opacity-40">
                        {busy === `models-${c.id}` ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} Load models
                      </button>
                    )}
                  </span>
                  {c.provider === "claude-code" ? (
                    <select value={c.model} onChange={(e) => set(c.id, { model: e.target.value })} className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                      <option value="">Claude Code default</option>
                      <option value="opus">Opus (best quality)</option>
                      <option value="sonnet">Sonnet (faster, uses less of your limit)</option>
                      <option value="haiku">Haiku (fastest, simple posts only)</option>
                    </select>
                  ) : (
                    <>
                      <input list={`models-${c.id}`} value={c.model} onChange={(e) => set(c.id, { model: e.target.value })} placeholder={list ? "Pick or type a model" : "Press “Load models”, or type a model id"} className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-sm" />
                      <datalist id={`models-${c.id}`}>{list?.map((m) => <option key={m} value={m} />)}</datalist>
                      {list && <span className="mt-1 block text-slate-400">{list.length} models available. Use the most capable one for best designs.</span>}
                    </>
                  )}
                </label>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" onClick={() => test(c)} disabled={!!busy || (info.needsKey && !c.apiKey) || (c.provider !== "claude-code" && !c.model)}>
                  {busy === `test-${c.id}` ? <Loader2 size={13} className="animate-spin" /> : <PlugZap size={13} />} Test connection
                </Button>
                {c.lastTest && !c.lastTest.ok && <span className="truncate text-xs text-red-600" title={c.lastTest.message}>{c.lastTest.message}</span>}
              </div>
            </div>
          );
        })}
      </div>

      <label className="mt-5 flex items-start gap-2.5 rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
        <input type="checkbox" checked={fallback} onChange={(e) => setFallback(e.target.checked)} className="mt-1" />
        <span>
          <b className="text-navy">If an AI fails, try the next one automatically</b>
          <span className="block text-xs text-slate-500">
            For example, when Claude Code reaches its limit, the post is made with the next connection, and the chat tells you which AI made it. You can also pick the AI for each request on the Create page.
          </span>
        </span>
      </label>
      <p className="mt-3 text-xs text-slate-400">
        Keys are stored in <code>data/connections.json</code> (on Vercel: in the app&apos;s private blob storage). They&apos;re never shown again in full. Backups include them. You can also put them in <code>.env.local</code> (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY).
      </p>
    </div>
  );
}
