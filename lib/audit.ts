/**
 * Accessibility / layout audit that runs INSIDE a rendered design document (Playwright or the editor iframe).
 * Measures real geometry and colours, so the AI gets facts rather than guesses.
 *
 * Checks: text clipped by the canvas, decoration (skyline, swooshes, dots, images) behind text,
 * text overlapping text, WCAG contrast, minimum text size.
 */
export type AuditIssue = {
  type: "clipped" | "decor-overlap" | "text-overlap" | "covered" | "contrast" | "small-text" | "text-on-photo";
  el: string;
  detail: string;
};

export function runAudit(doc: Document = document): AuditIssue[] {
  const win = doc.defaultView!;
  const canvas = doc.querySelector(".canvas") as HTMLElement | null;
  if (!canvas) return [];
  const C = canvas.getBoundingClientRect();
  const minSide = Math.min(C.width, C.height);
  const issues: AuditIssue[] = [];

  const visible = (el: Element) => {
    for (let e: Element | null = el; e && e !== canvas; e = e.parentElement) {
      const s = win.getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    }
    return true;
  };
  const describe = (el: Element) => {
    const cls = [...el.classList].filter((c) => !c.startsWith("tpl-")).slice(0, 2).join(".");
    const txt = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 32);
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${el.getAttribute("data-slot") ? `[slot=${el.getAttribute("data-slot")}]` : ""}${txt ? ` "${txt}"` : ""}`;
  };
  type R = { left: number; top: number; right: number; bottom: number };
  const area = (r: R) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  const inter = (a: R, b: R): R => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

  // ---- text boxes: elements with their own non-empty text nodes, measured tightly with Range
  const texts: { el: HTMLElement; r: R }[] = [];
  const walker = doc.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
  const byEl = new Map<HTMLElement, R>();
  const lines = new Map<HTMLElement, R[]>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim()) continue;
    let el = n.parentElement as HTMLElement;
    if (!el || el.closest("svg") || !visible(el)) continue;
    // highlight/strike spans belong to their sentence; measure them as part of it
    while (el.matches(".hl, .strike") && el.parentElement && el.parentElement !== canvas) el = el.parentElement;
    const range = doc.createRange();
    range.selectNodeContents(n);
    for (const rr of range.getClientRects()) {
      if (rr.width < 1 || rr.height < 1) continue;
      lines.set(el, [...(lines.get(el) ?? []), { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom }]);
      const prev = byEl.get(el);
      byEl.set(el, prev ? { left: Math.min(prev.left, rr.left), top: Math.min(prev.top, rr.top), right: Math.max(prev.right, rr.right), bottom: Math.max(prev.bottom, rr.bottom) } : { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom });
    }
  }
  byEl.forEach((r, el) => texts.push({ el, r }));

  // ---- decoration boxes
  const decor: { el: Element; r: R; name: string }[] = [];
  canvas.querySelectorAll(".skyline, .swoosh, .bg-dots, [data-decor], img").forEach((el) => {
    if (!visible(el)) return;
    const b = el.getBoundingClientRect();
    let r: R = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    if (el.classList.contains("skyline")) {
      // the line art is drawn with mask "contain" at the bottom: aspect 2400×900
      const h = Math.min(b.height, b.width / (2400 / 900));
      r = { ...r, top: b.bottom - h };
    }
    if (area(r) > 0) decor.push({ el, r, name: el.classList.contains("skyline") ? "skyline" : el.classList.contains("swoosh") ? "swoosh" : el.tagName === "IMG" ? "image" : describe(el) });
  });

  const parseColor = (c: string): number[] | null => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return [p[0], p[1], p[2], p[3] ?? 1];
  };
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);

  for (const { el, r } of texts) {
    const name = describe(el);
    const s = win.getComputedStyle(el);
    const px = parseFloat(s.fontSize);

    if (r.left < C.left - 1 || r.top < C.top - 1 || r.right > C.right + 1 || r.bottom > C.bottom + 1) issues.push({ type: "clipped", el: name, detail: "text extends beyond the canvas edge" });
    if (px < minSide * 0.0165 && !el.closest(".lockup")) issues.push({ type: "small-text", el: name, detail: `font-size ${(px / minSide * 100).toFixed(2)}cqmin is below the 1.7cqmin minimum` });

    for (const d of decor) {
      if (d.el.contains(el) || el.contains(d.el)) continue;
      const i = area(inter(r, d.r));
      if (i > area(r) * 0.04) issues.push({ type: "decor-overlap", el: name, detail: `${d.name} sits behind ${Math.round((i / area(r)) * 100)}% of this text` });
    }

    // covered: sample points on each text line and ask the browser what is on top there
    let hits = 0, covered = 0, coverer: Element | null = null;
    for (const ln of lines.get(el) ?? []) {
      for (let fx = 0.04; fx < 1; fx += 0.06)
        for (const fy of [0.35, 0.65]) {
          const x = ln.left + (ln.right - ln.left) * fx, y = ln.top + (ln.bottom - ln.top) * fy;
          if (x < C.left || y < C.top || x > C.right || y > C.bottom) continue;
          hits++;
          const top = doc.elementFromPoint(x, y);
          if (top && top !== el && !el.contains(top) && !top.contains(el)) {
            covered++;
            coverer ??= top.closest("[data-el]") ?? top;
          }
        }
    }
    // any covered glyphs are a problem; 2+ samples avoids flagging anti-aliased edges
    if (covered >= 2) issues.push({ type: "covered", el: name, detail: `${Math.round((covered / hits) * 100)}% of this text is covered by ${describe(coverer!)}` });

    // contrast: composite background layers from the element up to the canvas
    const fg = parseColor(s.color);
    if (!fg) continue;
    const layers: number[][] = [];
    let photo = false;
    for (let e: Element | null = el; e; e = e === canvas ? null : e.parentElement) {
      const cs = win.getComputedStyle(e);
      if (cs.backgroundImage.includes("url(")) photo = true;
      const bg = parseColor(cs.backgroundColor);
      if (bg && bg[3] > 0) {
        layers.push(bg);
        if (bg[3] >= 0.99) break;
      }
      if (cs.backgroundImage.includes("gradient")) {
        // approximate a gradient by its first colour stop
        const stop = parseColor(cs.backgroundImage);
        if (stop) {
          layers.push(stop);
          if (stop[3] >= 0.99) break;
        }
      }
    }
    // full-bleed photos behind the text (not ancestors)
    canvas.querySelectorAll(".bg-photo").forEach((p) => {
      if (!p.contains(el) && area(inter(r, p.getBoundingClientRect())) > 0 && !layers.some((l) => l[3] >= 0.85)) photo = true;
    });
    if (photo && !layers.some((l) => l[3] >= 0.6)) {
      issues.push({ type: "text-on-photo", el: name, detail: "text sits directly on a photo; put it on a solid or glass panel" });
      continue;
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    const fgc = over(fg, bg);
    const L1 = lum(fgc), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const bold = parseInt(s.fontWeight) >= 600;
    const large = px >= minSide * 0.03 || (bold && px >= minSide * 0.022);
    const need = large ? 3 : 4.5;
    if (ratio < need) issues.push({ type: "contrast", el: name, detail: `contrast ${ratio.toFixed(2)}:1, needs ${need}:1` });
  }

  // text overlapping other text
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ov = area(inter(a.r, b.r));
      if (ov > Math.min(area(a.r), area(b.r)) * 0.1) issues.push({ type: "text-overlap", el: describe(a.el), detail: `overlaps ${describe(b.el)}` });
    }

  const seen = new Set<string>();
  return issues.filter((x) => {
    const k = `${x.type}|${x.el}|${x.detail}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}
