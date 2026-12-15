import path from "node:path";
import crypto from "node:crypto";
import { keys } from "./config";
import { storage } from "./storage";
import type { Slot } from "./templates";
import type { InlineTemplate } from "./render";
import type { BoundField, ElStyle, PastedElement } from "./editStyles";
import type { AuditIssue } from "./audit";
import { sumUsage, type CallUsage } from "./usage";
import type { PostKind } from "./postKind";

/**
 * A design is one chat thread + its current graphic.
 * Either it points at a library template (templateId) or it carries its own AI-written html/css.
 */
export type DesignBody = {
  templateId?: string;
  html?: string;
  css?: string;
  slots?: Slot[];
  data: Record<string, unknown>;
};

export type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  at: string;
  /** Files attached to this message and where they were filed. */
  attachments?: { name: string; path: string; asset?: string; kind: string; description: string }[];
  /** AI calls made to answer this message (assistant messages only). */
  usage?: CallUsage[];
};

export type Design = {
  id: string;
  /** The brand this post is made with (a folder under brands/). Unset on old posts = the active brand. */
  brand?: string;
  title: string;
  category: string;
  prompt: string;
  sizeId: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  body: DesignBody | null;
  /** Previous bodies, newest last, so a refinement can be undone. */
  versions: DesignBody[];
  /** "blog" = blog header image (one size only, its own page); unset = social post. */
  kind?: PostKind;
  /** "brand" follows the house style closely; "creative" lets the AI propose its own concept within the brand. */
  mode?: "brand" | "creative";
  /** Manual canvas-editor edits keyed by data-el id. */
  styles?: Record<string, ElStyle>;
  /** Latest measured accessibility audit per variation. */
  audit?: Record<string, AuditIssue[]>;
  /** Suggested social post text (shown in the platform previews). */
  caption?: string;
  /** Set when the user renamed the post; the AI then never changes the title. */
  titleLocked?: boolean;
  /** Texts turned into fields in the editor (see BoundField). */
  fields?: BoundField[];
  /** Library template this post was last saved as (so "Save as template" can offer to update it). */
  savedTemplate?: string;
  /** Elements pasted in from other posts (canvas editor copy / paste). */
  extras?: PastedElement[];
  /** Starred by the user: shown to every AI as an example of the look to match. */
  favorite?: boolean;
  /** Every AI call made for this post (generation, self-check, captions, file sorting). */
  usage?: CallUsage[];
  /** Set while the AI works on a message for this post (so a reload or another tab picks it up); cleared when it ends. */
  pending?: { message: string; startedAt: string };
  /** The last message whose generation failed, with the reason; cleared by the next message. */
  failed?: { message: string; error: string; at: string };
  /** Set when moved to the trash (only ever by the user, after confirming). */
  deletedAt?: string;
};

/*
 * Storage: one JSON file per design in data/designs/. Nothing in the app deletes designs automatically.
 * Deleting (user-initiated, confirmed) moves the file to data/trash/; it can be restored from Posts → Trash.
 * Only "Delete forever" in the trash removes a file, and that needs a second confirmation.
 */
const DIR = `${keys.data}/designs`;
const TRASH = `${keys.data}/trash`;
const file = (id: string) => `${DIR}/${path.basename(id)}.json`;
const trashFile = (id: string) => `${TRASH}/${path.basename(id)}.json`;

export function newDesign(prompt: string, sizeId: string, brand: string, mode: Design["mode"] = "creative", kind: PostKind = "social"): Design {
  const now = new Date().toISOString();
  const localDay = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return {
    id: `${localDay}-${crypto.randomBytes(3).toString("hex")}`,
    brand,
    title: prompt.slice(0, 60),
    category: "",
    prompt,
    sizeId,
    createdAt: now,
    updatedAt: now,
    messages: [],
    body: null,
    versions: [],
    mode,
    ...(kind === "blog" ? { kind } : {}),
    styles: {},
  };
}

export async function getDesign(id: string): Promise<Design | null> {
  return (await storage.readJson<Design | null>(file(id), null)) ?? (await storage.readJson<Design | null>(trashFile(id), null));
}

export async function saveDesign(d: Design) {
  d.updatedAt = new Date().toISOString();
  await storage.write(d.deletedAt ? trashFile(d.id) : file(d.id), JSON.stringify(d, null, 2));
}

