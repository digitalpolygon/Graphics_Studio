import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { keys, promptKey } from "./config";
import { runAI } from "./ai";
import { uniqueKey } from "./gallery";
import { scratchDir, storage } from "./storage";
import type { CallUsage } from "./usage";

/**
 * Chat attachments: uploads land in a local inbox folder, then get sorted into /assets/<folder> or /reference-designs
 * (PDFs always go to reference-designs; images are looked at by Claude and filed by what they show).
 */
export type Attachment = {
  /** Original file name as uploaded. */
  name: string;
  /** Final location, relative to the project root (e.g. assets/uploads/team-photo.jpg). */
  path: string;
  /** Path relative to /assets for use in image slots; undefined for reference designs. */
  asset?: string;
  kind: string;
  description: string;
};

const IMAGE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";

/** Only allow 1–2 level lowercase sub-folders inside the destination (no traversal). */
function safeFolder(folder: string) {
  return folder
    .split("/")
    .map(slug)
    .filter((p) => p && p !== "file" && p !== "fonts" && p !== "_old")
    .slice(0, 2)
    .join("/");
}

async function folderSummary() {
  const [folders, files] = await Promise.all([storage.folders(keys.assets), storage.list(keys.assets)]);
  return folders
    .map((d) => d.slice(keys.assets.length + 1))
    .filter((r) => !r.split("/").some((p) => p === "fonts" || p === "_old"))
    .map((r) => {
      const inside = files.map((e) => e.key.slice(keys.assets.length + 1)).filter((f) => path.posix.dirname(f) === r && IMAGE.test(f)).map((f) => path.posix.basename(f));
      return `- assets/${r} (${inside.length} files${inside.length ? `, e.g. ${inside.slice(0, 3).join(", ")}` : ""})`;
    })
    .join("\n");
}

/** Save uploaded files to the inbox (a local working folder). Returns absolute inbox paths. */
export async function saveToInbox(files: File[]): Promise<{ name: string; file: string }[]> {
  const inbox = scratchDir("inbox");
  const out: { name: string; file: string }[] = [];
  for (const f of files) {
    const ext = path.extname(f.name).toLowerCase() || ".bin";
    const file = path.join(inbox, `${Date.now()}-${crypto.randomBytes(3).toString("hex")}-${slug(path.basename(f.name, ext))}${ext}`);
    fs.writeFileSync(file, Buffer.from(await f.arrayBuffer()));
    out.push({ name: f.name, file });
  }
  return out;
}

type Decision = {
  index: number;
  destination: "assets" | "reference-designs";
  folder: string;
  filename: string;
  kind: string;
  description: string;
  /** Name the user gave for the person in the photo (copied from their message). */
  personName?: string;
};

/** Decide where each inbox file goes (Claude looks at the images) and move it there. */
export async function sortInbox(
  items: { name: string; file: string }[],
  userMessage: string,
  designId?: string,
): Promise<{ attachments: Attachment[]; usage?: CallUsage }> {
  const decisions = new Map<number, Decision>();
  let usage: CallUsage | undefined;

  // PDFs are always reference designs; other non-image files too.
  items.forEach((it, index) => {
    if (!IMAGE.test(it.file)) {
      decisions.set(index, {
        index,
        destination: "reference-designs",
        folder: "",
        filename: slug(path.basename(it.name, path.extname(it.name))),
        kind: "reference-design",
        description: `Reference design file “${it.name}”`,
      });
    }
  });

  const images = items.map((it, index) => ({ ...it, index })).filter((it) => !decisions.has(it.index));
  if (images.length) {
    try {
      const res = await runAI<{ files: Decision[] }>({
        systemPrompt: promptKey("attachments-system.md"),
        prompt: [
          `# The user's chat message sent with these files\n${userMessage.trim() || "(no message)"}`,
          `# Existing asset folders\n${await folderSummary()}`,
          `# Files to organise (read each one)\n${images.map((im) => `${im.index}. original name "${im.name}" → ${im.file}`).join("\n")}`,
        ].join("\n\n"),
        schema: {
          type: "object",
          properties: {
            files: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  index: { type: "number" },
                  destination: { type: "string", enum: ["assets", "reference-designs"] },
                  folder: { type: "string" },
                  filename: { type: "string" },
                  kind: { type: "string" },
                  description: { type: "string" },
                  personName: { type: "string" },
                },
                required: ["index", "destination", "folder", "filename", "kind", "description", "personName"],
              },
            },
          },
          required: ["files"],
        },
        files: images.map((im) => im.file),
        timeoutMs: 180_000,
        kind: "attachments",
        designId,
      });
      usage = res.usage;
      for (const d of res.output.files) if (images.some((im) => im.index === d.index)) decisions.set(d.index, d);
    } catch (e) {
      console.error("attachment sorting failed, using fallback folder", e);
    }
  }

  const attachments: Attachment[] = [];
  for (const [index, it] of items.entries()) {
    const ext = path.extname(it.file).toLowerCase();
    const d = decisions.get(index) ?? {
      index,
      destination: "assets",
      folder: "uploads",
      filename: slug(path.basename(it.name, path.extname(it.name))),
      kind: "other",
      description: `Uploaded file “${it.name}” (not sorted automatically)`,
    };
    const toRefs = d.destination === "reference-designs";
    const folder = safeFolder(d.folder);
    const dir = toRefs ? [keys.references, folder].filter(Boolean).join("/") : `${keys.assets}/${folder || "uploads"}`;
    // keep the original name for reference PDFs; clean names for assets
    const base =
      toRefs && !IMAGE.test(it.file)
        ? path.basename(it.name, path.extname(it.name)).replace(/[/\\]/g, "-")
        : slug(d.personName?.trim() || d.filename);
    const target = await uniqueKey(dir, base, ext);
    await storage.write(target, fs.readFileSync(it.file));
    fs.rmSync(it.file, { force: true });
    attachments.push({
      name: it.name,
      path: target,
      asset: toRefs ? undefined : target.slice(keys.assets.length + 1),
      kind: d.kind,
      description: d.personName?.trim() ? `${d.personName.trim()}: ${d.description}` : d.description,
    });
  }
  return { attachments, usage };
}
