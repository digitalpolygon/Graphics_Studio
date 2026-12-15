import { promptKey } from "@/lib/config";
import { systemText } from "@/lib/ai";
import { runClaude } from "@/lib/claude";
import { listDesigns } from "@/lib/designs";
import { getLimits, readLog, sumUsage } from "@/lib/usage";

export const runtime = "nodejs";
export const maxDuration = 120;

/** GET: plan limits (as last reported by the CLI) plus token totals for today, the last 7 days and per post. */
export async function GET() {
  return Response.json(await summary());
}

/** POST: refresh the plan limits with a tiny Haiku call (uses a very small amount of your plan). */
export async function POST() {
  try {
    await runClaude<{ ok: boolean }>({
      system: await systemText({ systemPrompt: promptKey("caption-system.md") }),
      prompt: 'Ignore the system prompt and answer {"ok": true}.',
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      model: "haiku",
      kind: "check",
      timeoutMs: 60_000,
    });
    return Response.json(await summary());
  } catch (e) {
    return Response.json({ error: (e as Error).message, ...(await summary()) }, { status: 500 });
  }
}

async function summary() {
  const log = await readLog();
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekAgo = now.getTime() - 7 * 864e5;
  const posts = (await listDesigns()).length;
  // Average per AI message (generate + self-check together), the usual cost of one request in the chat.
  const turns = log.filter((u) => u.kind === "generate").length;
  const genAndReview = sumUsage(log.filter((u) => u.kind === "generate" || u.kind === "review"));
  return {
    limits: await getLimits(),
    today: sumUsage(log.filter((u) => Date.parse(u.at) >= startOfDay)),
    week: sumUsage(log.filter((u) => Date.parse(u.at) >= weekAgo)),
    allTime: sumUsage(log),
    perRequest: turns ? { tokens: Math.round(genAndReview.tokens / turns), costUsd: genAndReview.costUsd / turns } : null,
    posts,
  };
}
