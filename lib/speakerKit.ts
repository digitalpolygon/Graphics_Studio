/**
 * Speaker kit: branded presentation and documentation templates for speakers, and the guidelines they follow.
 * Safe to import from client components (no Node APIs).
 */

export type Kind = "deck" | "doc";
export type Theme = "light" | "dark";
export const THEMES: Theme[] = ["light", "dark"];

/** One slide (deck) or page (doc) type. Every template of a kind has every layout, in this order. */
export type KitLayout = { id: string; label: string; cover?: boolean };

export const KINDS: Record<Kind, { label: string; noun: string; width: number; height: number; scale: number; size: string; layouts: KitLayout[] }> = {
  deck: {
    label: "Presentation",
    noun: "slide",
    width: 1920,
    height: 1080,
    scale: 1,
    size: "16:9 · 1920 × 1080",
    layouts: [
      { id: "title", label: "Title", cover: true },
      { id: "speaker", label: "About the speaker" },
      { id: "agenda", label: "Agenda" },
      { id: "section", label: "Section divider", cover: true },
      { id: "content", label: "Title and bullets" },
      { id: "split", label: "Text and image" },
      { id: "code", label: "Code" },
      { id: "statement", label: "Key message" },
      { id: "thanks", label: "Thank you / Q&A", cover: true },
    ],
  },
  doc: {
    label: "Documentation",
    noun: "page",
    // A4 at 96 dpi; exported 2× for images
    width: 793,
    height: 1122,
    scale: 2,
    size: "A4 portrait · 210 × 297 mm",
    layouts: [
      { id: "cover", label: "Cover", cover: true },
      { id: "contents", label: "Contents" },
      { id: "body", label: "Chapter" },
      { id: "figure", label: "Code, figure and table" },
      { id: "back", label: "Back cover", cover: true },
    ],
  },
};

/**
 * A template: one stylesheet for all its layouts plus the decoration ("frame") drawn behind them. The layout markup is
 * shared by every template of a kind (lib/speakerKitDesigns.ts), so all templates take the same content.
 */
export type KitTemplate = {
  id: string;
  kind: Kind;
  name: string;
  description: string;
  /** Who it suits, shown as a hint. */
  best: string;
  css: string;
  /** Decoration behind cover layouts and inner layouts; a layout id overrides either. */
  frames: { cover: string; inner: string } & Partial<Record<string, string>>;
};

/**
 * How the speaker's content is drawn: `sample` shows it; `blank` hides it with its rules (the background to build on);
 * `shapes` keeps its boxes (cards, code block, photo frame) but not the text, rules or bullet dots, which the PowerPoint
 * download adds back as editable text and shapes.
 */
export type KitMode = "sample" | "blank" | "shapes";
export const MODE_CSS: Record<KitMode, string> = {
  sample: "",
  blank: ".t,.rule{visibility:hidden!important}",
  shapes: ".t,.t *{color:transparent!important;-webkit-text-fill-color:transparent!important}.rule,.bullets li::before{visibility:hidden!important}",
};

/** What a speaker can type to preview the templates with their own talk. */
export type Details = { title?: string; speaker?: string; role?: string };
export const SAMPLE: Required<Details> = { title: "Your talk title goes *here*", speaker: "Speaker name", role: "Role, Company" };

/** Query string for /api/speaker-kit/doc and /api/speaker-kit/export. `layout` "all" is every layout in order. */
export function kitQuery(t: string, layout: string, theme: Theme, opts: { blank?: boolean; details?: Details } = {}) {
  const q = new URLSearchParams({ t, l: layout, theme });
  if (opts.blank) q.set("blank", "1");
  for (const [k, v] of Object.entries(opts.details ?? {})) if (v?.trim()) q.set(k, v.trim());
  return q.toString();
}

/** What the guidelines say about the active brand: its name, a file-name prefix and its font families. */
export type KitBrand = { name: string; slug: string; fonts: { heading: string; display: string; body: string } };

/** Recommended file name for a submission: <brand>_<speaker>_<talk>. */
export const fileName = (prefix: string, speaker: string, title: string) =>
  `${prefix}_${[speaker, title].map((s) => s.toLowerCase().replace(/\*/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x").join("_")}`;

/** "A, B and C" */
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : (xs[0] ?? ""));

/* ---------------------------------------------------------------- guidelines */

export type GuideSection = { id: string; title: string; intro?: string; points: string[] };

