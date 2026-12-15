"use client";

import { Zap } from "lucide-react";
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
    // no polling in background tabs
    const t = setInterval(() => !document.hidden && load(), 60_000);
    return () => {
      window.removeEventListener("usage-changed", load);
      clearInterval(t);
    };
  }, [load]);
  return { data, load };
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
