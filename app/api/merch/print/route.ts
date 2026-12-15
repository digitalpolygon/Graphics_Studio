import { screenshot } from "@/lib/export";
import { getBadges } from "@/lib/badgesServer";
import { findVariation, printRepeat, surfaceDocument } from "@/lib/merchServer";
import { originOf } from "@/lib/request";
import type { BadgeType, Surface } from "@/lib/merch";

export const runtime = "nodejs";
export const maxDuration = 120;

// GET ?v=&s=&type=&fabric=&p= → the 300 dpi PNG print file of one surface (transparent for fabric; the full strap for the lanyard).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const variation = await findVariation(q.get("v") ?? "");
  if (!variation) return new Response("Not found", { status: 404 });
  const surface = (q.get("s") ?? "front") as Surface;
  try {
    // a named card shows the person picked (?p=), with the QR code as printed
    const badges = variation.personal ? await getBadges() : undefined;
    const doc = await surfaceDocument({
      person: badges?.people.find((x) => x.id === q.get("p")),
      qrTemplate: badges?.qrTemplate,
      variation,
      surface,
      type: (q.get("type") ?? undefined) as BadgeType | undefined,
      fabric: q.get("fabric") ?? undefined,
      repeat: printRepeat(surface),
      baseUrl: originOf(req),
    });
    const png = await screenshot(doc.html, doc.width, doc.height, { format: "png", scale: doc.spec.scale, transparent: doc.spec.transparent });
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("print file failed", e);
    return new Response(`Print file failed: ${(e as Error).message}`, { status: 500 });
  }
}