/** The speaker guidelines for a brand: shown on the Guidelines tab and saved as GUIDELINES.txt in every kit download. */
export function guidelines(b: KitBrand): GuideSection[] {
  const { heading, display, body } = b.fonts;
  const families = list([...new Set([display, heading, body].filter(Boolean))]);
  return [
    {
      id: "why",
      title: "Why one look",
      intro: `Every session at ${b.name} uses the same branded templates, so the programme feels like one event on stage, on the recordings and in the shared slides.`,
      points: [
        `Use only the ${b.name} templates for your slides and your session documentation.`,
        "Don't use company, agency or other event templates, colours or backgrounds.",
        "Your company logo may appear once, on the About the speaker slide, no larger than your photo.",
      ],
    },
    {
      id: "start",
      title: "Getting started",
      points: [
        "Pick a presentation template (and a documentation template if your session has a handout or written guide).",
        "Choose Light or Dark. Light works best in bright rooms and for print; Dark suits darker halls and code-heavy talks. Keep one theme for the whole deck.",
        "Download the PowerPoint file (slides) or the Word file (documentation). Replace the sample text; add slides with New Slide, where every layout of the template is ready to use.",
        "Keynote, Google Slides, Pages and Google Docs open these files too. For any other tool, use the backgrounds (PNG) and the sample PDF.",
        "Export to PDF, name the file as below and submit it with your source file.",
      ],
    },
    {
      id: "tools",
      title: "Working in your tool",
      points: [
        "PowerPoint and Keynote: open the downloaded .pptx. New Slide (or the layout menu) lists every layout of the template; don't move or resize the artwork.",
        "Google Slides: File → Import slides, or upload the .pptx to Drive and open it with Google Slides; the layouts come with it.",
        "Word, Pages or Google Docs: open the downloaded .docx. The design sits behind every page, page numbers update by themselves and the headings feed the table of contents.",
        "Only have the PNG backgrounds? Use them as slide or page backgrounds, as below.",
        "PowerPoint: Design → Slide Size → Widescreen (16:9). Right-click a slide → Format Background → Picture fill → Insert the PNG. For a reusable master: View → Slide Master, set the background on each layout.",
        "Keynote: choose a Wide (16:9) theme. Format → Background → Image Fill, or edit the master slides (Edit Master Slides) once and reuse them.",
        "Google Slides: File → Page setup → Widescreen 16:9. Slide → Change background → Choose image, or Slide → Edit theme to set it on the layouts.",
        "Documentation: write in Word, Google Docs or Pages on A4, use the page backgrounds as full-page images behind the text, then export to PDF.",
      ],
    },
    {
      id: "type",
      title: "Fonts and colours",
      intro: `The templates use ${families}. Install them before editing the PowerPoint or Word file so the text looks as designed (if they are Google Fonts, Google Slides and Google Docs have them built in).`,
      points: [
        `Headlines: ${display}${heading && heading !== display ? ` (or ${heading})` : ""}, bold. Body text: ${body}, regular or medium.`,
        "If a brand font isn't available, use Arial; never use decorative or script fonts.",
        "Use the brand colours only: the primary colour for headlines (white on Dark), the accent colour to highlight one key word per slide, the secondary colour for details.",
        `Don't recolour, stretch, crop or redraw the ${b.name} logo, and don't move it from where the template puts it.`,
      ],
    },
    {
      id: "slides",
      title: "Slide content",
      points: [
        "One idea per slide; three to five short bullet points at most.",
        "Body text at least 24 pt, titles 40 pt or more, code at least 20 pt, so the back row can read it.",
        "Sentence case for titles; no full stops at the end of bullets.",
        "Keep text inside the template's margins and clear of the logo, the footer and the decorations.",
        "Use screenshots and diagrams at full resolution; crop browser chrome and personal data out of screenshots.",
        "Check contrast: dark text on Light, white text on Dark. Never put text over a busy part of a photo.",
        "Add alt text to images and keep the reading order sensible, as the slides are shared after the event.",
        "Start with the Title and About the speaker slides; end with the Thank you / Q&A slide.",
      ],
    },
    {
      id: "docs",
      title: "Documentation",
      points: [
        "A4 portrait, exported to PDF. Start with the Cover page and end with the Back cover.",
        "Use numbered chapter headings, short paragraphs and the Note box for tips and warnings.",
        "Code in the template's code block (monospaced, at least 9 pt); give every figure and table a numbered caption.",
        "Link to the repository, slides or recording on the back cover.",
      ],
    },
    {
      id: "submit",
      title: "Submitting",
      points: [
        "Export to PDF (fonts embedded) and keep it under 50 MB.",
        "Also send the source file (.pptx, .key or a Google Slides link with view access) so the team can fix last-minute issues.",
        `Name files ${fileName(b.slug, "your-name", "talk-title")}.pdf (lowercase, hyphens, no spaces).`,
        "Submit by the deadline in your speaker confirmation email. The programme team checks every deck against these guidelines and may ask for changes.",
      ],
    },
  ];
}

/** The submission checklist on the Guidelines tab. */
export function checklist(b: KitBrand) {
  return [
    `Made with a ${b.name} template, one theme throughout`,
    "16:9 slides (1920 × 1080) / A4 pages, brand fonts installed",
    "Title slide, About the speaker and Thank you / Q&A slides included",
    "Only the brand fonts and colours; logo untouched",
    "Body text 24 pt or larger; code 20 pt or larger",
    "Text inside the margins, clear of logo and footer",
    "Images sharp, cropped, with alt text",
    `Exported to PDF under 50 MB, named ${fileName(b.slug, "your-name", "talk-title")}.pdf`,
    "Source file or Google Slides link included",
  ];
}

export const DOS = [
  "Use the templates exactly as designed",
  "Keep one idea per slide",
  "Highlight one key word in the accent colour",
  "Use large type and real screenshots",
  "Credit images and code you didn't make",
];
export const DONTS = [
  "Add your company's template or colours",
  "Move, recolour or stretch the logo",
  "Fill slides with small text",
  "Mix the Light and Dark themes",
  "Add other event or sponsor branding",
];

/** GUIDELINES.txt for the kit downloads. */
export function guidelinesText(b: KitBrand) {
  const out = [`${b.name} · Speaker guidelines`, ""];
  for (const s of guidelines(b)) {
    out.push(s.title.toUpperCase());
    if (s.intro) out.push(s.intro);
    out.push(...s.points.map((p) => `- ${p}`), "");
  }
  out.push("DO", ...DOS.map((p) => `+ ${p}`), "", "DON'T", ...DONTS.map((p) => `x ${p}`), "", "CHECKLIST", ...checklist(b).map((p) => `[ ] ${p}`), "");
  return out.join("\n");
}
