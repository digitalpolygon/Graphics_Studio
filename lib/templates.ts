import { keys } from "./config";
import { storage } from "./storage";

export type SlotType = "text" | "textarea" | "image" | "select" | "toggle" | "list" | "icon" | "date";

export type Slot = {
  key: string;
  type: SlotType;
  label: string;
  default?: unknown;
  maxChars?: number;
  options?: string[];
  /** Sub-fields for `list` slots. */
  fields?: Slot[];
  /** Asset sub-folder suggested for `image` slots, e.g. "photos/people". */
  assetFolder?: string;
  help?: string;
};

export type TemplateMeta = {
  id: string;
  name: string;
  category: string;
  description: string;
  slots: Slot[];
  /** Guidance for the AI on when to pick this template. */
  aiHints?: string;
  /** Texts turned into fields in the editor (not written as {{slots}} in the html). */
  fields?: import("./editStyles").BoundField[];
  /** Last change to the template's files (used to refresh previews). */
  updatedAt?: string;
};

/** `dir` is the template's storage folder, e.g. "templates/call-for". */
export type Template = TemplateMeta & { html: string; css: string; dir: string };

const FILES = ["meta.json", "template.html", "style.css"];
const safeId = (id: string) => id.replace(/[/\\]/g, "");

/** Every folder under /templates (except those starting with "_") with a meta.json is a template. */
export async function listTemplates(): Promise<TemplateMeta[]> {
  // templates/<id>/<file> only (not history/ copies)
  const files = (await storage.list(keys.templates)).filter((e) => {
    const [, id, name, extra] = e.key.split("/");
    return !id.startsWith("_") && FILES.includes(name) && extra === undefined;
  });
  const ids = [...new Set(files.filter((e) => e.key.endsWith("/meta.json")).map((e) => e.key.split("/")[1]))];
  const list = await Promise.all(
    ids.map(async (id) => {
      const mtimes = files.filter((e) => e.key.split("/")[1] === id).map((e) => Date.parse(e.mtime));
      const meta = await storage.readJson<TemplateMeta | null>(`${keys.templates}/${id}/meta.json`, null);
      return meta ? [{ ...meta, updatedAt: new Date(Math.max(...mtimes)).toISOString() }] : [];
    }),
  );
  return list.flat().sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTemplate(id: string): Promise<Template | null> {
  const dir = `${keys.templates}/${safeId(id)}`;
  if (!safeId(id)) return null;
  const meta = await storage.readJson<TemplateMeta | null>(`${dir}/meta.json`, null);
  if (!meta) return null;
  const [html, css] = await Promise.all(["template.html", "style.css"].map(async (f) => (await storage.readText(`${dir}/${f}`)) ?? ""));
  return { ...meta, html, css, dir };
}

export function defaultData(meta: Pick<TemplateMeta, "slots">): Record<string, unknown> {
  return Object.fromEntries(meta.slots.map((s) => [s.key, structuredClone(s.default ?? (s.type === "list" ? [] : ""))]));
}
