import fs from "node:fs";
import path from "node:path";
import { ROOT, activeBrandId, findSize, getBrand, getCategories, getGuidelines, getSettings, keys, listBrandIds, promptKey } from "./config";
import { runAI } from "./ai";
import type { CallUsage } from "./usage";
import { guard } from "./brandGuard";
import { getDesign, inlineOf, listDesigns, newDesign, saveDesign, type Design, type DesignBody } from "./designs";
import { getTemplate, listTemplates, type Slot } from "./templates";
import { renderDocument } from "./render";
import { snapshotWithAudit } from "./export";
import type { AuditIssue } from "./audit";
import type { Attachment } from "./attachments";
import { kindOf, sizesFor, type PostKind } from "./postKind";
import { scratchDir, storage } from "./storage";
import { settle, withHeartbeat } from "./jobs";

type GenOutput = {
  reply: string;
  title: string;
  category: string;
  mode: "template" | "custom";
  templateId?: string;
  html?: string;
  css?: string;
  slots?: Slot[];
  data: Record<string, unknown>;
  changed?: boolean;
  reviewNotes?: string;
};

const slotSchema = {
  type: "object",
  properties: {
    key: { type: "string" },
    type: { type: "string", enum: ["text", "textarea", "select", "toggle", "image", "icon", "list", "date"] },
    label: { type: "string" },
    default: {},
    maxChars: { type: "number" },
    options: { type: "array", items: { type: "string" } },
    fields: { type: "array", items: { type: "object" } },
  },
  required: ["key", "type", "label"],
};

const SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    title: { type: "string" },
    category: { type: "string" },
    mode: { type: "string", enum: ["template", "custom"] },
    templateId: { type: "string" },
    html: { type: "string" },
    css: { type: "string" },
    slots: { type: "array", items: slotSchema },
    data: { type: "object", additionalProperties: true },
  },
  required: ["reply", "title", "category", "mode", "data"],
};

// Blog posts are always a custom layout.
const BLOG_SCHEMA = {
  ...SCHEMA,
  properties: { ...SCHEMA.properties, mode: { type: "string", enum: ["custom"] } },
  required: ["reply", "title", "category", "mode", "html", "css", "slots", "data"],
};

// Design fields are only needed when the review changed something (an unchanged design isn't repeated back).
const REVIEW_SCHEMA = {
  ...SCHEMA,
  properties: { ...SCHEMA.properties, changed: { type: "boolean" }, reviewNotes: { type: "string" } },
  required: ["changed"],
};

// Full source of these templates is sent as style examples; the rest are listed by description + slots.
const EXAMPLES = ["announcement", "event-date"];

async function listAssets(): Promise<string[]> {
  return (await storage.list(keys.assets))
    .map((e) => e.key.slice(keys.assets.length + 1))
    .filter((r) => !r.split("/").some((p) => p === "fonts" || p === "raster") && /\.(png|jpe?g|svg|webp)$/i.test(r));
}

/** The brand's own design brief — always first in every request so it takes priority. */
async function guidelinesBlock(brandId?: string): Promise<string> {
  const g = (await getGuidelines(brandId)).trim();
  return g
    ? `# DESIGN GUIDELINES (read these first; they override defaults and examples)\n${g}\n\nBefore designing, check the request against these guidelines and apply every relevant rule.`
    : "";
}

