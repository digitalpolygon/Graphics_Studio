import fs from "node:fs";
import path from "node:path";
import { runClaude } from "./claude";
import { promptKey } from "./config";
import { PROVIDERS, connectionOrder, getConnections, type Connection } from "./connections";
import { hosted } from "./host";
import { storage } from "./storage";
import { logCall, type CallUsage } from "./usage";

/**
 * One entry point for every AI call (design, self-check, captions, file sorting).
 * Every provider gets the same system prompt, the same context (guidelines, brand, templates, favourite designs)
 * and the same JSON schema, and its answer goes through the same brand guard + accessibility check afterwards,
 * so designs look the same whichever AI made them.
 */
export type AIOptions = {
  /** Storage key of the system prompt, e.g. promptKey("generate-system.md"). */
  systemPrompt: string;
  /** Storage key of extra instructions appended to it (e.g. creative mode). */
  appendSystemPrompt?: string;
  prompt: string;
  schema: object;
  /** Absolute paths of files the AI should look at (screenshots, photos, PDFs). */
  files?: string[];
  timeoutMs?: number;
  kind?: string;
  designId?: string;
  /** Connection id to use first (Create page picker). Default: the first enabled connection. */
  connectionId?: string;
  /** Thinking effort for Claude Code (other providers ignore it). */
  effort?: string;
};

export type AIResult<T> = { output: T; usage: CallUsage; connection: Connection; notes: string[] };

export async function runAI<T>(opts: AIOptions): Promise<AIResult<T>> {
  const order = await connectionOrder(opts.connectionId);
  if (!order.length)
    throw new Error(hosted
      ? "No AI is connected for this site. Claude Code only works on your own computer: add a Claude (Anthropic API) connection in Settings → Connections, or set ANTHROPIC_API_KEY for this environment."
      : "No AI is connected. Add one in Settings → Connections.");
  const notes: string[] = [];
  let lastError: Error | null = null;
  for (const conn of order) {
    try {
      const res = await runWith<T>(conn, opts);
      if (lastError) notes.push(`${order[0].label} couldn't answer (${short(lastError.message)}), so ${conn.label} made this instead.`);
      return { ...res, connection: conn, notes };
    } catch (e) {
      lastError = e as Error;
      console.error(`[ai] ${conn.label} failed:`, lastError.message);
    }
  }
  throw new Error(order.length > 1 ? `Every connected AI failed. Last error (${order.at(-1)!.label}): ${lastError?.message}` : lastError!.message);
}

const short = (m: string) => m.replace(/\s+/g, " ").slice(0, 120);

/** The system prompt (plus any appended instructions) as one text. */
export async function systemText(opts: Pick<AIOptions, "systemPrompt" | "appendSystemPrompt">) {
  const parts = await Promise.all([opts.systemPrompt, opts.appendSystemPrompt].filter((k): k is string => !!k).map(async (k) => {
    const text = await storage.readText(k);
    if (text === null) throw new Error(`Missing prompt file ${k}`);
    return text;
  }));
  return parts.join("\n\n");
}

async function runWith<T>(conn: Connection, opts: AIOptions): Promise<{ output: T; usage: CallUsage }> {
  if (conn.provider === "claude-code") {
    const r = await runClaude<T>({
      system: await systemText(opts),
      prompt: opts.prompt,
      schema: opts.schema,
      files: opts.files,
      timeoutMs: opts.timeoutMs,
      kind: opts.kind,
      designId: opts.designId,
      model: conn.model || undefined,
      effort: opts.effort,
    });
    r.usage.provider = conn.label;
    return r;
  }

  const system = await systemText(opts);
  const files = (opts.files ?? []).filter((f) => fs.existsSync(f));
  const prompt =
    (files.length
      ? `Note: you can't open files by path. The files mentioned below are attached to this message, in this order:\n${files.map((f, i) => `${i + 1}. ${f}`).join("\n")}\nWherever the text says to "read" or "look at" a file, look at the matching attachment.\n\n`
      : "") +
    opts.prompt +
    `\n\nAnswer with ONE JSON object that matches this JSON schema exactly (no markdown fences, no extra text):\n${JSON.stringify(opts.schema)}`;

  const started = Date.now();
  // Claude Code thinks before it answers; ask the API for the same on design work (Settings → effort, default high)
  const effort = opts.effort ?? (opts.kind === "generate" || opts.kind === "review" || opts.kind === "merch" ? "high" : undefined);
  let raw = await call(conn, system, prompt, files, opts.schema, opts.timeoutMs, effort);
  let output = parseJson<T>(raw.text, opts.schema);
  // Weaker models sometimes return broken or incomplete JSON: give them one chance to correct it.
  if (output.error) {
    const retry = await call(
      conn,
      system,
      `${prompt}\n\n---\nYour previous answer could not be used: ${output.error}\nPrevious answer (first 2000 characters):\n${raw.text.slice(0, 2000)}\n\nReturn the complete, corrected JSON object only.`,
      files,
      opts.schema,
      opts.timeoutMs,
      effort,
    );
    raw = { text: retry.text, usage: sum(raw.usage, retry.usage) };
    output = parseJson<T>(retry.text, opts.schema);
  }
  const usage: CallUsage = {
    kind: opts.kind ?? "other",
    at: new Date().toISOString(),
    model: conn.model,
    provider: conn.label,
    ...raw.usage,
    costUsd: 0,
    durationMs: Date.now() - started,
  };
  await logCall({ ...usage, designId: opts.designId });
  if (output.error) throw new Error(`${conn.label} didn't return a usable design (${output.error})`);
  return { output: output.value!, usage };
}