/** What the post lists need (Posts page, recent posts): no chat, versions, design code or editor state. */
export type DesignSummary = Pick<Design, "id" | "brand" | "title" | "category" | "sizeId" | "createdAt" | "updatedAt" | "deletedAt" | "kind" | "mode" | "caption" | "favorite"> & {
  /** Tokens used by every AI call for this post. */
  tokens: number;
  templateId?: string;
  messageCount: number;
  /** The first chat message (the original request when there is none). */
  firstPrompt: string;
  /** No design yet: the first message is still being worked on ("pending") or it failed. */
  empty?: "pending" | "failed";
};

function summarize(d: Design): DesignSummary {
  const { id, brand, title, category, prompt, sizeId, createdAt, updatedAt, deletedAt, kind, mode, caption, favorite, messages, body, usage } = d;
  return {
    id, brand, title, category, sizeId, createdAt, updatedAt, deletedAt, kind, mode, caption, favorite,
    templateId: body?.templateId,
    tokens: sumUsage(usage).tokens,
    messageCount: messages.length,
    firstPrompt: messages.find((m) => m.role === "user")?.text ?? prompt,
    empty: body ? undefined : d.pending ? "pending" : "failed",
  };
}

// Summaries are kept per file version (size + date), so listing only reads posts that changed since last time.
const summaryCache = new Map<string, { stamp: string; summary: DesignSummary }>();

async function summaries(dir: string): Promise<DesignSummary[]> {
  const files = (await storage.list(dir)).filter((e) => e.key.endsWith(".json"));
  const out = await Promise.all(
    files.map(async (e): Promise<DesignSummary[]> => {
      const stamp = `${e.mtime}|${e.size}`;
      const hit = summaryCache.get(e.key);
      if (hit?.stamp === stamp) return [hit.summary];
      try {
        const summary = summarize(await storage.readJson<Design>(e.key));
        summaryCache.set(e.key, { stamp, summary });
        return [summary];
      } catch {
        return []; // never crash the list because of one unreadable file
      }
    }),
  );
  const keys = new Set(files.map((e) => e.key));
  for (const k of summaryCache.keys()) if (k.startsWith(`${dir}/`) && !keys.has(k)) summaryCache.delete(k);
  return out.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const listDesigns = () => summaries(DIR);
export const listTrash = () => summaries(TRASH);

/** User-initiated delete: moves the design to the trash (restorable). */
export async function trashDesign(id: string) {
  const d = await getDesign(id);
  if (!d || d.deletedAt) return;
  d.deletedAt = new Date().toISOString();
  await storage.write(trashFile(id), JSON.stringify(d, null, 2));
  await storage.remove(file(id));
}

export async function restoreDesign(id: string) {
  const d = await storage.readJson<Design | null>(trashFile(id), null);
  if (!d) return;
  delete d.deletedAt;
  await storage.write(file(id), JSON.stringify(d, null, 2));
  await storage.remove(trashFile(id));
}

/** Permanent removal — only reachable from the trash, after a typed confirmation in the UI. */
/** Permanently remove designs that are in the trash, with their thumbnails. */
export async function purgeDesigns(ids: string[]) {
  const trashed = (await storage.list(`${keys.data}/trash`)).map((e) => e.key);
  const gone = ids.filter((id) => trashed.includes(trashFile(id)));
  if (!gone.length) return 0;
  const thumbs = (await storage.list(`${keys.data}/thumbs`)).map((e) => e.key).filter((k) => gone.some((id) => k.startsWith(`${keys.data}/thumbs/${id}-`)));
  await storage.remove([...gone.map(trashFile), ...thumbs]);
  return gone.length;
}

export const purgeDesign = (id: string) => purgeDesigns([id]);

export async function duplicateDesign(id: string): Promise<Design | null> {
  const src = await getDesign(id);
  if (!src) return null;
  const copy = newDesign(src.prompt, src.sizeId, src.brand ?? "", src.mode, src.kind);
  // custom designs scope their CSS to their own id, so rescope every stored version
  const rescoped = JSON.parse(JSON.stringify(src).replaceAll(`tpl-design-${src.id}`, `tpl-design-${copy.id}`)) as Design;
  Object.assign(copy, { ...rescoped, id: copy.id, createdAt: copy.createdAt, deletedAt: undefined });
  copy.title = `${src.title} (copy)`;
  // the copy starts its own token count (the original's AI work isn't spent again)
  copy.usage = undefined;
  copy.messages = copy.messages.map(({ usage: _u, ...m }) => m);
  await saveDesign(copy);
  return copy;
}

/** Inline template for custom (AI-written) designs; undefined when the design uses a library template. */
export function inlineOf(d: Design): InlineTemplate | undefined {
  const b = d.body;
  if (!b || b.templateId || !b.html) return undefined;
  return { id: `design-${d.id}`, html: b.html, css: b.css ?? "", slots: b.slots ?? [] };
}
