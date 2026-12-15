"use client";

import { Gauge, RefreshCw, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchJson, type CallUsage } from "@/lib/client";

type Totals = { calls: number; input: number; output: number; cacheRead: number; cacheWrite: number; costUsd: number; tokens: number };
type LimitWin = { utilization: number; resetsAt?: number };
export type UsageSummary = {
  limits: { status?: string; fiveHour?: LimitWin; sevenDay?: LimitWin; updatedAt: string } | null;
  today: Totals;
  week: Totals;
  allTime: Totals;
  perRequest: { tokens: number; costUsd: number } | null;
  posts: number;
  error?: string;
};

/** Fired by any screen after an AI call so the meters refresh. */
export const usageChanged = () => window.dispatchEvent(new Event("usage-changed"));

export const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const pct = (u: number) => `${Math.round(u * 100)}%`;
const total = (u: Pick<CallUsage, "input" | "output" | "cacheRead" | "cacheWrite">) => u.input + u.output + u.cacheRead + u.cacheWrite;

function resetText(epochSec?: number) {
  if (!epochSec) return "";
  const d = new Date(epochSec * 1000);
  const sameDay = d.toDateString() === new Date().toDateString();
  return `resets ${sameDay ? "" : d.toLocaleDateString(undefined, { weekday: "short" }) + " "}${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export function useUsage() {
  const [data, setData] = useState<UsageSummary | null>(null);
  const load = useCallback(() => fetchJson<UsageSummary>("/api/usage").then(setData).catch(() => {}), []);
  useEffect(() => {
    load();
    window.addEventListener("usage-changed", load);
    const t = setInterval(load, 60_000);
    return () => {
      window.removeEventListener("usage-changed", load);
      clearInterval(t);
    };
  }, [load]);
  return { data, load, setData };
}

/** Settings → Claude plan usage: 5-hour and weekly utilisation of your Claude plan, plus tokens used. */
export function UsagePanel() {
  const { data, setData } = useUsage();
  const [refreshing, setRefreshing] = useState(false);
  const l = data?.limits;

  async function refresh() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/usage", { method: "POST" });
      setData(await res.json());
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <div className="mb-4 flex items-center gap-2">
          <Gauge size={18} className="text-brand" />
          <h3 className="font-semibold text-navy">Plan limits</h3>
          {l && <span className="text-xs text-slate-400">as of {new Date(l.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
          <button
            onClick={refresh}
            disabled={refreshing}
            title="Check the latest numbers now (makes one tiny AI call)"
            className="ml-auto flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-brand hover:text-navy disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
        {l?.fiveHour || l?.sevenDay ? (
          <div className="grid gap-5 sm:grid-cols-2">
            <Bar label="5-hour limit" w={l.fiveHour} />
            <Bar label="Weekly limit" w={l.sevenDay} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Shown after your first AI request (or press Refresh).</p>
        )}
        {l?.status && l.status !== "allowed" && (
          <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-700">Limit reached, so new posts will fail until it resets.</p>
        )}
      </div>

      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          {([["Today", data.today], ["Last 7 days", data.week], ["All time", data.allTime]] as const).map(([label, t]) => (
            <div key={label} className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</div>
              <div className="mt-1 text-2xl font-bold text-navy">{fmtTokens(t.tokens)}</div>
              <div className="text-xs text-slate-500">tokens · {t.calls} AI call{t.calls === 1 ? "" : "s"}</div>
            </div>
          ))}
        </div>
      )}
      {data?.perRequest && (
        <p className="flex items-center gap-1.5 text-sm text-slate-600">
          <Zap size={14} className="text-accent" /> A request usually takes about <b>{fmtTokens(data.perRequest.tokens)}</b> tokens.
        </p>
      )}
      <p className="text-xs text-slate-500">
        On a Claude subscription, AI requests aren&apos;t billed separately but count towards these limits. The Create page also warns you when you get close to a limit.
      </p>
    </div>
  );
}

function Bar({ label, w }: { label: string; w?: LimitWin }) {
  if (!w) return null;
  const u = Math.min(1, w.utilization);
  const color = u >= 0.9 ? "bg-red-500" : u >= 0.7 ? "bg-orange-400" : "bg-emerald-500";
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="text-slate-500"><b className="text-navy">{pct(u)}</b> used · {pct(1 - u)} left</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, u * 100)}%` }} />
      </div>
      {w.resetsAt && <span className="text-xs text-slate-400">{resetText(w.resetsAt)}</span>}
    </div>
  );
}

const KIND: Record<string, string> = { generate: "Design", review: "Self-check", caption: "Caption", attachments: "Filing attachments", check: "Usage check", merch: "Print design" };

function breakdown(list: CallUsage[]) {
  return list
    .map((u) => `${KIND[u.kind] ?? u.kind}${u.provider ? ` (${u.provider}${u.model ? `, ${u.model}` : ""})` : ""}: ${total(u).toLocaleString()} tokens (${u.input.toLocaleString()} in, ${u.output.toLocaleString()} out, ${(u.cacheRead + u.cacheWrite).toLocaleString()} cached), ${Math.round(u.durationMs / 1000)}s`)
    .join("\n");
}

/** Small line under an AI reply: what that answer used. */
export function TurnUsage({ usage }: { usage?: CallUsage[] }) {
  if (!usage?.length) return null;
  const tokens = usage.reduce((n, u) => n + total(u), 0);
  return (
    <span title={breakdown(usage)} className="flex cursor-help items-center gap-1 text-[10px] text-slate-400">
      <Zap size={10} /> {fmtTokens(tokens)} tokens · {usage.map((u) => KIND[u.kind] ?? u.kind).join(" + ")}
      {[...new Set(usage.map((u) => u.provider).filter(Boolean))].length > 0 && <> · by {[...new Set(usage.map((u) => u.provider).filter(Boolean))].join(", ")}</>}
    </span>
  );
}

/** Total for the whole post (all requests, refinements, captions, file sorting). */
export function PostUsage({ usage, requests }: { usage?: CallUsage[]; requests: number }) {
  if (!usage?.length) return null;
  const tokens = usage.reduce((n, u) => n + total(u), 0);
  const cost = usage.reduce((n, u) => n + u.costUsd, 0);
  return (
    <span
      title={`${breakdown(usage)}\n\nAPI-equivalent cost: $${cost.toFixed(2)}. On a Claude subscription this isn't billed, but it counts towards your plan limits.`}
      className="flex cursor-help items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600"
    >
      <Zap size={11} /> {fmtTokens(tokens)} tokens · {requests} request{requests === 1 ? "" : "s"}
    </span>
  );
}

/** Shown above the send button: what the next request will likely cost and a warning near the limit. */
export function NextRequestHint() {
  const { data } = useUsage();
  if (!data) return null;
  const five = data.limits?.fiveHour;
  const week = data.limits?.sevenDay;
  const tight = [five && { name: "5-hour", w: five }, week && { name: "weekly", w: week }].filter(Boolean).find((x) => x!.w.utilization >= 0.8);
  if (!data.perRequest && !tight) return null;
  return (
    <p className={`mb-2 rounded-md px-2 py-1 text-[11px] ${tight ? "bg-amber-50 text-amber-800" : "text-slate-400"}`}>
      {data.perRequest && <>Each request uses about <b>{fmtTokens(data.perRequest.tokens)}</b> tokens. </>}
      {tight && (
        <>
          You&apos;ve used <b>{pct(tight.w.utilization)}</b> of your {tight.name} limit ({resetText(tight.w.resetsAt)}). Write a detailed request so it works the first time.
        </>
      )}
    </p>
  );
}
