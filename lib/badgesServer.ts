import { randomBytes } from "node:crypto";
import { activeBrandId, getBrand, keys } from "./config";
import { storage } from "./storage";
import { initials } from "./merchBrand";
import { BADGE_TYPES, DEFAULT_QR, type BadgeType, type Person } from "./merch";

/** The people with named ID cards and what their QR codes hold, per brand: data/badges/<brand>.json. */
const fileOf = (brandId: string) => `${keys.data}/badges/${brandId.replace(/[^a-z0-9-]/g, "")}.json`;
export type Badges = { people: Person[]; qrTemplate: string };

// no 0/O, 1/I/L: the code is also printed under the QR, for reading out at the entrance
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const randomCode = (prefix: string) => `${prefix}-${Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join("")}`;
const randomId = () => randomBytes(6).toString("hex");

/**
 * The list as saved: names trimmed, unknown badge types made Attendee, and every person a code no one else has (their
 * own, e.g. a ticket ID from the import, or a new random one).
 */
export function normalizeBadges(raw: unknown, prefix = "ID"): Badges {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Badges>;
  const taken = new Set<string>();
  const ids = new Set<string>();
  const people = (Array.isArray(r.people) ? r.people : []).slice(0, 5000).flatMap((x): Person[] => {
    const p = (x && typeof x === "object" ? x : {}) as Partial<Person>;
    const name = String(p.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return [];
    let code = String(p.code ?? "").trim().slice(0, 64);
    if (!code || taken.has(code)) do code = randomCode(prefix); while (taken.has(code));
    taken.add(code);
    let id = typeof p.id === "string" && /^[a-z0-9]{4,24}$/.test(p.id) ? p.id : randomId();
    while (ids.has(id)) id = randomId();
    ids.add(id);
    const type = (Object.keys(BADGE_TYPES) as BadgeType[]).find((t) => t.toLowerCase() === String(p.type ?? "").trim().toLowerCase()) ?? "Attendee";
    return [{ id, name, org: String(p.org ?? "").replace(/\s+/g, " ").trim().slice(0, 60), type, code }];
  });
  const qrTemplate = typeof r.qrTemplate === "string" && r.qrTemplate.trim() ? r.qrTemplate.trim().slice(0, 300) : DEFAULT_QR;
  return { people, qrTemplate };
}

export const getBadges = async () => normalizeBadges(await storage.readJson<unknown>(fileOf(await activeBrandId()), {}));
/** Saves the active brand's list; new codes start with the brand's initials (e.g. SB-…). */
export async function saveBadges(b: unknown): Promise<Badges> {
  const brand = await getBrand();
  const clean = normalizeBadges(b, initials(brand.name).replace(/[^A-Z0-9]/g, "") || "ID");
  await storage.writeJson(fileOf(brand.id), clean);
  return clean;
}
