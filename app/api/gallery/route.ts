import { listGallery, listGalleryTrash, makeFolder, moveFile, removeFolder, saveUploads, trashFiles, type Root } from "@/lib/gallery";

export const runtime = "nodejs";
export const maxDuration = 120;

const rootOf = (v: unknown): Root => (v === "reference" ? "reference" : "assets");
const fail = (e: unknown) => Response.json({ error: (e as Error).message }, { status: 400 });

// GET ?root=assets|reference → folders + files (with where each asset is used); ?trash=1 → the gallery trash.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("trash") === "1") return Response.json({ trash: await listGalleryTrash() });
  return Response.json(await listGallery(rootOf(q.get("root"))));
}

// POST multipart { root, folder, files[] }: upload (never overwrites; a clash gets "-2").
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return Response.json({ error: "No files" }, { status: 400 });
    if (files.some((f) => f.size > 200 * 1024 * 1024)) return Response.json({ error: "A file is larger than 200 MB" }, { status: 400 });
    const saved = await saveUploads(rootOf(form.get("root")), String(form.get("folder") ?? ""), files);
    return Response.json({ saved, skipped: files.length - saved.length });
  } catch (e) {
    return fail(e);
  }
}

// PATCH { action: "mkdir" | "rmdir" | "move", root, folder?, from?, toFolder?, name? }
export async function PATCH(req: Request) {
  try {
    const b = (await req.json()) as { action: string; root: Root; folder?: string; from?: string; toFolder?: string; name?: string };
    const root = rootOf(b.root);
    if (b.action === "mkdir") return Response.json({ folder: await makeFolder(root, b.folder ?? "") });
    if (b.action === "rmdir") return Response.json({ ok: await removeFolder(root, b.folder ?? "") ?? true });
    if (b.action === "move") return Response.json({ path: await moveFile(root, b.from ?? "", b.toFolder ?? "", b.name) });
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}

// DELETE { root, paths, confirm: "yes" }: user-confirmed; moves the files to the gallery trash (restorable).
export async function DELETE(req: Request) {
  try {
    const b = (await req.json()) as { root: Root; paths: string[]; confirm?: string };
    if (b.confirm !== "yes") return Response.json({ error: "Confirmation required" }, { status: 400 });
    await trashFiles(rootOf(b.root), b.paths ?? []);
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