/** Blog posts skip the (social) template library and example templates: blog-system.md has its own starting point. */
async function contextBlock(kind: PostKind, brandId?: string): Promise<string> {
  const { id: _id, themes: _themes, ...brand } = await getBrand(brandId);
  const blog = kind === "blog";
  const templates = blog ? [] : await listTemplates();
  const examples = (await Promise.all((blog ? [] : EXAMPLES).map(getTemplate)))
    .filter((t) => t)
    .map((t) => `### Example template "${t!.id}"\n\`\`\`html\n${t!.html}\n\`\`\`\n\`\`\`css\n${t!.css}\n\`\`\``)
    .join("\n\n");
  return [
    `# Context`,
    `Today is ${new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)} (local date).`,
    `## Categories\n${(await getCategories()).map((c) => `- ${c.id}: ${c.name}`).join("\n")}`,
    `## Brand: ${brand.name} (logo, facts, palette, fonts; templates use the theme roles from base.css, so only use these colours)\n\`\`\`json\n${JSON.stringify(brand, null, 1)}\n\`\`\``,
    `## Shared base CSS (already loaded)\n\`\`\`css\n${fs.readFileSync(path.join(ROOT, "templates", "_partials", "base.css"), "utf8")}\n\`\`\``,
    !blog && `## Library templates (mode "template")\n${templates
      .map((t) => `- **${t.id}** (${t.category}): ${t.description}${t.aiHints ? ` — Use when: ${t.aiHints}` : ""}\n  slots: ${JSON.stringify(t.slots.map(({ key, type, options, fields }) => ({ key, type, options, fields: fields?.map((f) => f.key) })))}`)
      .join("\n")}`,
    !blog && `## Example template source (follow this style and these conventions for custom designs)\n${examples}`,
    await favoritesBlock(kind, brandId),
    `## Assets you may use (paths for image slots)\n${(await listAssets()).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The brand's starred posts, as real code: whichever AI is connected sees what "a good design" for this brand
 * looks like here and matches it. Newest first, at most 4 (keeps the request a sensible size).
 */
async function favoritesBlock(kind: PostKind, brandId?: string): Promise<string> {
  const active = await activeBrandId();
  const starred = (await listDesigns()).filter((s) => s.favorite && kindOf(s) === kind && (s.brand ?? active) === (brandId ?? active)).slice(0, 4);
  const favs = (await Promise.all(starred.map((s) => getDesign(s.id)))).filter((d): d is Design => !!d?.body);
  if (!favs.length) return "";
  const show = (d: Design) => {
    const b = d.body!;
    if (b.templateId) return `### “${d.title}” (library template "${b.templateId}")\n\`\`\`json\n${JSON.stringify(b.data)}\n\`\`\``;
    const css = (b.css ?? "").replaceAll(`.tpl-design-${d.id}`, ".tpl-design");
    return `### “${d.title}” (${d.category})\n\`\`\`html\n${b.html}\n\`\`\`\n\`\`\`css\n${css}\n\`\`\``;
  };
  return `## The team's favourite designs (starred by the user: this is the quality, style and level of detail to match; don't copy them unless asked)\n${favs.map(show).join("\n\n")}`;
}

function conversation(d: Design): string {
  if (!d.messages.length) return "";
  return `# Conversation so far\n${d.messages.map((m) => `**${m.role}:** ${m.text}`).join("\n")}`;
}

function currentDesign(d: Design): string {
  if (!d.body) return "";
  const b = d.body;
  const out = b.templateId
    ? { mode: "template", templateId: b.templateId, data: b.data }
    : { mode: "custom", html: b.html, css: b.css, slots: b.slots, data: b.data };
  return `# Current design (edit this)\n\`\`\`json\n${JSON.stringify({ title: d.title, category: d.category, ...out }, null, 1)}\n\`\`\``;
}

/** Validate + brand-guard Claude's output into a design body. */
async function toBody(d: Design, o: GenOutput): Promise<{ body: DesignBody; notes: string[] }> {
  if (o.mode === "template" && o.templateId && (await getTemplate(o.templateId))) {
    return { body: { templateId: o.templateId, data: o.data ?? {} }, notes: [] };
  }
  if (!o.html) throw new Error("The AI returned a custom design without html");
  const scoped = (s: string) => s.replace(/\.tpl-design(?![-\w])/g, `.tpl-design-${d.id}`);
  const g = await guard(o.html, scoped(o.css ?? ""), d.brand);
  return { body: { html: g.html, css: g.css, slots: o.slots ?? [], data: o.data ?? {} }, notes: g.notes };
}

type Shot = { variation: string; file: string; issues: AuditIssue[] };

