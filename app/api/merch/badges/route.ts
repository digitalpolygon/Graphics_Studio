import { pdf } from "@/lib/export";
import { getBadges } from "@/lib/badgesServer";
import { findVariation, namedCardsDocument } from "@/lib/merchServer";
import { originOf } from "@/lib/request";
import { BADGE_TYPES, type BadgeType } from "@/lib/merch";

export const runtime = "nodejs";
export const maxDuration = 300;

// GET ?v=&type=&backs=0 → one PDF of every person's named card (75 × 100 mm pages, front then back per person), or only
// those of one badge type; backs=0 for the fronts only.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const variation = await findVariation(q.get("v") ?? "");
  if (!variation?.personal) return new Response("Not a named card design", { status: 404 });
  const type = q.get("type") as BadgeType | null;
  const { people, qrTemplate } = await getBadges();
  const list = type && type in BADGE_TYPES ? people.filter((p) => p.type === type) : people;
  if (!list.length) return new Response("No one on the list yet", { status: 400 });
  try {
    const html = await namedCardsDocument({ variation, people: list, qrTemplate, backs: q.get("backs") !== "0", baseUrl: originOf(req) });
    const file = await pdf(html, 886, 1181);
    return new Response(new Uint8Array(file), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("named cards failed", e);
    return new Response(`Named cards failed: ${(e as Error).message}`, { status: 500 });
  }
}
