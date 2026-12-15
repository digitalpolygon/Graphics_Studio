import { storage } from "./storage";

// All config is read from storage on every call so edits apply without a restart.
export const ROOT = process.cwd();
/** Storage keys (see lib/storage.ts). */
export const keys = {
  /** One folder per brand: brands/<id>/brand.json, guidelines.md and history/ (previous guidelines). */
  brands: "brands",
  /** Starter guidelines for a new brand (shipped with the app). */
  guidelinesDefault: "config/guidelines.default.md",
  settings: "config/settings.json",
  categories: "config/categories.json",
  templates: "templates",
  assets: "assets",
  references: "reference-designs",
  prompts: "prompts",
  data: "data",
};
export const promptKey = (name: string) => `${keys.prompts}/${name}`;

export type ColorDef = { hex: string; label: string };
export type FontDef = { family: string; file: string; weights: number[]; use?: string };
export type Theme = Record<string, string>;

export type Social = { icon: string; label: string; handle: string };
/** Logo files, as paths relative to /assets. Missing white versions are the colour logo turned white with CSS. */
export type BrandLogos = { main?: string; white?: string; stacked?: string; stackedWhite?: string; mark?: string; markWhite?: string };

export type Brand = {
  /** The brand's folder name under brands/ (set when read). */
  id: string;
  name: string;
  logo: BrandLogos;
  /** Facts templates and the AI reuse. Every field is optional except socials. */
  info: Record<string, unknown> & {
    tagline?: string;
    website?: string;
    dates?: string;
    datesShort?: string;
    venue?: string;
    city?: string;
    socials: Social[];
  };
  colors: Record<string, ColorDef>;
  fonts: Record<string, FontDef | string>;
  /** Optional: hand-made theme role maps. Unset = derived from the core colours (deriveThemes). */
  themes?: Record<string, Theme | string>;
  typography: Record<string, unknown>;
  spacing: Record<string, unknown>;
  rules: string[];
};

/** The palette keys every brand has; templates and themes are built on these. Brands can add more colours. */
export const CORE_COLORS: Record<string, ColorDef> = {
  primary: { hex: "#1E1B4B", label: "Primary (headlines, dark backgrounds)" },
  secondary: { hex: "#4F46E5", label: "Secondary (chips, icons, second accent)" },
  accent: { hex: "#F59E0B", label: "Accent (highlights, buttons, rules)" },
  dark: { hex: "#0F0D2E", label: "Dark (darkest background)" },
  light: { hex: "#EEF0FB", label: "Light (light background tint)" },
  text: { hex: "#1F2937", label: "Text (body copy on light)" },
  muted: { hex: "#6B7280", label: "Muted (secondary text)" },
  white: { hex: "#FFFFFF", label: "White" },
};
export const FONT_ROLES = ["heading", "display", "condensed", "body"] as const;

/** Light, dark and mixed role maps from the core colours, so a new brand needs only its palette. */
export function deriveThemes(): Record<string, Theme> {
  const base = {
    inkAccent: "accent", inkAlt: "secondary", rule: "accent",
    accent: "accent", onAccent: "white", accent2: "secondary",
    chip: "secondary", onChip: "white", onFooter: "white",
  };
  const light: Theme = {
    ...base,
    bg: "white", bg2: "light", ink: "primary", text: "text", muted: "muted",
    surface: "white", surfaceBorder: "light", surfaceInk: "primary",
    panel: "white/78", panelInk: "primary", footer: "primary",
    dots: "secondary/10", pattern: "secondary/26", photoTint: "white/0",
  };
  return {
    light,
    dark: {
      ...base,
      bg: "dark", bg2: "primary", ink: "white", text: "white/88", muted: "white/70",
      surface: "white/8", surfaceBorder: "white/16", surfaceInk: "white",
      panel: "dark/72", panelInk: "white", footer: "dark",
      dots: "white/8", pattern: "white/22", photoTint: "dark/55",
    },
    mixed: { ...light, surface: "primary", surfaceBorder: "primary", surfaceInk: "white", panel: "primary/86", panelInk: "white", chip: "primary" },
  };
}

/** `kind: "blog"` marks a blog size: used only by blog posts, never offered for social posts. */
export type Size = { id: string; label: string; width: number; height: number; kind?: "blog" };
export type Settings = {
  sizes: Size[];
  defaultSize: string;
  variations: string[];
  exportScale: number;
  jpgQuality: number;
  /** After generating, render the design and let Claude check the screenshots and fix problems. */
  selfReview?: boolean;
  /** How hard Claude Code thinks per call (--effort). Lower = faster; unset = the CLI's default. */
  effort?: { generate?: Effort; review?: Effort };
  /** The brand new posts are made with (a folder under brands/). */
  activeBrand?: string;
};
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type Category = { id: string; name: string };