/** Run fn over items with at most `limit` at once (pages in the shared Chromium), keeping the order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
const RENDERS_AT_ONCE = 4;

/** Render every variation at the design's size: screenshot for the AI to look at + measured audit. */
async function snapshots(d: Design, baseUrl: string, styles?: Design["styles"]): Promise<Shot[]> {
  const dir = scratchDir("review");
  const size = await findSize(d.sizeId);
  return pool((await getSettings()).variations, RENDERS_AT_ONCE, async (variation) => {
    const html = await renderDocument({ brand: d.brand, templateId: d.body!.templateId ?? "", inline: inlineOf(d), data: d.body!.data, size, variation, baseUrl, styles, extras: d.extras, fields: d.fields });
    const { png, issues } = await snapshotWithAudit(html, size.width, size.height);
    const file = path.join(dir, `${d.id}-${variation}.png`);
    fs.writeFileSync(file, png);
    return { variation, file, issues };
  });
}

/** Audit (no screenshots) every other size of the same kind, so problems in sizes the user isn't previewing get fixed too. */
async function otherSizeShots(d: Design, baseUrl: string, styles?: Design["styles"]): Promise<Shot[]> {
  const { sizes, variations } = await getSettings();
  const jobs = sizesFor(sizes, kindOf(d)).filter((s) => s.id !== d.sizeId).flatMap((size) => variations.map((variation) => ({ size, variation })));
  return pool(jobs, RENDERS_AT_ONCE, async ({ size, variation }) => {
    const html = await renderDocument({ brand: d.brand, templateId: d.body!.templateId ?? "", inline: inlineOf(d), data: d.body!.data, size, variation, baseUrl, styles, extras: d.extras, fields: d.fields });
    const { issues } = await snapshotWithAudit(html, size.width, size.height);
    return { variation: `${variation} @ ${size.label} ${size.width}×${size.height}`, file: "", issues };
  });
}

const auditText = (shots: Shot[]) => {
  const lines = shots.flatMap((s) => s.issues.map((i) => `- [${s.variation}] ${i.type}: ${i.el}, ${i.detail}`));
  return lines.length ? lines.join("\n") : "No issues found.";
};

/** Manual canvas-editor edits, described for the AI so a refinement keeps them. */
function editsBlock(d: Design): string {
  const linked = d.fields?.filter((f) => !f.el.startsWith("paste-")) ?? [];
  const linkedNote = linked.length
    ? `# Texts the user turned into fields\nThese texts are linked to speaker details. If you rewrite the html, make each one a slot with exactly this key (type text), keep its value in data, and keep it in the same place:\n${linked.map((f) => `- key "${f.key}" (${f.label}): currently “${String(d.body?.data?.[f.key] ?? "")}”`).join("\n")}`
    : "";
  const pasted = d.extras?.length
    ? `# Pasted elements\n${d.extras.length} element(s) the user pasted in from other posts sit on top of the design: ${d.extras.map((x) => `“${x.label}”`).join(", ")}. They are kept automatically, so don't recreate them, and keep their area of the canvas free.`
    : "";
  const entries = Object.entries(d.styles ?? {}).filter(([id, s]) => !id.startsWith("paste-") && Object.keys(s).some((k) => !["desc", "locked", "group", "relative"].includes(k)));
  if (!entries.length) return [linkedNote, pasted].filter(Boolean).join("\n\n");
  const lines = entries.map(([id, s]) => {
    const what = s.desc ?? `[data-el="${id}"]`;
    if (s.hidden) return `- REMOVED ${what}: leave it out`;
    const parts = [
      s.dx || s.dy ? `moved by ${s.dx ?? 0}% of width, ${s.dy ?? 0}% of height` : "",
      s.scale && s.scale !== 1 ? `scaled ×${s.scale}` : "",
      s.color ? `text colour palette "${s.color}"` : "",
      s.bg ? `background palette "${s.bg}"` : "",
      s.opacity !== undefined && s.opacity !== 1 ? `opacity ${s.opacity}` : "",
      s.z !== undefined ? `z-index ${s.z}` : "",
      s.rotate ? `rotated ${s.rotate}°` : "",
      s.fontSize ? `font-size ${s.fontSize}cqmin` : "",
      s.fontWeight ? `font-weight ${s.fontWeight}` : "",
      s.align ? `text-align ${s.align}` : "",
      s.lineHeight ? `line-height ${s.lineHeight}` : "",
      s.letterSpacing !== undefined ? `letter-spacing ${s.letterSpacing}em` : "",
      s.uppercase !== undefined ? (s.uppercase ? "uppercase" : "not uppercase") : "",
      s.radius !== undefined ? `corner radius ${s.radius}cqmin` : "",
      s.maxWidth ? `width ${s.maxWidth}% of the canvas width (text wraps inside)` : "",
    ].filter(Boolean);
    return `- ${what}: ${parts.join(", ")}`;
  });
  return [linkedNote, pasted, `# Manual edits the user made in the canvas editor\nBuild these into your html/css so they persist (the editor overrides are cleared after your answer):\n${lines.join("\n")}`].filter(Boolean).join("\n\n");
}