type Tokens = Pick<CallUsage, "input" | "output" | "cacheRead" | "cacheWrite">;
type Raw = { text: string; usage: Tokens };
const sum = (a: Tokens, b: Tokens): Tokens => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite });

// ---------------------------------------------------------------- files

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf", ".svg": "image/svg+xml" };
const MAX_FILE = 18 * 1024 * 1024;

type Part = { kind: "image" | "pdf"; mime: string; b64: string; name: string } | { kind: "text"; text: string };
function filesToParts(files: string[]): Part[] {
  return files.flatMap((f): Part[] => {
    const mime = MIME[path.extname(f).toLowerCase()];
    const name = path.basename(f);
    if (!mime) return [];
    if (mime === "image/svg+xml") return [{ kind: "text", text: `Attached SVG file ${name}:\n${fs.readFileSync(f, "utf8").slice(0, 20000)}` }];
    const buf = fs.readFileSync(f);
    if (buf.length > MAX_FILE) return [{ kind: "text", text: `(The file ${name} is too large to attach; skip it.)` }];
    return [{ kind: mime === "application/pdf" ? "pdf" : "image", mime, b64: buf.toString("base64"), name }];
  });
}

// ---------------------------------------------------------------- providers

async function http(url: string, init: RequestInit & { timeoutMs?: number }): Promise<Record<string, unknown>> {
  // on Vercel the whole request stops at 300 s, so give up just before that with a clear message; a computer waits longer
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? (process.env.VERCEL ? 285_000 : 900_000)) });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const err = (json.error as { message?: string } | undefined)?.message ?? text.slice(0, 300);
    const e = new Error(`${res.status} ${err}`);
    (e as Error & { status?: number }).status = res.status;
    throw e;
  }
  return json;
}

// Only "OpenAI-compatible" connections have their own address: the Claude, ChatGPT and Gemini keys always go to their
// provider (a changed address could otherwise send the key anywhere).
const base = (c: Connection) => ((c.provider === "openai-compatible" ? c.baseUrl?.trim() : "") || PROVIDERS[c.provider].defaultBaseUrl || "").replace(/\/$/, "");

async function call(conn: Connection, system: string, prompt: string, files: string[], schema: object, timeoutMs?: number, effort?: string): Promise<Raw> {
  const parts = filesToParts(files);
  if (conn.provider === "anthropic") return anthropic(conn, system, prompt, parts, schema, timeoutMs, effort);
  if (conn.provider === "gemini") return gemini(conn, system, prompt, parts, schema, timeoutMs);
  return openai(conn, system, prompt, parts, schema, timeoutMs);
}

