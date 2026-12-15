/**
 * Print studio: the products, their print surfaces (at real print size) and the shape of a design variation.
 * Safe to import from client components (no Node APIs).
 */

export type Product = "idcard" | "tshirt" | "tote" | "cap";
export type Surface = "front" | "back" | "lanyard" | "leftSleeve" | "rightSleeve";
/** Sleeve prints, named from the wearer's side. */
export const SLEEVES = ["leftSleeve", "rightSleeve"] as const;
export type BadgeType = "Organizer" | "Speaker" | "Attendee" | "Volunteer";

/** One printed side. `width`×`height` is the HTML canvas in CSS px; × `scale` gives the 300 dpi print file. */
export type SurfaceSpec = { label: string; inches: [number, number]; width: number; height: number; scale: number; transparent: boolean; note?: string };

export const DPI = 300;
/** The lanyard is designed as one tile and printed repeated along the strap. */
export const LANYARD_REPEAT = 6;

/** Each badge type's colour, as a brand palette key (the hex comes from the active brand). */
export const BADGE_TYPES: Record<BadgeType, string> = { Organizer: "primary", Speaker: "accent", Attendee: "secondary", Volunteer: "muted" };

type Fabric = { hex: string; label: string };
export const PRODUCTS: Record<Product, { label: string; surfaces: Partial<Record<Surface, SurfaceSpec>>; fabrics: Fabric[]; aiHint: string }> = {
  idcard: {
    label: "ID card",
    surfaces: {
      front: { label: "Card front", inches: [2.953, 3.937], width: 886, height: 1181, scale: 1, transparent: false, note: "75 × 100 mm card stock in a clear sleeve" },
      back: { label: "Card back", inches: [2.953, 3.937], width: 886, height: 1181, scale: 1, transparent: false, note: "75 × 100 mm card stock in a clear sleeve" },
      lanyard: { label: "Lanyard", inches: [6, 0.79], width: 600, height: 79, scale: 3, transparent: false, note: `20 mm strap, one 6 in repeat (printed ×${LANYARD_REPEAT})` },
    },
    fabrics: [],
    aiHint: "e.g. bold colour band per badge type, a geometric pattern at the top, big sponsor logo on both sides",
  },
  tshirt: {
    label: "T-shirt",
    surfaces: {
      front: { label: "Front print", inches: [10, 12], width: 1000, height: 1200, scale: 3, transparent: true },
      back: { label: "Back print", inches: [12, 14], width: 1200, height: 1400, scale: 3, transparent: true },
      leftSleeve: { label: "Left sleeve", inches: [4, 4], width: 400, height: 400, scale: 3, transparent: true, note: "short sleeve, outer arm; bottom edge towards the hem" },
      rightSleeve: { label: "Right sleeve", inches: [4, 4], width: 400, height: 400, scale: 3, transparent: true, note: "short sleeve, outer arm; bottom edge towards the hem" },
    },
    fabrics: [
      { hex: "#F7F7F5", label: "White" },
      { hex: "#16181D", label: "Black" },
      { hex: "#1F2A44", label: "Navy" },
      { hex: "#B9BEC6", label: "Heather grey" },
    ],
    aiHint: "e.g. the tagline in huge type, an event ticket, the mark oversized and running off the edge (not a uniform)",
  },
  tote: {
    label: "Tote bag",
    surfaces: { front: { label: "Print", inches: [10, 10], width: 1000, height: 1000, scale: 3, transparent: true } },
    fabrics: [
      { hex: "#E9DFCC", label: "Natural canvas" },
      { hex: "#16181D", label: "Black" },
      { hex: "#1F2A44", label: "Navy" },
      { hex: "#F7F7F5", label: "White" },
    ],
    aiHint: "e.g. one-colour line illustration with the logo underneath",
  },
  cap: {
    label: "Cap",
    surfaces: { front: { label: "Front panel", inches: [4, 2.25], width: 800, height: 450, scale: 1.5, transparent: true, note: "embroidery or print" } },
    fabrics: [
      { hex: "#16181D", label: "Black" },
      { hex: "#1F2A44", label: "Navy" },
      { hex: "#F7F7F5", label: "White" },
    ],
    aiHint: "e.g. just the mark with the year underneath, simple enough to embroider",
  },
};

export type SurfaceDesign = { html: string; css: string };
export type Variation = {
  id: string;
  product: Product;
  name: string;
  description?: string;
  source: "brand" | "ai";
  surfaces: Partial<Record<Surface, SurfaceDesign>>;
  prompt?: string;
  createdAt?: string;
  /** Printed once per person, with their name and entry QR code (ID cards); otherwise once per badge type. */
  personal?: boolean;
  /** The brand an AI design was made for (built-in designs suit every brand). */
  brand?: string;
};

/**
 * Someone with a named ID card: their name and organisation are printed (nobody writes them in by pen) with a QR code
 * that is theirs alone, for check-in or the entrance. `code` is the ticket ID when the list comes from ticketing.
 */
export type Person = { id: string; name: string; org: string; type: BadgeType; code: string };
/** Shown on the named card's preview until a person is picked. */
export const SAMPLE_PERSON: Person = { id: "sample", name: "Your Name", org: "Organisation", type: "Attendee", code: "SAMPLE-0000" };
/** What each QR code holds: the person's code by default, or a link with {code} in it for a check-in page. */
export const DEFAULT_QR = "{code}";
export const qrText = (template: string, p: Pick<Person, "code">) => (template.includes("{code}") ? template.replaceAll("{code}", p.code) : p.code);
export type Sponsor = { name: string; role: string; logo: string };
export const DEFAULT_SPONSOR: Sponsor = { name: "", role: "Lanyard partner", logo: "" };

export const surfacesOf = (p: Product) => Object.keys(PRODUCTS[p].surfaces) as Surface[];

/** The print file size in pixels (the lanyard is the whole strap). */
export function printPixels(p: Product, s: Surface) {
  const spec = PRODUCTS[p].surfaces[s]!;
  const repeat = s === "lanyard" ? LANYARD_REPEAT : 1;
  return { width: Math.round(spec.width * spec.scale * repeat), height: Math.round(spec.height * spec.scale) };
}

/** Light fabric gets dark ink, dark fabric gets white ink. */
export function isLight(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35;
}

/** Query string for /api/merch/doc and /api/merch/print. */
export function surfaceQuery(v: string, s: Surface, opts: { type?: BadgeType; fabric?: string; bust?: string; person?: string }) {
  const q = new URLSearchParams({ v, s });
  if (opts.person) q.set("p", opts.person);
  if (opts.type) q.set("type", opts.type);
  if (opts.fabric) q.set("fabric", opts.fabric);
  if (opts.bust) q.set("t", opts.bust);
  return q.toString();
}
