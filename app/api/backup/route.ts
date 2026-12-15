import { backupKey, createBackup, listBackups } from "@/lib/backup";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";
export const maxDuration = 300;

// GET: saved backups (exports and the automatic "before-import" ones) and where this app stores its data.
export async function GET() {
  try {
    return Response.json({ storage: storage.kind, backups: await listBackups() });
  } catch (e) {
    // e.g. wrong R2 keys or bucket name: show the storage error (it never contains the keys)
    const err = e as Error & { Code?: string };
    return Response.json({ storage: storage.kind, error: `Storage error: ${err.Code ?? err.name}: ${err.message}` }, { status: 500 });
  }
}

// POST: make a new .studio.zip of everything; download it from /api/backup/download?name=…
export async function POST() {
  try {
    const { manifest, ...backup } = await createBackup();
    return Response.json({ backup, counts: manifest.counts, downloadUrl: `/api/backup/download?name=${encodeURIComponent(backup.name)}` });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

// DELETE ?name=…&confirm=yes: remove one saved backup (user-confirmed; the downloaded copy isn't affected).
export async function DELETE(req: Request) {
  const q = new URL(req.url).searchParams;
  const key = backupKey(q.get("name") ?? "");
  if (!key) return Response.json({ error: "Unknown backup" }, { status: 404 });
  if (q.get("confirm") !== "yes") return Response.json({ error: "Confirmation required" }, { status: 400 });
  await storage.remove(key);
  return Response.json({ backups: await listBackups() });
}
