import { applyImport, isImportKey, previewImport, type ImportMode } from "@/lib/backup";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST { key, mode: "replace" | "merge", apply?: boolean }
 * Without apply: checks the uploaded backup and returns what it contains and what importing it would change.
 * With apply: imports it (after saving a "before-import" backup of the current state).
 */
export async function POST(req: Request) {
  const { key, mode, apply } = (await req.json()) as { key?: string; mode?: ImportMode; apply?: boolean };
  if (!key) return Response.json({ error: "Upload a backup first" }, { status: 400 });
  const m: ImportMode = mode === "merge" ? "merge" : "replace";
  try {
    return Response.json(apply ? await applyImport(key, m) : await previewImport(key, m));
  } catch (e) {
    console.error(e);
    // an upload that can't be imported is of no further use
    if (isImportKey(key)) await storage.remove(key).catch(() => {});
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
