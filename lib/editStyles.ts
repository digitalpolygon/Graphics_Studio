// Shared by the server renderer and the browser editor (no Node imports).

/**
 * Manual edits from the canvas editor, keyed by element id (data-el).
 * Positions are in % of canvas width/height so they survive size changes; colours are palette keys only.
 */
export type ElStyle = {
  dx?: number;
  dy?: number;
  scale?: number;
  color?: string;
  bg?: string;
  opacity?: number;
  z?: number;
  hidden?: boolean;
  /** Rotation in degrees. */
  rotate?: number;
  /** Font size in cqmin (1% of the canvas's shorter side), so it scales with every export size. */
  fontSize?: number;
  fontWeight?: number;
  align?: "left" | "center" | "right";
  lineHeight?: number;
  /** Letter spacing in em. */
  letterSpacing?: number;
  uppercase?: boolean;
  /** Corner radius in cqmin. */
  radius?: number;
  /** Box width in % of the canvas width (cqw), also past its container: long text wraps inside it. (Stored as maxWidth.) */
  maxWidth?: number;
  /** Set with maxWidth when the element was inline (max-width needs a box) / didn't allow wrapping. */
  inlineBlock?: boolean;
  wrap?: boolean;
  /** Editor only: can't be dragged or resized by accident. */
  locked?: boolean;
  /** Editor group name: elements with the same group are selected and moved together. */
  group?: string;
  /** Set when the element needed position:relative for its layer order (z-index) to take effect. */
  relative?: boolean;
  /** Human-readable description (e.g. `div.skyline`) so the AI knows what was changed. */
  desc?: string;
};
/**
 * An element copied from another post (or this one) and pasted in: a self-contained snapshot with its styles inlined,
 * sizes in cqmin (so it scales with every export size) and colours mapped to theme roles (so Light/Dark/Mixed still work).
 */
export type PastedElement = {
  /** Also its data-el id, so moving/resizing/grouping work like any other element. Always starts with "paste-". */
  id: string;
  html: string;
  /** Position of the top-left corner in % of the canvas width / height. */
  x: number;
  y: number;
  /** Size in cqmin. */
  w: number;
  h: number;
  label: string;
};

/**
 * A piece of text that isn't a template field (text the AI wrote into the layout, or a pasted element) but has been
 * turned into one in the editor, so it can be edited as data and filled per speaker. The value lives in data[key].
 */
export type BoundField = {
  /** data-el id of the element. */
  el: string;
  key: string;
  label: string;
  /** For pasted elements with several texts: which one (0-based, in document order). */
  leaf?: number;
};

/** Markup for pasted elements, placed on top of the design inside the canvas. */
export function pastedHtml(list: PastedElement[] | undefined): string {
  return (list ?? [])
    .map((p) => `<div class="pasted" data-el="${p.id.replace(/[^\w-]/g, "")}" data-label="${p.label.replace(/[&"<>]/g, "")}" style="position:absolute;left:${p.x}%;top:${p.y}%;width:${p.w}cqmin;min-height:${p.h}cqmin;z-index:40">${p.html}</div>`)
    .join("\n");
}

/** Strip anything executable from pasted markup (it comes from our own renderer, but stored data is never trusted). */
export function cleanPastedHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<\/?(script|iframe|object|embed|link|meta|base|form)\b[^>]*>/gi, "")
    .replace(/[\s/]on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
    .replace(/javascript\s*:/gi, "");
}

/** @deprecated old name */
export type SlotStyle = ElStyle;

/** "orange" → "#F86803", "white/8" → "rgb(255 255 255 / 8%)". Unknown keys fall back to transparent. */
export function resolveColor(value: string, pal: Record<string, string>): string {
  const [key, alpha] = value.split("/");
  const hex = pal[key];
  if (!hex) return "transparent";
  if (alpha === undefined) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alpha}%)`;
}

export function stylesCss(styles: Record<string, ElStyle> | undefined, pal: Record<string, string>) {
  if (!styles) return "";
  return Object.entries(styles)
    .map(([id, s]) => {
      const sel = `.canvas [data-el="${id.replace(/["\\]/g, "")}"]`;
      const rules: string[] = [];
      if (s.dx || s.dy) rules.push(`translate:${s.dx ?? 0}cqw ${s.dy ?? 0}cqh !important;`);
      if (s.scale && s.scale !== 1) rules.push(`scale:${s.scale} !important;`);
      if (s.color && pal[s.color.split("/")[0]]) rules.push(`color:${resolveColor(s.color, pal)} !important;`);
      if (s.bg && pal[s.bg.split("/")[0]]) rules.push(`background:${resolveColor(s.bg, pal)} !important;`);
      if (s.opacity !== undefined && s.opacity !== 1) rules.push(`opacity:${s.opacity} !important;`);
      if (s.z !== undefined) rules.push(`z-index:${s.z} !important;${s.relative ? "position:relative !important;" : ""}`);
      if (s.rotate) rules.push(`rotate:${s.rotate}deg !important;`);
      if (s.fontSize) rules.push(`font-size:${s.fontSize}cqmin !important;`);
      if (s.fontWeight) rules.push(`font-weight:${s.fontWeight} !important;`);
      if (s.align) rules.push(`text-align:${s.align} !important;`);
      if (s.lineHeight) rules.push(`line-height:${s.lineHeight} !important;`);
      if (s.letterSpacing !== undefined) rules.push(`letter-spacing:${s.letterSpacing}em !important;`);
      if (s.uppercase !== undefined) rules.push(`text-transform:${s.uppercase ? "uppercase" : "none"} !important;`);
      if (s.radius !== undefined) rules.push(`border-radius:${s.radius}cqmin !important;overflow:hidden;`);
      if (s.maxWidth) rules.push(`width:${s.maxWidth}cqw !important;max-width:none !important;flex:0 0 auto !important;`);
      if (s.maxWidth && s.inlineBlock) rules.push("display:inline-block !important;");
      if (s.maxWidth && s.wrap) rules.push("white-space:normal !important;text-wrap:balance;");
      if (s.hidden) rules.push("display:none !important;");
      return rules.length ? `${sel}{${rules.join("")}}` : "";
    })
    .join("\n");
}
