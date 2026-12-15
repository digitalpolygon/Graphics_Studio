import { keys } from "./config";
import { storage } from "./storage";

/**
 * Token usage of every AI call, plus the latest plan limits the Claude CLI reports.
 * - data/usage-log.jsonl: one line per call (never pruned)
 * - data/usage-limits.json: the most recent 5-hour / weekly utilisation snapshot
 */
export type CallUsage = {
  /** generate · review · caption · attachments · check */
  kind: string;
  at: string;
  model?: string;
  /** Connection that answered (e.g. "Claude Code", "Gemini"). */
  provider?: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** What the call would cost at API list prices (not billed on a Claude subscription). */
  costUsd: number;
  durationMs: number;
};

export type LimitWindow = { utilization: number; resetsAt?: number };
export type Limits = {
  status?: string;
  fiveHour?: LimitWindow;
  sevenDay?: LimitWindow;
  /** When the CLI last reported these numbers. */
  updatedAt: string;
};

const LOG = `${keys.data}/usage-log.jsonl`;
const LIMITS = `${keys.data}/usage-limits.json`;

export const totalTokens = (u: Pick<CallUsage, "input" | "output" | "cacheRead" | "cacheWrite">) => u.input + u.output + u.cacheRead + u.cacheWrite;

export function sumUsage(list: CallUsage[] = []) {
  return list.reduce(
    (t, u) => ({
      calls: t.calls + 1,
      input: t.input + u.input,
      output: t.output + u.output,
      cacheRead: t.cacheRead + u.cacheRead,
      cacheWrite: t.cacheWrite + u.cacheWrite,
      costUsd: t.costUsd + u.costUsd,
      tokens: t.tokens + totalTokens(u),
    }),
    { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0, tokens: 0 },
  );
}

export const logCall = (u: CallUsage & { designId?: string }) => storage.append(LOG, JSON.stringify(u) + "\n");

export async function readLog(): Promise<(CallUsage & { designId?: string })[]> {
  return ((await storage.readText(LOG)) ?? "")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
}

/** Store the rate_limit_event the CLI emits (stream-json). */
export async function saveLimits(info: {
  status?: string;
  unifiedWindows?: { five_hour?: { utilization?: number; resetsAt?: number }; seven_day?: { utilization?: number; resetsAt?: number } };
}) {
  const w = info.unifiedWindows ?? {};
  const win = (x?: { utilization?: number; resetsAt?: number }) => (x && typeof x.utilization === "number" ? { utilization: x.utilization, resetsAt: x.resetsAt } : undefined);
  const prev = await getLimits();
  const next: Limits = {
    status: info.status ?? prev?.status,
    fiveHour: win(w.five_hour) ?? prev?.fiveHour,
    sevenDay: win(w.seven_day) ?? prev?.sevenDay,
    updatedAt: new Date().toISOString(),
  };
  await storage.write(LIMITS, JSON.stringify(next, null, 2));
}

export const getLimits = () => storage.readJson<Limits | null>(LIMITS, null);