async function anthropic(conn: Connection, system: string, prompt: string, parts: Part[], schema: object, timeoutMs?: number, effort?: string): Promise<Raw> {
  const content = [
    ...parts.map((p) =>
      p.kind === "text"
        ? { type: "text", text: p.text }
        : p.kind === "pdf"
          ? { type: "document", source: { type: "base64", media_type: p.mime, data: p.b64 } }
          : { type: "image", source: { type: "base64", media_type: p.mime, data: p.b64 } },
    ),
    { type: "text", text: `${prompt}\n\nGive your answer by calling the submit tool.` },
  ];
  const body = {
    model: conn.model,
    max_tokens: 32000,
    system,
    messages: [{ role: "user", content }],
    // the submit tool carries the schema-shaped answer; current models don't accept a forced tool choice, and an answer
    // given as plain text still goes through parseJson (and its one retry)
    tools: [{ name: "submit", description: "Submit the answer.", input_schema: schema }],
    tool_choice: { type: "auto" },
  };
  const send = (b: object) =>
    http(`${base(conn)}/v1/messages`, {
      method: "POST",
      timeoutMs,
      headers: { "content-type": "application/json", "x-api-key": conn.apiKey!, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(b),
    });
  let j: Record<string, unknown>;
  try {
    // think first, like Claude Code does (most of a good design is the thinking)
    j = await send({ ...body, thinking: { type: "adaptive" }, ...(effort ? { output_config: { effort } } : {}) });
  } catch (e) {
    // older models don't take adaptive thinking or effort: ask again without them
    if ((e as { status?: number }).status !== 400 || !/thinking|effort|output_config/i.test((e as Error).message)) throw e;
    j = await send(body);
  }
  if (j.stop_reason === "refusal") throw new Error("Claude declined this request");
  const blocks = (j.content as { type: string; input?: unknown; text?: string }[]) ?? [];
  const tool = blocks.find((b) => b.type === "tool_use");
  const u = (j.usage ?? {}) as Record<string, number>;
  return {
    text: tool ? JSON.stringify(tool.input) : blocks.map((b) => (b.type === "text" ? b.text ?? "" : "")).join(""),
    usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 },
  };
}

async function openai(conn: Connection, system: string, prompt: string, parts: Part[], schema: object, timeoutMs?: number): Promise<Raw> {
  const content = [
    ...parts.map((p) =>
      p.kind === "text"
        ? { type: "text", text: p.text }
        : p.kind === "pdf"
          ? { type: "file", file: { filename: p.name, file_data: `data:${p.mime};base64,${p.b64}` } }
          : { type: "image_url", image_url: { url: `data:${p.mime};base64,${p.b64}` } },
    ),
    { type: "text", text: prompt },
  ];
  const body = (format: object | undefined) =>
    JSON.stringify({
      model: conn.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content },
      ],
      ...(format ? { response_format: format } : {}),
    });
  const headers = { "content-type": "application/json", authorization: `Bearer ${conn.apiKey}` };
  const url = `${base(conn)}/chat/completions`;
  // Strongest JSON mode first; OpenAI-compatible services that don't support it get simpler modes.
  const formats = [{ type: "json_schema", json_schema: { name: "answer", schema, strict: false } }, { type: "json_object" }, undefined];
  let j: Record<string, unknown> | null = null;
  for (const f of formats) {
    try {
      j = await http(url, { method: "POST", headers, body: body(f), timeoutMs });
      break;
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status !== 400 && status !== 422) throw e;
      if (f === undefined) throw e;
    }
  }
  const choice = ((j!.choices as { message?: { content?: string; refusal?: string } }[]) ?? [])[0]?.message;
  if (choice?.refusal) throw new Error(`refused: ${choice.refusal}`);
  const u = (j!.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
  return { text: choice?.content ?? "", usage: { input: (u.prompt_tokens ?? 0) - cached, output: u.completion_tokens ?? 0, cacheRead: cached, cacheWrite: 0 } };
}

async function gemini(conn: Connection, system: string, prompt: string, parts: Part[], schema: object, timeoutMs?: number): Promise<Raw> {
  const contents = [
    {
      role: "user",
      parts: [...parts.map((p) => (p.kind === "text" ? { text: p.text } : { inlineData: { mimeType: p.mime, data: p.b64 } })), { text: prompt }],
    },
  ];
  const url = `${base(conn)}/models/${encodeURIComponent(conn.model.replace(/^models\//, ""))}:generateContent`;
  const headers = { "content-type": "application/json", "x-goog-api-key": conn.apiKey! };
  const body = (withSchema: boolean) =>
    JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { responseMimeType: "application/json", ...(withSchema ? { responseJsonSchema: schema } : {}), maxOutputTokens: 32768 },
    });
  let j: Record<string, unknown>;
  try {
    j = await http(url, { method: "POST", headers, body: body(true), timeoutMs });
  } catch (e) {
    // older models / schema features not supported: JSON mode with the schema in the prompt only
    if ((e as { status?: number }).status !== 400) throw e;
    j = await http(url, { method: "POST", headers, body: body(false), timeoutMs });
  }
  const cand = ((j.candidates as { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]) ?? [])[0];
  if (!cand?.content) throw new Error(`no answer (${cand?.finishReason ?? (j.promptFeedback as { blockReason?: string })?.blockReason ?? "empty"})`);
  const u = (j.usageMetadata ?? {}) as Record<string, number>;
  const cached = u.cachedContentTokenCount ?? 0;
  return {
    text: (cand.content.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""),
    usage: { input: (u.promptTokenCount ?? 0) - cached, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cacheRead: cached, cacheWrite: 0 },
  };
}

