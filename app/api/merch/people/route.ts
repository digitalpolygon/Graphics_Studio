import { getBadges, saveBadges } from "@/lib/badgesServer";

export const runtime = "nodejs";

// GET: the people with named ID cards (name, organisation, badge type, entry code) and what their QR codes hold.
export async function GET() {
  return Response.json(await getBadges());
}

// PUT { people, qrTemplate }: replace the list. People without a code (or with one already taken) get a new unique one.
export async function PUT(req: Request) {
  const body = (await req.json()) as { people?: unknown; qrTemplate?: unknown };
  if (!Array.isArray(body.people)) return Response.json({ error: "Nothing to save" }, { status: 400 });
  return Response.json(await saveBadges(body));
}
