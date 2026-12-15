import { addGoogleFont, listFonts } from "@/lib/fonts";

// GET: the font library brands pick from.
export async function GET() {
  return Response.json({ fonts: await listFonts() });
}

// POST { family }: download a Google Font into the library.
export async function POST(req: Request) {
  const { family } = (await req.json()) as { family?: string };
  try {
    const font = await addGoogleFont(String(family ?? ""));
    return Response.json({ font, fonts: await listFonts() });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
