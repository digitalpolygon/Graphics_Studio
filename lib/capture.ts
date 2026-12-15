// Browser-only: turns a rendered element into a self-contained snapshot that can be pasted into any other post.

/** Computed properties copied onto every element of the snapshot (layout, type, colour, effects). */
const PROPS = [
  "display", "position", "top", "right", "bottom", "left", "width", "height", "min-width", "min-height", "max-width", "max-height", "box-sizing",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "align-self", "flex-grow", "flex-shrink", "flex-basis", "order", "row-gap", "column-gap",
  "grid-template-columns", "grid-template-rows", "grid-column", "grid-row", "justify-items", "justify-self",
  "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "text-align", "text-decoration-line", "text-decoration-color", "text-decoration-thickness", "white-space", "word-break", "text-wrap", "vertical-align",
  "color", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-clip",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "box-shadow", "text-shadow", "opacity", "transform", "transform-origin", "rotate", "scale", "translate", "overflow", "object-fit", "object-position", "z-index",
  "clip-path", "filter", "backdrop-filter", "mix-blend-mode", "aspect-ratio", "mask-image", "mask-size", "mask-position", "mask-repeat",
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-opacity",
];
/** Values not worth writing out (browser defaults). */
const SKIP = new Set(["none", "normal", "auto", "0px", "visible", "static", "0", "1", "stretch", "start", "baseline", "repeat", "0% 0%", "auto auto", "row", "nowrap", "currentcolor", "rgba(0, 0, 0, 0)", "content-box", "border-box"]);
const KEEP_ALWAYS = new Set(["display", "width", "height", "box-sizing", "font-family", "font-size", "font-weight", "line-height", "color", "opacity"]);
/** Theme roles tried first when turning a colour back into a variable (so pasted text follows Light/Dark/Mixed). */
const ROLE_ORDER = ["ink", "ink-accent", "ink-alt", "text", "muted", "accent", "on-accent", "accent-2", "surface", "surface-border", "surface-ink", "panel", "panel-ink", "chip", "on-chip", "footer", "on-footer", "rule", "bg", "bg-2"];

export type Captured = { html: string; x: number; y: number; w: number; h: number; label: string };

/** Colour → var(--role) lookup built from the theme variables of the source document. */
function roleColours(doc: Document): Map<string, string> {
  const canvas = doc.querySelector(".canvas") as HTMLElement | null;
  const win = doc.defaultView!;
  const map = new Map<string, string>();
  if (!canvas) return map;
  const names = new Set<string>();
  doc.querySelectorAll("style").forEach((s) => {
    for (const m of (s.textContent ?? "").matchAll(/--([a-zA-Z][\w-]*)\s*:/g)) names.add(m[1]);
  });
  const ordered = [...ROLE_ORDER.filter((n) => names.has(n)), ...[...names].filter((n) => !ROLE_ORDER.includes(n) && !n.startsWith("c-")), ...[...names].filter((n) => n.startsWith("c-"))];
  const probe = doc.createElement("span");
  canvas.appendChild(probe);
  for (const n of ordered) {
    const v = win.getComputedStyle(canvas).getPropertyValue(`--${n}`).trim();
    if (!v || !/^(#|rgb|hsl|color-mix|oklch|[a-z]+$)/i.test(v)) continue;
    probe.style.color = "";
    probe.style.color = v;
    if (!probe.style.color) continue;
    const rgb = win.getComputedStyle(probe).color;
    if (!map.has(rgb)) map.set(rgb, `var(--${n})`);
  }
  probe.remove();
  return map;
}

/**
 * Snapshot an element: clone it, write its computed styles inline (px → cqmin of the source canvas),
 * map colours to theme roles, and drop the template's own classes/ids so nothing else styles it.
 */
export function captureElement(el: HTMLElement, canvasW: number, canvasH: number, label: string): Captured {
  const doc = el.ownerDocument;
  const win = doc.defaultView!;
  const unit = Math.min(canvasW, canvasH) / 100;
  const colours = roleColours(doc);
  const conv = (v: string) =>
    v
      .replace(/(-?\d*\.?\d+(?:e-?\d+)?)px/g, (_, n: string) => `${Math.round((Number(n) / unit) * 1000) / 1000}cqmin`)
      .replace(/rgba?\([^)]*\)/g, (c) => colours.get(c) ?? c);

  const clone = el.cloneNode(true) as HTMLElement;
  const src = [el, ...el.querySelectorAll<Element>("*")];
  const dst = [clone, ...clone.querySelectorAll<Element>("*")];
  src.forEach((s, i) => {
    const d = dst[i];
    if (!d) return;
    const cs = win.getComputedStyle(s);
    const decl: string[] = [];
    for (const p of PROPS) {
      const v = cs.getPropertyValue(p);
      if (!v || (!KEEP_ALWAYS.has(p) && SKIP.has(v))) continue;
      decl.push(`${p}:${conv(v)}`);
    }
    // the outer element is positioned by its pasted wrapper instead
    if (i === 0) decl.push("position:relative", "inset:auto", "margin:0", "translate:none", "rotate:none", "scale:none", "transform:none");
    for (const a of ["data-el", "data-slot", "data-nofit", "contenteditable", "id"]) d.removeAttribute(a);
    if (!(d instanceof SVGElement)) d.removeAttribute("class");
    d.setAttribute("style", decl.join(";"));
  });

  const canvas = doc.querySelector(".canvas")!.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const w = el.offsetWidth || r.width;
  const h = el.offsetHeight || r.height;
  return {
    html: clone.outerHTML,
    x: Math.round(((r.left - canvas.left + (r.width - w) / 2) / canvasW) * 10000) / 100,
    y: Math.round(((r.top - canvas.top + (r.height - h) / 2) / canvasH) * 10000) / 100,
    w: Math.round((w / unit) * 1000) / 1000,
    h: Math.round((h / unit) * 1000) / 1000,
    label,
  };
}
