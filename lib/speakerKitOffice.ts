import PptxGenJS from "pptxgenjs";
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, HeightRule, HorizontalPositionRelativeFrom, ImageRun,
  LeaderType, LevelFormat, LineRuleType, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TabStopType,
  TextRun, TextWrappingType, VerticalAlignTable, VerticalPositionRelativeFrom, WidthType, type IBorderOptions, type ParagraphChild,
} from "docx";
import { getBrand, palette } from "./config";
import { fontFamily } from "./merchBrand";
import { probePages } from "./export";
import { kitDocument } from "./speakerKitServer";
import { KINDS, MODE_CSS, type Details, type KitTemplate, type Theme } from "./speakerKit";

/*
 * PowerPoint and Word downloads of the speaker kit. Each template is rendered in the browser exactly as previewed; the
 * speaker's content (class `t`) is measured there (position, font, size, weight, colour, spacing) and rebuilt as
 * editable text, while the brand artwork becomes the slide / page backgrounds. So every template, current and future,
 * exports without extra work, and the files match the previews.
 */

type Rect = { x: number; y: number; w: number; h: number };
type Run = { text: string; color: string | null; bold: boolean; italic: boolean; font: string; size: number };
type Style = {
  font: string; size: number; weight: number; color: string | null; lineHeight: number; letterSpacing: number; align: string;
  bg: string | null; pad: [number, number, number, number]; borderLeft: { w: number; color: string | null } | null;
  borderBottom: { w: number; color: string | null } | null; border: string | null;
};
type Box = { bg: string | null; border: string | null; borderLeft: { w: number; color: string | null } | null; pad: [number, number, number, number] };
type TextItem = { type: "text"; tag: string; rect: Rect; outer: Rect; style: Style; runs: Run[]; li: number | null; num: boolean; head: boolean; box: Box | null };
type Item =
  | TextItem
  | { type: "row"; rect: Rect; outer: Rect; style: Style; cells: TextItem[]; leader: boolean }
  | { type: "rule"; rect: Rect; outer: Rect; color: string | null }
  | { type: "box"; rect: Rect; outer: Rect; style: Style; runs: Run[] }
  | { type: "table"; rect: Rect; outer: Rect; rows: { header: boolean; cells: { rect: Rect; style: Style; runs: Run[] }[] }[] };
type Probed = { items: Item[]; vars: { bg: string | null; bg2: string | null; accent: string | null } }[];

/**
 * Runs in the page (serialised by Playwright, so it must be self-contained): the speaker's content of every canvas,
 * in document order, with canvas-relative positions in CSS px.
 */
