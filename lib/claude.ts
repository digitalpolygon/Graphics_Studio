import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./config";
import { logCall, saveLimits, type CallUsage } from "./usage";

const IMAGE: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
/** The API takes images up to 5 MB; bigger ones are left to the Read tool (which shrinks them). */
const MAX_INLINE = 3.7 * 1024 * 1024;

/** One stream-json user message: the prompt, then each image labelled with its path (the prompt refers to files by path). */
function userMessage(prompt: string, images: string[], toRead: string[]) {
  const note = `The files mentioned below${toRead.length ? " (except PDFs and other files you must open with the Read tool)" : ""} are attached to this message, each labelled with its path. Wherever the text says to read or look at one of them, look at the attachment.\n\n`;
  const content = [
    { type: "text", text: note + prompt },
    ...images.flatMap((f) => [
      { type: "text", text: `Attached file: ${f}` },
      { type: "image", source: { type: "base64", media_type: IMAGE[path.extname(f).toLowerCase()], data: fs.readFileSync(f).toString("base64") } },
    ]),
  ];
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}

/**
 * Runs the locally installed Claude Code CLI in print mode (uses your existing `claude` login, no API key).
 * Optional env: CLAUDE_BIN (default "claude"), CLAUDE_MODEL (default: the CLI's default model).
 */
export async function runClaude<T>(opts: {
  /** The full system prompt text. */
  system: string;
  prompt: string;
  schema: object;
  /**
   * Files to look at. Images go into the message itself (~2k tokens each; reading one with the Read tool costs ~28k,
   * because every tool step re-sends the whole conversation). PDFs and very large images are read with the Read tool.
   */
  files?: string[];
  timeoutMs?: number;
  /** Label for the usage log (generate, review, caption, attachments…) and the post it belongs to. */
  kind?: string;
  designId?: string;
  /** Override the model for this call (default: CLAUDE_MODEL or the CLI's default). */
  model?: string;
  /** Thinking effort (low … max). Most of a design call's time is thinking, so this is the main speed knob. */
  effort?: string;
}): Promise<{ output: T; usage: CallUsage }> {
  // The CLI takes the system prompt as a file.
  const systemFile = path.join(os.tmpdir(), `studio-prompt-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.md`);
  fs.writeFileSync(systemFile, opts.system);
  const files = (opts.files ?? []).filter((f) => fs.existsSync(f));
  const inline = files.filter((f) => IMAGE[path.extname(f).toLowerCase()] && fs.statSync(f).size <= MAX_INLINE);
  const toRead = files.filter((f) => !inline.includes(f));
  const args = [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--system-prompt-file", systemFile,
    "--json-schema", JSON.stringify(opts.schema),
    "--tools", toRead.length ? "Read" : "",
  ];
  if (toRead.length) args.push("--allowed-tools", "Read");
  if (inline.length) args.push("--input-format", "stream-json");
  const model = opts.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push("--model", model);
  if (opts.effort) args.push("--effort", opts.effort);

  // A design at high effort often thinks for 3–5 minutes; this only runs on a computer, so allow 15 by default.
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.CLAUDE_TIMEOUT_MS) || 900_000);
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(/* turbopackIgnore: true */ process.env.CLAUDE_BIN || "claude", args, { cwd: ROOT, env: process.env });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Claude timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the claude CLI (${e.message}). Is Claude Code installed and on PATH?`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 || out.includes('"type":"result"')) resolve(out);
      else reject(new Error(`claude exited with code ${code}: ${(err || out).slice(0, 800)}`));
    });
    child.stdin.end(inline.length ? userMessage(opts.prompt, inline, toRead) : opts.prompt);
  }).finally(() => {
    fs.rmSync(systemFile, { force: true });
  });

  // stream-json: one JSON object per line; the last "result" line carries the answer and token usage,
  // and "rate_limit_event" lines carry the plan's 5-hour / weekly utilisation.
  type Line = {
    type?: string;
    is_error?: boolean;
    result?: string;
    structured_output?: T;
    total_cost_usd?: number;
    usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
    modelUsage?: Record<string, unknown>;
    rate_limit_info?: Parameters<typeof saveLimits>[0];
  };
  const lines = stdout.split("\n").flatMap((l): Line[] => {
    try {
      return l.trim().startsWith("{") ? [JSON.parse(l)] : [];
    } catch {
      return [];
    }
  });
  for (const l of lines) if (l.type === "rate_limit_event" && l.rate_limit_info) await saveLimits(l.rate_limit_info);
  const res = lines.findLast((l) => l.type === "result");
  if (!res) throw new Error(`Claude returned no result: ${stdout.slice(0, 800)}`);

  const u = res.usage ?? {};
  const usage: CallUsage = {
    kind: opts.kind ?? "other",
    at: new Date().toISOString(),
    model: Object.keys(res.modelUsage ?? {})[0],
    input: u.input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    costUsd: res.total_cost_usd ?? 0,
    durationMs: Date.now() - started,
  };
  await logCall({ ...usage, designId: opts.designId });

  if (res.is_error) throw new Error(`Claude error: ${String(res.result).slice(0, 800)}`);
  let output = res.structured_output;
  if (!output && res.result) {
    const m = res.result.match(/\{[\s\S]*\}/);
    if (m) output = JSON.parse(m[0]) as T;
  }
  if (!output) throw new Error("Claude returned no structured output");
  return { output, usage };
}
