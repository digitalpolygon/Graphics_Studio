import path from "node:path";
import { CORE_COLORS, brandKey, getBrand, getSettings, keys, listBrandIds, saveBrand, saveSettings, type Brand, type FontDef } from "@/lib/config";
import { listFonts } from "@/lib/fonts";
import { storage } from "@/lib/storage";

const history = (id: string) => brandKey(id, "history");

async function versions(id: string) {
  // every version is kept forever; the list just shows the newest 50
  return (await storage.list(history(id))).map((e) => path.posix.basename(e.key)).filter((f) => f.endsWith(".md")).sort().reverse().slice(0, 50);
}

async function full(id: string) {
  const { themes: _themes, ...brand } = await getBrand(id);
  return {
    brand,
    guidelines: (await storage.readText(brandKey(id, "guidelines.md"))) ?? "",
    defaultGuidelines: (await storage.readText(keys.guidelinesDefault)) ?? "",
    history: await versions(id),
    fonts: await listFonts(),
  };
}

const exists = async (id: string) => (await listBrandIds()).includes(id);

// GET: the brand, its guidelines and their previous versions (?version=<file> returns one old version).
export async function GET(req: Request, ctx: RouteContext<"/api/brands/[id]">) {
  const { id } = await ctx.params;
  if (!(await exists(id))) return Response.json({ error: "Not found" }, { status: 404 });
  const version = new URL(req.url).searchParams.get("version");
  if (version) {
    const text = await storage.readText(`${history(id)}/${path.basename(version)}`);
    return text !== null ? Response.json({ guidelines: text }) : Response.json({ error: "Not found" }, { status: 404 });
  }
  return Response.json(await full(id));
}

/** An asset path (relative to /assets), or undefined for an empty or unsafe one. */
const assetPath = (v: unknown) => (typeof v === "string" && v.trim() && !v.includes("..") ? v.trim().replace(/^\/+|^assets\//g, "") : undefined);

// PUT any subset of { brand: { name, logo, info, colors, fonts, rules }, guidelines }.
export async function PUT(req: Request, ctx: RouteContext<"/api/brands/[id]">) {
  const { id } = await ctx.params;
  if (!(await exists(id))) return Response.json({ error: "Not found" }, { status: 404 });
  const p = (await req.json()) as { brand?: Partial<Brand>; guidelines?: string };
  const errors: string[] = [];

  if (p.guidelines !== undefined) {
    const current = (await storage.readText(brandKey(id, "guidelines.md"))) ?? "";
    if (p.guidelines !== current) {
      // keep a copy of the previous version (never pruned)
      await storage.write(`${history(id)}/guidelines-${new Date().toISOString().replace(/[:.]/g, "-")}.md`, current);
      await storage.write(brandKey(id, "guidelines.md"), p.guidelines);
    }
  }

  if (p.brand) {
    const b = await getBrand(id);
    const n = p.brand;
    if (n.name !== undefined) {
      if (!n.name.trim()) errors.push("The brand needs a name.");
      else b.name = n.name.trim().slice(0, 80);
    }
    if (n.logo) b.logo = Object.fromEntries(Object.entries(n.logo).map(([k, v]) => [k, assetPath(v)]).filter(([, v]) => v));
    if (n.info) {
      const socials = (Array.isArray(n.info.socials) ? n.info.socials : [])
        .filter((s) => s && (s.label?.trim() || s.handle?.trim()))
        .map((s) => ({ icon: String(s.icon || "globe").trim(), label: String(s.label ?? "").trim(), handle: String(s.handle ?? "").trim() }));
      const text = Object.fromEntries(Object.entries(n.info).filter(([k, v]) => k !== "socials" && typeof v === "string").map(([k, v]) => [k, (v as string).trim()]).filter(([, v]) => v));
      b.info = { ...text, socials };
    }
    if (n.colors) {
      const colors: Brand["colors"] = {};
      for (const [k, c] of Object.entries(n.colors)) {
        const key = k.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!key) continue;
        if (!/^#[0-9a-f]{6}$/i.test(c?.hex ?? "")) errors.push(`${key}: "${c?.hex}" is not a #RRGGBB colour`);
        else colors[key] = { hex: c.hex.toUpperCase(), label: String(c.label ?? "").trim() || (CORE_COLORS[key]?.label ?? key) };
      }
      // templates and themes are built on the core colours, so they can't be removed
      const missing = Object.keys(CORE_COLORS).filter((k) => !colors[k]);
      if (missing.length) errors.push(`Keep the core colours: ${missing.join(", ")}.`);
      b.colors = colors;
    }
    if (n.fonts) {
      const library = await listFonts();
      for (const [role, f] of Object.entries(n.fonts)) {
        const family = typeof f === "string" ? f : (f as FontDef)?.family;
        const font = library.find((x) => x.family === family);
        if (!font) errors.push(`${role}: “${family}” isn't in the font library. Add it first.`);
        else b.fonts[role] = font;
      }
    }
    if (Array.isArray(n.rules)) b.rules = n.rules.map((r) => String(r).trim()).filter(Boolean);
    if (!errors.length) await saveBrand(b);
  }

  if (errors.length) return Response.json({ error: errors.join(" ") }, { status: 400 });
  return Response.json(await full(id));
}

// DELETE ?confirm=<id>: removes the brand (never the last one). Its posts stay and open with the active brand.
export async function DELETE(req: Request, ctx: RouteContext<"/api/brands/[id]">) {
  const { id } = await ctx.params;
  if (new URL(req.url).searchParams.get("confirm") !== id) return Response.json({ error: "Confirmation required" }, { status: 400 });
  const ids = await listBrandIds();
  if (!ids.includes(id)) return Response.json({ error: "Not found" }, { status: 404 });
  if (ids.length === 1) return Response.json({ error: "Keep at least one brand." }, { status: 400 });
  await storage.remove((await storage.list(`${keys.brands}/${id}`)).map((e) => e.key));
  const s = await getSettings();
  if (s.activeBrand === id) await saveSettings({ ...s, activeBrand: ids.find((x) => x !== id) });
  return Response.json({ ok: true });
}