function probeKit(): Probed {
  const px = (v: string) => parseFloat(v) || 0;
  const hex = (c: string) => {
    const m = c.match(/[\d.]+/g);
    if (!m || m.length < 3 || (m.length > 3 && Number(m[3]) === 0)) return null;
    return m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("").toUpperCase();
  };
  const fam = (f: string) => f.split(",")[0]!.replace(/["']/g, "").trim();
  const cs = (el: Element) => getComputedStyle(el);
  const inline = (el: Element) => cs(el).display === "inline" || el.tagName === "BR";
  const lists: Element[] = [];
  return Array.from(document.querySelectorAll(".canvas")).map((canvas) => {
    const o = canvas.getBoundingClientRect();
    const rect = (el: Element, content = false) => {
      const r = el.getBoundingClientRect();
      const s = cs(el);
      const out = { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
      if (!content) return out;
      const l = px(s.paddingLeft) + px(s.borderLeftWidth), t = px(s.paddingTop) + px(s.borderTopWidth);
      return { x: out.x + l, y: out.y + t, w: out.w - l - px(s.paddingRight) - px(s.borderRightWidth), h: out.h - t - px(s.paddingBottom) - px(s.borderBottomWidth) };
    };
    const side = (s: CSSStyleDeclaration, edge: "Left" | "Bottom") =>
      px(s[`border${edge}Width`]) >= 1 && s[`border${edge}Style`] !== "none" ? { w: px(s[`border${edge}Width`]), color: hex(s[`border${edge}Color`]) } : null;
    const style = (el: Element) => {
      const s = cs(el);
      return {
        font: fam(s.fontFamily), size: px(s.fontSize), weight: Number(s.fontWeight), color: hex(s.color),
        lineHeight: s.lineHeight === "normal" ? px(s.fontSize) * 1.2 : px(s.lineHeight),
        letterSpacing: s.letterSpacing === "normal" ? 0 : px(s.letterSpacing), align: s.textAlign,
        bg: hex(s.backgroundColor), pad: [px(s.paddingTop), px(s.paddingRight), px(s.paddingBottom), px(s.paddingLeft)] as [number, number, number, number],
        borderLeft: side(s, "Left"), borderBottom: side(s, "Bottom"),
        border: px(s.borderTopWidth) >= 1 && s.borderTopStyle !== "none" ? hex(s.borderTopColor) : null,
      };
    };
    const runs = (el: Element) => {
      const pre = cs(el).whiteSpace.startsWith("pre");
      const out: Run[] = [];
      const walk = (n: Node) => {
        n.childNodes.forEach((c) => {
          if (c.nodeType === 3) {
            const p = c.parentElement!, s = cs(p);
            let t = c.textContent ?? "";
            if (!pre) t = t.replace(/\s+/g, " ");
            if (s.textTransform === "uppercase") t = t.toUpperCase();
            if (t) out.push({ text: t, color: hex(s.color), bold: Number(s.fontWeight) >= 600, italic: s.fontStyle === "italic", font: fam(s.fontFamily), size: px(s.fontSize) });
          } else if (c.nodeType === 1) {
            const e = c as Element;
            if (e.tagName === "BR") out.push({ text: "\n", color: null, bold: false, italic: false, font: "", size: 0 });
            else if (cs(e).display !== "none") walk(e);
          }
        });
      };
      walk(el);
      if (!pre && out.length) {
        out[0]!.text = out[0]!.text.replace(/^\s+/, "");
        out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/\s+$/, "");
      }
      return out.filter((r) => r.text);
    };
    const boxOf = (el: Element): Box | null => {
      const root = el.closest(".t");
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = style(e);
        if (s.bg || s.borderLeft) return { bg: s.bg, border: s.border, borderLeft: s.borderLeft, pad: s.pad };
        if (e === root) break;
      }
      return null;
    };
    const text = (el: Element): TextItem => {
      const li = el.tagName === "LI" ? el.parentElement! : null;
      if (li && !lists.includes(li)) lists.push(li);
      return {
        type: "text", tag: el.tagName, rect: rect(el, true), outer: rect(el), style: style(el), runs: runs(el),
        li: li ? lists.indexOf(li) : null, num: el.matches(".num"), head: !!el.closest(".head"), box: boxOf(el),
      };
    };
    const leaf = (el: Element) => Array.from(el.children).every(inline);
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && cs(el).display !== "none";
    };
    const items: Item[] = [];
    const visit = (el: Element) => {
      Array.from(el.children).forEach((c) => {
        if (!shown(c)) return;
        if (c.matches(".rule")) return void items.push({ type: "rule", rect: rect(c), outer: rect(c), color: hex(cs(c).backgroundColor) });
        if (!c.closest(".t")) return visit(c);
        if (inline(c)) return;
        if (c.tagName === "TABLE") {
          return void items.push({
            type: "table", rect: rect(c), outer: rect(c),
            rows: Array.from((c as HTMLTableElement).rows).map((r) => ({
              header: r.parentElement!.tagName === "THEAD",
              cells: Array.from(r.cells).map((td) => ({ rect: rect(td), style: style(td), runs: runs(td) })),
            })),
          });
        }
        if (c.matches(".photo,.figure,.shot")) return void items.push({ type: "box", rect: rect(c), outer: rect(c), style: style(c), runs: runs(c) });
        const direct = Array.from(c.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
        const kids = Array.from(c.children).filter((k) => !inline(k));
        if (direct || (!kids.length && (c.textContent ?? "").trim())) return void items.push(text(c));
        const s = cs(c);
        if (s.display.endsWith("flex") && s.flexDirection.startsWith("row") && kids.length > 1 && kids.every(leaf)) {
          const cells = kids.filter((k) => (k.textContent ?? "").trim()).map(text);
          return void items.push({ type: "row", rect: rect(c, true), outer: rect(c), style: style(c), cells, leader: cells.length < kids.length });
        }
        visit(c);
      });
    };
    canvas.querySelectorAll(".page").forEach(visit);
    const v = cs(canvas);
    const varHex = (name: string) => {
      const raw = v.getPropertyValue(name).trim();
      return /^#[0-9a-f]{6}$/i.test(raw) ? raw.slice(1).toUpperCase() : raw ? hex(raw) : null;
    };
    return { items, vars: { bg: varHex("--bg"), bg2: varHex("--bg-2"), accent: varHex("--accent") } };
  });
}

/** Office fonts: the brand families by name (`body` when the browser reported none), code in Consolas. */
const faceFor = (body: string) => (f: string) => (/mono|menlo|consolas|sf mono|courier/i.test(f) ? "Consolas" : f || body);
const fileTitle = (d: Details) => (d.title?.replace(/\*/g, "").trim() || "Session");

async function measure(template: KitTemplate, theme: Theme, details: Details, baseUrl: string, passes: string[]) {
  const doc = await kitDocument({ template, layout: "all", theme, details, baseUrl });
  const { data, shots } = await probePages(doc.html, doc.width, doc.height, probeKit, passes, KINDS[template.kind].scale);
  return { doc, pages: data, shots };
}

/* ---------------------------------------------------------------- PowerPoint */

/**
 * A 16:9 deck: one slide master per layout (the clean background, so new slides keep the brand) and one sample slide per
 * layout with its boxes in the background and the text, rules and bullets editable.
 */
export async function buildPptx(template: KitTemplate, theme: Theme, details: Details, baseUrl: string): Promise<Buffer> {
  const [{ doc, pages, shots }, brand] = await Promise.all([measure(template, theme, details, baseUrl, [MODE_CSS.blank, MODE_CSS.shapes]), getBrand()]);
  const face = faceFor(fontFamily(brand, "body") || "Arial");
  const accentHex = (palette(brand).accent ?? "#F59E0B").replace("#", "").toUpperCase();
  const W = doc.width;
  const I = (v: number) => Math.round((v / 144) * 1000) / 1000; // 1920 px = 13.333 in
  const PT = (v: number) => Math.round(v * 50) / 100; // 1920 px = 960 pt
  const jpg = (b: Buffer) => `image/jpeg;base64,${b.toString("base64")}`;
  // pptxgenjs writes layout names and document properties without XML escaping
  const safe = (s: string) => s.replace(/&/g, "and").replace(/[<>"]/g, "");

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = safe(fileTitle(details));
  pptx.company = safe(brand.name);
  pptx.author = safe(details.speaker?.trim() || brand.name);

  const runOpts = (r: Run) => ({ color: r.color ?? undefined, bold: r.bold, italic: r.italic, fontFace: face(r.font), fontSize: PT(r.size) });
  const box = (rect: Rect, s: Style, opts: PptxGenJS.TextPropsOptions = {}) => {
    // Office fonts run a little wider than the browser's: give each box some room, keeping its alignment
    const extra = Math.min(rect.w * 0.06 + 8, W - rect.x - rect.w + (s.align === "center" ? rect.w * 0.06 + 8 : 0));
    const x = s.align === "center" ? rect.x - extra / 2 : s.align === "right" || s.align === "end" ? rect.x - extra : rect.x;
    return {
      x: I(Math.max(0, x)), y: I(rect.y), w: I(rect.w + Math.max(0, extra)), h: I(rect.h), margin: 0, valign: "top" as const,
      align: (s.align === "center" ? "center" : s.align === "right" || s.align === "end" ? "right" : "left") as PptxGenJS.HAlign,
      fontFace: face(s.font), fontSize: PT(s.size), color: s.color ?? undefined, lineSpacing: PT(s.lineHeight),
      charSpacing: s.letterSpacing ? PT(s.letterSpacing) : undefined, fit: "none" as const, wrap: true, ...opts,
    };
  };

  pages.forEach((page, i) => {
    const layout = doc.layouts[i]!;
    const num = page.items.find((it): it is TextItem => it.type === "text" && it.num);
    const slideNumber = num
      ? { ...box({ ...num.rect, x: num.rect.x + num.rect.w - 120, w: 120 }, { ...num.style, align: "right" }), color: num.style.color ?? undefined, bold: num.style.weight >= 600 }
      : undefined;
    const master = safe(layout.label);
    pptx.defineSlideMaster({ title: master, background: { data: jpg(shots[0]![i]!) }, slideNumber });
    const slide = pptx.addSlide({ masterName: master });
    slide.background = { data: jpg(shots[1]![i]!) };

    const items = page.items;
    for (let k = 0; k < items.length; k++) {
      const it = items[k]!;
      if (it.type === "rule") {
        slide.addShape(pptx.ShapeType.rect, { x: I(it.rect.x), y: I(it.rect.y), w: I(it.rect.w), h: I(it.rect.h), fill: { color: it.color ?? accentHex }, line: { color: it.color ?? accentHex, width: 0 } });
      } else if (it.type === "box") {
        if (it.runs.length) slide.addText(it.runs.map((r) => ({ text: r.text, options: runOpts(r) })), box(it.rect, { ...it.style, align: "center" }, { valign: "middle" }));
      } else if (it.type === "row") {
        for (const c of it.cells) slide.addText(c.runs.map((r) => ({ text: r.text, options: runOpts(r) })), box(c.rect, c.style));
      } else if (it.type === "text" && !it.num && it.runs.length) {
        if (it.li === null) {
          slide.addText(it.runs.map((r) => ({ text: r.text, options: runOpts(r) })), box(it.rect, it.style));
          continue;
        }
        // a list: one text box with real bullets, so speakers can add and remove points
        const group: TextItem[] = [];
        while (k < items.length && items[k]!.type === "text" && (items[k] as TextItem).li === it.li) group.push(items[k++] as TextItem);
        k--;
        const first = group[0]!, last = group[group.length - 1]!;
        const indent = first.rect.x - first.outer.x;
        const area = { x: first.outer.x, y: first.outer.y, w: first.outer.w, h: last.outer.y + last.outer.h - first.outer.y };
        const gap = group.length > 1 ? group[1]!.outer.y - first.outer.y - first.outer.h : 0;
        const runs = group.flatMap((li, n) =>
          li.runs.map((r, j) => ({ text: r.text, options: { ...runOpts(r), ...(j === 0 ? { bullet: { characterCode: "25CF", indent: PT(indent) }, paraSpaceBefore: n ? PT(gap) : 0 } : {}) } })),
        );
        slide.addText(runs, box(area, first.style));
      }
    }
  });
  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}

/* ---------------------------------------------------------------- Word */

/**
 * An A4 Word document: cover, the inner pages (contents, a chapter, code / figure / table) and the back cover, with the
 * brand artwork behind the text on every page (in the header, so new pages get it too) and live page numbers.
 */
export async function buildDocx(template: KitTemplate, theme: Theme, details: Details, baseUrl: string): Promise<Buffer> {
  const [{ doc, pages, shots }, brand] = await Promise.all([measure(template, theme, details, baseUrl, [MODE_CSS.blank]), getBrand()]);
  const body = fontFamily(brand, "body") || "Arial";
  const face = faceFor(body);
  const { width: W, height: H } = doc;
  const TW = (v: number) => Math.max(0, Math.round(v * 15)); // px → twips (96 dpi)
  const HP = (v: number) => Math.round(v * 1.5); // px → half-points
  const ids = doc.layouts.map((l) => l.id);
  const at = (id: string) => ids.indexOf(id);
  const accent = pages[0]!.vars.accent ?? (palette(brand).accent ?? "#F59E0B").replace("#", "").toUpperCase();
  const none: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

  const textRuns = (runs: Run[]): ParagraphChild[] =>
    runs.flatMap((r) =>
      r.text.split("\n").map((t, j) => new TextRun({ text: t, break: j ? 1 : undefined, font: face(r.font), size: HP(r.size), color: r.color ?? undefined, bold: r.bold, italics: r.italic })),
    );
  const spacing = (s: Style, before: number, after: number) => ({ before: TW(before), after: TW(after), line: TW(s.lineHeight), lineRule: LineRuleType.EXACT });
  const align = (s: Style) => (s.align === "center" ? AlignmentType.CENTER : s.align === "right" || s.align === "end" ? AlignmentType.RIGHT : AlignmentType.LEFT);
  const heading = (tag: string) => (tag === "H1" ? HeadingLevel.TITLE : tag === "H2" ? HeadingLevel.HEADING_1 : tag === "H3" ? HeadingLevel.HEADING_2 : undefined);
  /** A padded, coloured box around a paragraph (code, note, links) drawn with borders in the box colour. */
  const boxed = (b: Box) => {
    const edge = (w: number, color: string | null, pad: number): IBorderOptions => ({ style: BorderStyle.SINGLE, size: Math.max(2, Math.round(w * 6)), color: color ?? b.bg ?? "FFFFFF", space: Math.min(31, Math.round(pad * 0.75)) });
    return {
      shading: b.bg ? { type: ShadingType.CLEAR, fill: b.bg, color: "auto" } : undefined,
      border: {
        top: edge(1, b.bg ?? b.border, b.pad[0]), bottom: edge(1, b.bg ?? b.border, b.pad[2]), right: edge(1, b.bg ?? b.border, b.pad[1]),
        left: b.borderLeft ? edge(b.borderLeft.w, b.borderLeft.color, b.pad[3]) : edge(1, b.bg ?? b.border, b.pad[3]),
      },
      indent: { left: TW(b.pad[3] + (b.borderLeft?.w ?? 0)), right: TW(b.pad[1]) },
    };
  };

  /** One page's items as flowing paragraphs and tables; `left`/`width` are the text area, `top` the top margin. */
  function flow(index: number, left: number, width: number, top: number, pageBreak: boolean) {
    const items = pages[index]!.items.filter((it) => !(it.type === "text" && (it.num || it.head)));
    const out: (Paragraph | Table)[] = [];
    items.forEach((it, k) => {
      const prev = items[k - 1], next = items[k + 1];
      const before = k === 0 ? it.outer.y - top : 0;
      const after = next ? next.outer.y - (it.outer.y + it.outer.h) : 0;
      const breakBefore = pageBreak && k === 0;
      if (it.type === "rule") {
        out.push(new Paragraph({
          pageBreakBefore: breakBefore,
          spacing: { before: TW(before), after: TW(after), line: TW(it.rect.h), lineRule: LineRuleType.EXACT },
          indent: { left: TW(it.rect.x - left), right: TW(left + width - it.rect.x - it.rect.w) },
          shading: { type: ShadingType.CLEAR, fill: it.color ?? accent, color: "auto" },
          children: [new TextRun({ text: "", size: 2 })],
        }));
      } else if (it.type === "row") {
        const tabs = it.cells.slice(1).map((c, n) =>
          n === it.cells.length - 2 && Math.abs(c.outer.x + c.outer.w - (it.rect.x + it.rect.w)) < 4
            ? { type: TabStopType.RIGHT, position: TW(it.rect.x + it.rect.w - left), leader: it.leader ? LeaderType.DOT : undefined }
            : { type: TabStopType.LEFT, position: TW(c.rect.x - left) },
        );
        const bb = it.style.borderBottom;
        out.push(new Paragraph({
          pageBreakBefore: breakBefore,
          tabStops: tabs,
          spacing: { before: TW(before + it.style.pad[0]), after: TW(Math.max(0, after)), line: TW(Math.max(...it.cells.map((c) => c.style.lineHeight))), lineRule: LineRuleType.EXACT },
          border: bb ? { bottom: { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(bb.w * 6)), color: bb.color ?? "DCE6F5", space: Math.min(31, Math.round(it.style.pad[2] * 0.75)) } } : undefined,
          children: it.cells.flatMap((c, n) => [...(n ? [new TextRun({ text: "\t", size: HP(c.style.size) })] : []), ...textRuns(c.runs)]),
        }));
      } else if (it.type === "table") {
        const cols = it.rows[0]!.cells.map((c) => TW(c.rect.w));
        out.push(new Table({
          width: { size: TW(it.rect.w), type: WidthType.DXA },
          columnWidths: cols,
          rows: it.rows.map((r) => new TableRow({
            tableHeader: r.header,
            children: r.cells.map((c, n) => new TableCell({
              width: { size: cols[n]!, type: WidthType.DXA },
              shading: c.style.bg ? { type: ShadingType.CLEAR, fill: c.style.bg, color: "auto" } : undefined,
              margins: { top: TW(c.style.pad[0]), bottom: TW(c.style.pad[2]), left: TW(c.style.pad[3]), right: TW(c.style.pad[1]) },
              borders: { top: none, left: none, right: none, bottom: c.style.borderBottom ? { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(c.style.borderBottom.w * 6)), color: c.style.borderBottom.color ?? "DCE6F5" } : none },
              children: [new Paragraph({ spacing: spacing(c.style, 0, 0), children: textRuns(c.runs) })],
            })),
          })),
        }));
        out.push(new Paragraph({ spacing: { before: 0, after: TW(after), line: 20, lineRule: LineRuleType.EXACT }, children: [] }));
      } else if (it.type === "box") {
        const bg = pages[index]!.vars.bg2;
        out.push(new Table({
          width: { size: TW(it.rect.w), type: WidthType.DXA },
          columnWidths: [TW(it.rect.w)],
          rows: [new TableRow({
            height: { value: TW(it.rect.h), rule: HeightRule.EXACT },
            children: [new TableCell({
              width: { size: TW(it.rect.w), type: WidthType.DXA },
              verticalAlign: VerticalAlignTable.CENTER,
              shading: bg ? { type: ShadingType.CLEAR, fill: bg, color: "auto" } : undefined,
              borders: Object.fromEntries((["top", "bottom", "left", "right"] as const).map((e) => [e, { style: BorderStyle.SINGLE, size: 4, color: it.style.border ?? "DCE6F5" }])),
              children: [new Paragraph({ alignment: AlignmentType.CENTER, children: textRuns(it.runs) })],
            })],
          })],
        }));
        out.push(new Paragraph({ spacing: { before: 0, after: TW(after), line: 20, lineRule: LineRuleType.EXACT }, children: [] }));
      } else {
        // paragraphs in one box (a links panel) share it: Word joins paragraphs with the same borders, so pad only its edges
        const b = it.box;
        const same = (o?: Item) => !!b && o?.type === "text" && JSON.stringify(o.box) === JSON.stringify(b);
        const padTop = b && !same(prev) ? b.pad[0] : 0, padBottom = b && !same(next) ? b.pad[2] : 0;
        out.push(new Paragraph({
          pageBreakBefore: breakBefore,
          heading: heading(it.tag),
          alignment: align(it.style),
          spacing: spacing(it.style, before + padTop, Math.max(0, after) + padBottom),
          ...(b ? boxed(b) : {}),
          ...(it.li !== null ? { numbering: { reference: "kit-bullets", level: 0 }, indent: { left: TW(it.rect.x - left), hanging: TW(16) } } : {}),
          children: textRuns(it.runs),
        }));
      }
    });
    return out;
  }

  /** The text area of a page: the extent of its content (inner pages: the body box). */
  function frame(index: number) {
    const items = pages[index]!.items.filter((it) => !(it.type === "text" && (it.num || it.head)));
    const left = Math.min(...items.map((it) => it.outer.x));
    const right = Math.max(...items.map((it) => it.outer.x + it.outer.w));
    return { left, width: right - left, top: Math.min(...items.map((it) => it.outer.y)) };
  }

  const background = (img: Buffer) =>
    new ImageRun({
      type: "jpg", data: img, transformation: { width: 794, height: 1123 }, altText: { name: "Page background", description: `${brand.name} page design`, title: "Background" },
      floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 }, behindDocument: true, allowOverlap: true, wrap: { type: TextWrappingType.NONE } },
    });

  const inner = [at("contents"), at("body"), at("figure")];
  const innerFrame = frame(at("body"));
  const head = pages[at("body")]!.items.find((it): it is TextItem => it.type === "text" && it.head);
  const num = pages[at("body")]!.items.find((it): it is TextItem => it.type === "text" && it.num);
  const page = (f: { left: number; width: number; top: number }, bottom: number, header: number, footer: number) => ({
    page: { size: { width: 11906, height: 16838 }, margin: { top: TW(f.top), left: TW(f.left), right: TW(W - f.left - f.width), bottom: TW(bottom), header: TW(header), footer: TW(footer) } },
  });
  const cover = (index: number) => {
    const f = frame(index);
    return {
      properties: page(f, 48, 0, 0),
      headers: { default: new Header({ children: [new Paragraph({ children: [background(shots[0]![index]!)] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ children: [] })] }) },
      children: flow(index, f.left, f.width, f.top, false),
    };
  };

  const document = new Document({
    title: fileTitle(details),
    creator: details.speaker?.trim() || brand.name,
    description: `${brand.name} · session documentation`,
    background: pages[0]!.vars.bg ? { color: pages[0]!.vars.bg } : undefined,
    styles: { default: { document: { run: { font: body, size: 21 } } } },
    numbering: {
      config: [{
        reference: "kit-bullets",
        levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { run: { color: accent, font: body } } }],
      }],
    },
    sections: [
      cover(at("cover")),
      {
        properties: page(innerFrame, H - (num ? num.outer.y - 12 : H - 84), head ? head.outer.y : 40, num ? H - num.outer.y - num.outer.h : 36),
        headers: {
          default: new Header({
            children: [new Paragraph({
              alignment: AlignmentType.RIGHT,
              indent: head ? { right: TW(innerFrame.left + innerFrame.width - head.outer.x - head.outer.w) } : undefined,
              spacing: head ? spacing(head.style, 0, 0) : undefined,
              children: [background(shots[0]![at("body")]!), ...(head ? textRuns(head.runs) : [])],
            })],
          }),
        },
        footers: {
          default: new Footer({
            children: [new Paragraph({
              alignment: AlignmentType.RIGHT,
              indent: num ? { right: TW(innerFrame.left + innerFrame.width - num.outer.x - num.outer.w) } : undefined,
              children: num ? [new TextRun({ children: [PageNumber.CURRENT], font: face(num.style.font), size: HP(num.style.size), bold: num.style.weight >= 600, color: num.style.color ?? undefined })] : [],
            })],
          }),
        },
        children: inner.flatMap((index, n) => flow(index, innerFrame.left, innerFrame.width, innerFrame.top, n > 0)),
      },
      cover(at("back")),
    ],
  });
  return Packer.toBuffer(document);
}
