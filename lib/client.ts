// Client-side types and helpers (no Node imports here).
import type { Category, Effort, Settings, Size } from "./config";
import type { Slot, TemplateMeta } from "./templates";
import type { BoundField, ElStyle as SlotStyle, PastedElement } from "./editStyles";
import type { AuditIssue } from "./audit";
import type { PostKind } from "./postKind";

export { kindOf, sizesFor, pageOf, type PostKind } from "./postKind";
export type { Category, Effort, Settings, Size, Slot, TemplateMeta, SlotStyle, AuditIssue, PastedElement, BoundField };

export type TemplatesResponse = {
  templates: TemplateMeta[];
  categories: Category[];
  settings: Settings;
  colors: Record<string, { hex: string; label: string }>;
};

export type RenderSpec = {
  templateId?: string;
  /** Render a saved design instead of a library template. */
  designId?: string;
  /** Cache-buster so previews refresh when a design changes on the server. */
  v?: string;
  data?: Record<string, unknown>;
  sizeId?: string;
  variation: string;
  styles?: Record<string, SlotStyle>;
  extras?: PastedElement[];
  fields?: BoundField[];
};

export type Attachment = { name: string; path: string; asset?: string; kind: string; description: string };
export type CallUsage = { kind: string; at: string; model?: string; provider?: string; input: number; output: number; cacheRead: number; cacheWrite: number; costUsd: number; durationMs: number };
export type ChatMessage = { role: "user" | "assistant"; text: string; at: string; attachments?: Attachment[]; usage?: CallUsage[] };
export type Design = {
  id: string;
  title: string;
  category: string;
  prompt: string;
  sizeId: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  body: { templateId?: string; html?: string; css?: string; slots?: Slot[]; data: Record<string, unknown> } | null;
  versions: unknown[];
  kind?: PostKind;
  mode?: "brand" | "creative";
  styles?: Record<string, SlotStyle>;
  audit?: Record<string, AuditIssue[]>;
  caption?: string;
  usage?: CallUsage[];
  /** Set while the AI works on a message (see lib/designs.ts). */
  pending?: { message: string; startedAt: string };
  failed?: { message: string; error: string; at: string };
  favorite?: boolean;
  extras?: PastedElement[];
  savedTemplate?: string;
  fields?: BoundField[];
  /** Brand id the post was made for (unset = the active brand). */
  brand?: string;
};

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

export function defaultsOf(meta: TemplateMeta): Record<string, unknown> {
  return Object.fromEntries(meta.slots.map((s) => [s.key, structuredClone(s.default ?? (s.type === "list" ? [] : ""))]));
}

/** Ask the server to export and trigger a browser download. */
export async function download(spec: RenderSpec & { format: "png" | "jpg" | "html"; filename?: string }) {
  const res = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(spec),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      msg = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {}
    throw new Error(msg || `${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `graphic.${spec.format}`;
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
