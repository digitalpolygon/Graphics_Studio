import crypto from "node:crypto";
import { keys } from "./config";
import { hosted } from "./host";
import { storage } from "./storage";

/**
 * AI connections (Settings → Connections): which AI services the app may use, in priority order.
 * Stored in data/connections.json (git-ignored). Backups (.studio.zip) include it, API keys and all.
 * Keys can also come from environment variables (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY) in .env.local.
 */
export type Provider = "claude-code" | "anthropic" | "openai" | "gemini" | "openai-compatible";

export type Connection = {
  id: string;
  provider: Provider;
  label: string;
  /** Empty for claude-code (uses your local Claude Code login). */
  apiKey?: string;
  /** Model id, e.g. from the provider's model list. Empty = provider default (claude-code only). */
  model: string;
  /** For openai-compatible services (OpenRouter, DeepSeek, Groq, a local Ollama…). */
  baseUrl?: string;
  enabled: boolean;
  lastTest?: { ok: boolean; at: string; message: string };
};

export type ConnectionsFile = {
  connections: Connection[];
  /** If the first AI fails (limit reached, error, unusable answer), try the next enabled one automatically. */
  fallback: boolean;
};

export const PROVIDERS: Record<Provider, { name: string; needsKey: boolean; keyUrl?: string; keyEnv?: string; defaultBaseUrl?: string }> = {
  "claude-code": { name: "Claude Code (this computer)", needsKey: false },
  anthropic: { name: "Claude (Anthropic API)", needsKey: true, keyUrl: "https://console.anthropic.com/settings/keys", keyEnv: "ANTHROPIC_API_KEY", defaultBaseUrl: "https://api.anthropic.com" },
  openai: { name: "ChatGPT (OpenAI API)", needsKey: true, keyUrl: "https://platform.openai.com/api-keys", keyEnv: "OPENAI_API_KEY", defaultBaseUrl: "https://api.openai.com/v1" },
  gemini: { name: "Gemini (Google AI Studio)", needsKey: true, keyUrl: "https://aistudio.google.com/apikey", keyEnv: "GEMINI_API_KEY", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  "openai-compatible": { name: "Other (OpenAI-compatible)", needsKey: true },
};

const FILE = `${keys.data}/connections.json`;
const DEFAULT: ConnectionsFile = {
  connections: [{ id: "claude-code", provider: "claude-code", label: "Claude Code", model: "", enabled: true }],
  fallback: true,
};

export const newConnectionId = () => crypto.randomBytes(4).toString("hex");

/** The file as stored (without keys from .env.local). */
export const readConnectionsFile = () => storage.readJson<ConnectionsFile>(FILE, structuredClone(DEFAULT));

export async function getConnections(): Promise<ConnectionsFile> {
  const file = await readConnectionsFile();
  // keys from .env.local fill in connections that don't have their own key
  for (const c of file.connections) {
    const env = PROVIDERS[c.provider]?.keyEnv;
    if (!c.apiKey && env && process.env[env]) c.apiKey = process.env[env];
  }
  return file;
}

export const saveConnections = (file: ConnectionsFile) => storage.write(FILE, JSON.stringify(file, null, 2));

/** Connections to try, in order: the requested one first, then (with fallback on) every other enabled one. */
export async function connectionOrder(preferred?: string): Promise<Connection[]> {
  const { connections, fallback } = await getConnections();
  // Claude Code is a CLI on your own computer: Vercel and Pantheon don't have it, so hosted sites skip it
  const usable = connections.filter((c) => c.enabled && (!PROVIDERS[c.provider].needsKey || c.apiKey) && !(hosted && c.provider === "claude-code"));
  const first = (preferred && usable.find((c) => c.id === preferred)) || usable[0];
  if (!first) return [];
  return fallback ? [first, ...usable.filter((c) => c !== first)] : [first];
}

/** Safe for the browser: API keys are masked. */
export async function publicConnections(): Promise<ConnectionsFile & { envKeys: string[] }> {
  const f = await getConnections();
  return {
    ...f,
    connections: f.connections.map((c) => ({ ...c, apiKey: c.apiKey ? mask(c.apiKey) : "" })),
    envKeys: Object.values(PROVIDERS).flatMap((p) => (p.keyEnv && process.env[p.keyEnv] ? [p.keyEnv] : [])),
  };
}

export const mask = (k: string) => (k.length > 10 ? `${k.slice(0, 4)}••••${k.slice(-4)}` : "••••");
export const isMasked = (k?: string) => !!k && k.includes("••••");