function attachmentsBlock(list?: Attachment[]): string {
  if (!list?.length) return "";
  const lines = list.map((a) =>
    a.asset
      ? `- ${a.kind}: ${a.description} → use in an image slot as "${a.asset}" (file: ${a.path})`
      : `- reference design: ${a.description} → ${a.path} (look at it and follow its layout/style where the user asks; for PDFs read at most the first 5 pages)`,
  );
  return `# Files the user attached with this message (already saved; look at each one)\n${lines.join("\n")}\nIf the user attached photos (e.g. speaker headshots), use them in the design via image slots, exactly at the paths given.`;
}

export type GenerateResult = { design: Design; reply: string; notes: string[] };

type GenerateOpts = {
  designId: string;
  message: string;
  sizeId?: string;
  /** Files attached to this message (already filed into /assets or /reference-designs). */
  attachments?: Attachment[];
  /** Usage of the file-sorting call that ran before this message (counted towards this post). */
  attachmentUsage?: CallUsage[];
  /** Which connected AI to use first (Settings → Connections); default = the first enabled one. */
  connectionId?: string;
  baseUrl: string;
  /** When the platform stops this request (on Vercel); the work is fitted to it so the result is never lost. */
  deadline?: number;
};

/** Time the self-check needs (screenshots, the AI review, screenshots again) before the deadline. */
const REVIEW_NEEDS_MS = 150_000;
const left = (deadline?: number) => (deadline ? deadline - Date.now() : Infinity);

/** Thrown when the post already has a generation running. */
export class BusyError extends Error {}

/**
 * Step 1, inside the request: loads the post (or creates it, for the first message), checks the request and saves the
 * post marked `pending`, so a reload finds it. Step 2 (runGeneration) does the AI work after the response.
 */
export async function beginGeneration(opts: { designId?: string; message: string; sizeId?: string; kind?: PostKind; brandId?: string }): Promise<Design> {
  const settings = await getSettings();
  const found = opts.designId ? await getDesign(opts.designId) : null;
  if (opts.designId && !found) throw new Error("That post no longer exists.");
  // a queued post keeps the brand that was active when it was queued (if that brand still exists)
  const brand = opts.brandId && (await listBrandIds()).includes(opts.brandId) ? opts.brandId : await activeBrandId();
  const d = found ? await settle(found) : newDesign(opts.message, opts.sizeId ?? settings.defaultSize, brand, "creative", opts.kind);
  if (d.pending) throw new BusyError("The AI is still working on the previous message for this post.");
  const kind = kindOf(d);
  // A post only ever uses sizes of its own kind (blog posts: the blog size only).
  const own = sizesFor(settings.sizes, kind);
  if (!own.length) throw new Error(kind === "blog" ? "No blog size is set up. Add one in Settings → Sizes and set its type to Blog." : "No social sizes are set up in Settings → Sizes.");
  if (opts.sizeId && own.some((s) => s.id === opts.sizeId)) d.sizeId = opts.sizeId;
  if (!own.some((s) => s.id === d.sizeId)) d.sizeId = (await findSize(undefined, kind)).id;
  d.pending = { message: opts.message, startedAt: new Date().toISOString() };
  delete d.failed;
  await saveDesign(d);
  return d;
}