export const getSettings = () => storage.readJson<Settings>(keys.settings);
export const getCategories = () => storage.readJson<Category[]>(keys.categories);

export const brandKey = (id: string, file = "brand.json") => `${keys.brands}/${id.replace(/[^a-z0-9-]/g, "")}/${file}`;
export const brandSlug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "brand";

/** Every brand's id, sorted by name order of their folders. */
export async function listBrandIds(): Promise<string[]> {
  const ids = (await storage.list(keys.brands)).map((e) => /^brands\/([^/]+)\/brand\.json$/.exec(e.key)?.[1]).filter((x): x is string => !!x);
  return [...new Set(ids)].sort();
}

/** The active brand's id: the one in settings if it still exists, else the first brand. */
export async function activeBrandId(): Promise<string> {
  const [s, ids] = await Promise.all([getSettings(), listBrandIds()]);
  if (s.activeBrand && ids.includes(s.activeBrand)) return s.activeBrand;
  if (!ids.length) throw new Error("No brand yet: add one on the Brands page.");
  return ids[0];
}

/** A brand with every core colour and font role filled in and its themes derived (unless it has its own). */
export function normalizeBrand(id: string, b: Partial<Brand>): Brand {
  const fonts = { ...(b.fonts ?? {}) };
  const heading = (fonts.heading as FontDef | undefined) ?? { family: "Montserrat", file: "Montserrat", weights: [500, 600, 700, 800] };
  fonts.heading = heading;
  fonts.body ??= { family: "Inter", file: "Inter", weights: [400, 500, 600, 700] };
  fonts.display ??= heading;
  fonts.condensed ??= heading;
  return {
    id,
    name: b.name ?? id,
    logo: b.logo ?? {},
    info: { ...(b.info ?? {}), socials: b.info?.socials ?? [] },
    colors: { ...CORE_COLORS, ...(b.colors ?? {}) },
    fonts,
    themes: b.themes && Object.keys(b.themes).length ? b.themes : deriveThemes(),
    typography: b.typography ?? { headlineMaxChars: 48, subtextMaxChars: 160, ctaMaxChars: 32 },
    spacing: b.spacing ?? { safeMarginPct: 5.5, cornerRadius: 14, ctaRadius: 10 },
    rules: b.rules ?? [],
  };
}

/** A brand by id (default: the active brand). Falls back to the active brand when the id no longer exists. */
export async function getBrand(id?: string): Promise<Brand> {
  const ids = await listBrandIds();
  const use = id && ids.includes(id) ? id : await activeBrandId();
  return normalizeBrand(use, await storage.readJson<Partial<Brand>>(brandKey(use)));
}
export async function getGuidelines(id?: string): Promise<string> {
  const ids = await listBrandIds();
  const use = id && ids.includes(id) ? id : await activeBrandId();
  return (await storage.readText(brandKey(use, "guidelines.md"))) ?? "";
}
/** Saves the brand file (without its id, and without its themes while they're the derived ones). */
export async function saveBrand(b: Brand) {
  const { id, themes, ...rest } = b;
  const own = themes && JSON.stringify(themes) !== JSON.stringify(deriveThemes());
  await storage.writeJson(brandKey(id), own ? { ...rest, themes } : rest);
}

export const saveSettings = (s: Settings) => storage.writeJson(keys.settings, s);
export const saveCategories = (c: Category[]) => storage.writeJson(keys.categories, c);

/** The size with this id, else the default size of that kind of post (social by default). */
export async function findSize(id?: string, kind: "social" | "blog" = "social"): Promise<Size> {
  const s = await getSettings();
  const ofKind = s.sizes.filter((x) => (x.kind === "blog" ? "blog" : "social") === kind);
  return s.sizes.find((x) => x.id === id) ?? ofKind.find((x) => x.id === s.defaultSize) ?? ofKind[0] ?? s.sizes[0];
}

/** Palette keys only (skips "_note" style keys). */
export function palette(brand: Brand): Record<string, string> {
  return Object.fromEntries(
    Object.entries(brand.colors)
      .filter(([k]) => !k.startsWith("_"))
      .map(([k, v]) => [k, v.hex]),
  );
}