// ---------------------------------------------------------------- JSON

/** Pull the JSON object out of a reply (tolerates code fences / chatter) and check the schema's required fields. */
function parseJson<T>(text: string, schema: object): { value?: T; error?: string } {
  const s = text.replace(/^﻿/, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end <= start) return { error: "the answer contained no JSON object" };
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(s.slice(start, end + 1));
  } catch (e) {
    return { error: `invalid JSON (${(e as Error).message})` };
  }
  const sch = schema as { required?: string[]; properties?: Record<string, { type?: string; enum?: string[] }> };
  const missing = (sch.required ?? []).filter((k) => value[k] === undefined || value[k] === null);
  if (missing.length) return { error: `missing required field(s): ${missing.join(", ")}` };
  for (const [k, p] of Object.entries(sch.properties ?? {})) {
    if (p.enum && value[k] !== undefined && !p.enum.includes(String(value[k]))) return { error: `"${k}" must be one of ${p.enum.join(", ")}` };
  }
  return { value: value as T };
}

// ---------------------------------------------------------------- settings helpers

/** Models the key can use, newest-looking first (for the model picker). */
export async function listModels(conn: Connection): Promise<string[]> {
  if (conn.provider === "claude-code") return ["", "opus", "sonnet", "haiku"];
  if (conn.provider === "anthropic") {
    const j = await http(`${base(conn)}/v1/models?limit=100`, { headers: { "x-api-key": conn.apiKey!, "anthropic-version": "2023-06-01" }, timeoutMs: 20_000 });
    return ((j.data as { id: string }[]) ?? []).map((m) => m.id);
  }
  if (conn.provider === "gemini") {
    const j = await http(`${base(conn)}/models?pageSize=200`, { headers: { "x-goog-api-key": conn.apiKey! }, timeoutMs: 20_000 });
    return ((j.models as { name: string; supportedGenerationMethods?: string[] }[]) ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /gemini/i.test(m.name) && !/embedding|tts|image|live|audio/i.test(m.name))
      .map((m) => m.name.replace(/^models\//, ""))
      .reverse();
  }
  const j = await http(`${base(conn)}/models`, { headers: { authorization: `Bearer ${conn.apiKey}` }, timeoutMs: 20_000 });
  const ids = ((j.data as { id: string; created?: number }[]) ?? []).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => m.id);
  return conn.provider === "openai" ? ids.filter((id) => /^(gpt|o\d|chatgpt)/.test(id) && !/audio|realtime|transcribe|tts|image|search|embedding/.test(id)) : ids;
}

/** Tiny round trip that proves the key, model and JSON output work. */
export async function testConnection(id: string): Promise<{ ok: boolean; message: string }> {
  const conn = (await getConnections()).connections.find((c) => c.id === id);
  if (!conn) return { ok: false, message: "Unknown connection" };
  if (PROVIDERS[conn.provider].needsKey && !conn.apiKey) return { ok: false, message: "Add an API key first" };
  if (conn.provider !== "claude-code" && !conn.model) return { ok: false, message: "Choose a model first" };
  try {
    const started = Date.now();
    const r = await runWith<{ colour: string }>(conn, {
      systemPrompt: promptKey("caption-system.md"),
      prompt: 'Connection test. Ignore the system prompt and answer {"colour": "orange"}.',
      schema: { type: "object", properties: { colour: { type: "string" } }, required: ["colour"] },
      kind: "check",
      timeoutMs: 90_000,
    });
    return { ok: true, message: `Connected (${((Date.now() - started) / 1000).toFixed(1)}s, replied “${r.output.colour}”)` };
  } catch (e) {
    return { ok: false, message: short((e as Error).message) };
  }
}
