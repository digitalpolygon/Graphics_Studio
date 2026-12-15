import { getBadges } from "@/lib/badgesServer";
import { findVariation, surfaceDocument } from "@/lib/merchServer";
import { originOf } from "@/lib/request";
import type { BadgeType, Surface } from "@/lib/merch";

export const runtime = "nodejs";

// GET ?v=&s=&type=&fabric=&p=&repeat= → the HTML of one print surface (the preview iframes load this).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const variation = await findVariation(q.get("v") ?? "");
  if (!variation) return new Response("Not found", { status: 404 });
  try {
    // a named card shows the person picked (?p=), with the QR code as printed
    const badges = variation.personal ? await getBadges() : undefined;
    const doc = await surfaceDocument({
      person: badges?.people.find((x) => x.id === q.get("p")),
      qrTemplate: badges?.qrTemplate,
      variation,
      surface: (q.get("s") ?? "front") as Surface,
      type: (q.get("type") ?? undefined) as BadgeType | undefined,
      fabric: q.get("fabric") ?? undefined,
      repeat: Number(q.get("repeat") ?? 1),
      baseUrl: originOf(req),
    });
    return new Response(doc.html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }
}
