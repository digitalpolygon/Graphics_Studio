import { deleteVariation, listVariations, renameVariation, setSponsor } from "@/lib/merchServer";
import type { Sponsor } from "@/lib/merch";

export const runtime = "nodejs";

// GET: every print design (AI ones newest first, then the built-in brand designs) and the lanyard sponsor.
export async function GET() {
  return Response.json(await listVariations());
}

// PUT { sponsor } · PATCH { id, name } (rename an AI design)
export async function PUT(req: Request) {
  const { sponsor } = (await req.json()) as { sponsor: Sponsor };
  await setSponsor({ name: String(sponsor.name ?? "").trim(), role: String(sponsor.role ?? "").trim(), logo: String(sponsor.logo ?? "").trim() });
  return Response.json(await listVariations());
}

export async function PATCH(req: Request) {
  const { id, name } = (await req.json()) as { id: string; name: string };
  if (name?.trim()) await renameVariation(id, name.trim());
  return Response.json(await listVariations());
}

// DELETE ?id= (AI designs only; built-in ones aren't stored)
export async function DELETE(req: Request) {
  await deleteVariation(new URL(req.url).searchParams.get("id") ?? "");
  return Response.json(await listVariations());
}