/** Step 2, after the response: the AI work for a pending post. Never throws: a failure is saved on the post. */
export async function runGeneration(opts: GenerateOpts): Promise<void> {
  try {
    const { notes } = await withHeartbeat(opts.designId, () => generate(opts));
    if (notes.length) console.log(`[generate ${opts.designId}]`, notes.join("; "));
  } catch (e) {
    console.error(e);
    const d = await getDesign(opts.designId);
    if (!d) return;
    d.failed = { message: opts.message, error: (e as Error).message || "The AI couldn't make this design.", at: new Date().toISOString() };
    delete d.pending;
    await saveDesign(d);
  }
}

async function generate(opts: GenerateOpts): Promise<GenerateResult> {
  const settings = await getSettings();
  const d = await getDesign(opts.designId);
  if (!d) throw new Error("That post no longer exists.");
  const kind = kindOf(d);
  const blog = kind === "blog";
  // Every post is a creative concept inside the fixed brand system (older "brand" posts switch over when refined).
  d.mode = "creative";
  const size = await findSize(d.sizeId, kind);
  const sys = {
    systemPrompt: promptKey("generate-system.md"),
    appendSystemPrompt: promptKey(blog ? "blog-system.md" : "creative-system.md"),
  };

  const prompt = [
    await guidelinesBlock(d.brand),
    await contextBlock(kind, d.brand),
    blog ? `Mode: BLOG POST header image (see the blog-mode instructions).` : `Mode: CREATIVE within the brand (see the creative-mode instructions).`,
    blog
      ? `Rendered at one size only: ${size.width}×${size.height}.`
      : `The user is previewing at ${size.label} ${size.width}×${size.height}; it must also work at every other size.`,
    conversation(d),
    currentDesign(d),
    editsBlock(d),
    attachmentsBlock(opts.attachments),
    `# New message from the user\n${opts.message}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  // With attachments Claude may look at them (photos to place, reference designs to follow).
  const calls: CallUsage[] = [...(opts.attachmentUsage ?? [])];
  const { output, usage, connection, notes: aiNotes } = await runAI<GenOutput>({
    ...sys,
    prompt,
    schema: blog ? BLOG_SCHEMA : SCHEMA,
    files: (await Promise.all((opts.attachments ?? []).map((a) => storage.localPath(a.path)))).filter((f): f is string => !!f),
    kind: "generate",
    designId: d.id,
    connectionId: opts.connectionId,
    effort: settings.effort?.generate,
    timeoutMs: opts.deadline ? Math.max(30_000, left(opts.deadline) - 20_000) : undefined,
  });
  calls.push(usage);

  const notes: string[] = [...aiNotes];
  const { body, notes: n1 } = await toBody(d, output);
  notes.push(...n1);
  const sameTemplate = !!body.templateId && body.templateId === d.body?.templateId;
  if (d.body) d.versions.push(d.body);
  d.body = body;
  // Linked texts point at elements of the old layout: keep the ones on pasted elements (they survive), the AI was
  // asked to turn the rest into real slots with the same keys (so the speaker links keep working).
  if (!sameTemplate) d.fields = d.fields?.filter((f) => f.el.startsWith("paste-"));
  if (d.fields && !d.fields.length) d.fields = undefined;
  // Custom designs bake manual edits into their own css; library templates keep the overrides.
  if (!body.templateId) d.styles = Object.fromEntries(Object.entries(d.styles ?? {}).filter(([id]) => id.startsWith("paste-")));
  if (!d.titleLocked) d.title = output.title || d.title;
  d.category = output.category || d.category;
  let reply = output.reply;
  if (aiNotes.length) reply += `\n\n(${aiNotes.join(" ")})`;

  const reviewTime = left(opts.deadline) > REVIEW_NEEDS_MS;
  if (settings.selfReview !== false && !reviewTime) notes.push("self-check skipped: not enough time left on this request");
  if (settings.selfReview !== false && reviewTime) {
    // screenshots only exist for the AI to look at; removed once the check is done
    const scratch: Shot[] = [];
    try {
      const [shots, others] = await Promise.all([snapshots(d, opts.baseUrl, d.styles), blog ? [] : otherSizeShots(d, opts.baseUrl, d.styles)]);
      scratch.push(...shots);
      // A variation that renders pixel-identical to an earlier one adds nothing to look at.
      const seen = new Map<string, string>();
      const views: Shot[] = [];
      const dupes: string[] = [];
      for (const s of shots) {
        const key = fs.readFileSync(s.file).toString("base64");
        const first = seen.get(key);
        if (first) dupes.push(`${s.variation} (identical to ${first})`);
        else (seen.set(key, s.variation), views.push(s));
      }
      const { output: rev, usage: revUsage } = await runAI<GenOutput>({
        systemPrompt: promptKey("review-system.md"),
        appendSystemPrompt: sys.appendSystemPrompt,
        prompt: [
          await guidelinesBlock(d.brand),
          await contextBlock(kind, d.brand),
          `# The user's request\n${opts.message}`,
          currentDesign(d),
          `# Automated accessibility audit (measured; fix every item${blog ? "" : ", including other sizes via [data-format] rules"})\n${auditText([...shots, ...others])}`,
          `# Screenshots to check (attached; look at each one)\n${views.map((s) => `${s.variation}: ${s.file}`).join("\n")}${dupes.length ? `\nNot attached, renders identically: ${dupes.join(", ")}` : ""}`,
        ].join("\n\n"),
        schema: blog ? { ...REVIEW_SCHEMA, properties: { ...REVIEW_SCHEMA.properties, mode: BLOG_SCHEMA.properties.mode } } : REVIEW_SCHEMA,
        files: views.map((s) => s.file),
        kind: "review",
        designId: d.id,
        // the same AI checks its own work (falls back to the others if it fails)
        connectionId: connection.id,
        effort: settings.effort?.review,
        timeoutMs: opts.deadline ? Math.max(30_000, left(opts.deadline) - 45_000) : undefined,
      });
      calls.push(revUsage);
      if (rev.changed) {
        const fixed = await toBody(d, rev);
        d.body = fixed.body;
        notes.push(...fixed.notes);
        if (rev.reviewNotes) reply += ` (Self-check: ${rev.reviewNotes})`;
      }
      // Re-measure so the user sees anything still outstanding.
      const after = await snapshots(d, opts.baseUrl, d.styles);
      scratch.push(...after);
      d.audit = Object.fromEntries(after.map((s) => [s.variation, s.issues]));
    } catch (e) {
      console.error("self-review failed", e);
      notes.push(`self-review skipped: ${(e as Error).message}`);
    } finally {
      for (const s of scratch) fs.rmSync(s.file, { force: true });
    }
  }

  // Saved onto the post as it is now, not as it was minutes ago: a rename, star or caption made while the AI worked
  // is kept, and a post moved to the Trash meanwhile stays there.
  const now = await getDesign(d.id);
  if (!now) return { design: d, reply, notes: [...new Set(notes), "post was deleted while the AI worked; result not saved"] };
  const out: Design = {
    ...now,
    body: d.body,
    versions: d.versions,
    fields: d.fields,
    styles: d.styles,
    mode: d.mode,
    category: d.category,
    audit: d.audit,
    title: now.titleLocked ? now.title : d.title,
    messages: [
      ...now.messages,
      { role: "user", text: opts.message, at: new Date().toISOString(), attachments: opts.attachments?.length ? opts.attachments : undefined },
      { role: "assistant", text: reply, at: new Date().toISOString(), usage: calls },
    ],
    usage: [...(now.usage ?? []), ...calls],
  };
  delete out.pending;
  delete out.failed;
  await saveDesign(out);
  return { design: out, reply, notes: [...new Set(notes)] };
}
