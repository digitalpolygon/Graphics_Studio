"use client";

import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight,
  AlignStartHorizontal, AlignStartVertical, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, CaseUpper, ChevronDown, ChevronRight,
  ClipboardPaste, Copy, CopyPlus, Eye, EyeOff, Group, GripVertical, ImagePlus, Layers, Lock, LockOpen, Maximize, Minus, MousePointerClick, Plus, RotateCcw, SlidersHorizontal,
  Trash2, Type, Ungroup,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { runAudit } from "@/lib/audit";
import { stylesCss } from "@/lib/editStyles";
import { download, fetchJson, kindOf, sizesFor, type AuditIssue, type BoundField, type Design, type PastedElement, type Slot, type SlotStyle, type TemplatesResponse } from "@/lib/client";
import { captureElement, type Captured } from "@/lib/capture";

type Styles = Record<string, SlotStyle>;
type Snap = { data: Data; styles: Styles; extras: PastedElement[]; fields: BoundField[] };
/** What ⌘C puts on the editor clipboard (kept in this browser, so it works across posts). */
type Clip = { from: string; fromTitle: string; items: (Captured & { group?: string })[] };
const CLIP_KEY = "studio-clipboard";
type Data = Record<string, unknown>;
type Box = { left: number; top: number; width: number; height: number };
type Rect = { x: number; y: number; w: number; h: number };
type Guide = { axis: "x" | "y"; at: number };
/** One element in the layer tree. children are listed top-most first (like Canva / Figma). */
type Layer = { id: string; label: string; isSlot: boolean; parent: string | null; children: string[]; positioned: boolean };
type Tree = { nodes: Record<string, Layer>; roots: string[] };
/** A drag in progress. Coordinates are screen pixels. */
type Gesture = {
  mode: "move" | "resize" | "rotate" | "width";
  ids: string[];
  sx: number;
  sy: number;
  starts: Record<string, SlotStyle>;
  /** Union of the dragged elements, in canvas px. */
  rect: Rect;
  targets: { x: number[]; y: number[] };
  moved: boolean;
  cx?: number;
  cy?: number;
};

const EDITOR_CSS = `
  .canvas [data-el]{cursor:default}
  .canvas .bg-dots,.canvas .bg-texture,.canvas .bg-glow{pointer-events:auto !important}
  .canvas, .canvas *{user-select:none;-webkit-user-select:none}
  .canvas [contenteditable="true"]{user-select:text;-webkit-user-select:text;cursor:text;outline:none;caret-color:#0462D1}
`;
/** Screen pixels the pointer must travel before a press becomes a drag (stops trackpad jitter from moving things). */
const DRAG_THRESHOLD = 6;
/** Snap distance in screen pixels. */
const SNAP = 7;
const WEIGHTS = [400, 500, 600, 700, 800, 900];
const WEIGHT_NAMES: Record<number, string> = { 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };

let assetCache: Promise<string[]> | null = null;
function readClip(): Clip | null {
  try {
    const v = typeof window === "undefined" ? null : localStorage.getItem(CLIP_KEY);
    return v ? (JSON.parse(v) as Clip) : null;
  } catch {
    return null;
  }
}
const round = (n: number, p = 10) => Math.round(n * p) / p;
const union = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};

/**
 * Canva-style editor: click to select (Shift+click adds, ⌥-click picks what's underneath, right-click lists everything
 * under the pointer), drag to move with snapping, groups, a drag-to-reorder layer tree, resize/rotate handles,
 * text / arrange / fill controls and zoom.
 */
export default function Editor({
  design,
  lib,
  initialVariation,
  sizeId: initialSize,
  onClose,
}: {
  design: Design;
  lib: TemplatesResponse;
  initialVariation: string;
  sizeId: string;
  onClose: (d: Design) => void;
}) {
  const [data, setData] = useState<Data>(design.body?.data ?? {});
  const [styles, setStyles] = useState<Styles>(design.styles ?? {});
  const [variation, setVariation] = useState(initialVariation);
  const [sizeId, setSizeId] = useState(initialSize);
  const [html, setHtml] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<{ sels: Box[]; all?: Box; hov?: Box }>({ sels: [] });
  const [editing, setEditing] = useState<string | null>(null);
  const [issues, setIssues] = useState<AuditIssue[]>([]);
  const [assets, setAssets] = useState<string[]>([]);
  const [assetQuery, setAssetQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  const [extras, setExtras] = useState<PastedElement[]>(design.extras ?? []);
  const [fields, setFields] = useState<BoundField[]>(design.fields ?? []);
  // links already saved in the post's template count too (otherwise linking again would add a second link)
  const tplFields = useMemo(() => (design.body?.templateId ? lib.templates.find((t) => t.id === design.body!.templateId)?.fields : undefined) ?? [], [design, lib.templates]);
  const allFields = useMemo(() => [...tplFields, ...fields], [tplFields, fields]);
  /** The link that applies to an element (the last one wins, like in the renderer). */
  const fieldAt = (list: BoundField[], id: string) => [...list].reverse().find((f) => f.el === id);
  const [clip, setClip] = useState<Clip | null>(readClip);
  const [notice, setNotice] = useState("");
  const [zoom, setZoom] = useState(1);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [panel, setPanel] = useState<"design" | "layers">("design");
  const [tree, setTree] = useState<Tree>({ nodes: {}, roots: [] });
  const [layerQuery, setLayerQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragRow, setDragRow] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[]; at: { x: number; y: number } } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropImg, setDropImg] = useState(false);
  const [uploadFolder, setUploadFolder] = useState<string | null>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const [, setTick] = useState(0);

  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const live = useRef({ data, styles, selection, editing, extras, fields, allFields });
  live.current = { data, styles, selection, editing, extras, fields, allFields };
  const gestureRef = useRef<Gesture | null>(null);
  gestureRef.current = gesture;

  // only sizes of the post's own kind (blog posts: the blog size)
  const sizes = sizesFor(lib.settings.sizes, kindOf(design));
  const size = sizes.find((s) => s.id === sizeId) ?? sizes[0];
  const palette = useMemo(() => Object.fromEntries(Object.entries(lib.colors).map(([k, v]) => [k, v.hex])), [lib.colors]);
  const slots: Slot[] = useMemo(
    () => (design.body?.templateId ? lib.templates.find((t) => t.id === design.body!.templateId)?.slots : design.body?.slots) ?? [],
    [design, lib.templates],
  );
  const slotOf = (id: string | null) => (id ? slots.find((s) => s.key === id) : undefined);
  /** A text inside one item of a list slot (e.g. a panelist's name): which list, which item and which of its fields. */
  const listItemOf = (id: string | null) => {
    const el = elOf(id);
    const list = el?.parentElement?.closest<HTMLElement>("[data-slot]");
    const slot = list && slots.find((s) => s.key === list.dataset.slot && s.type === "list");
    if (!el || !list || !slot) return;
    const index = [...list.children].findIndex((c) => c.contains(el));
    return { el, slot, index, item: (live.current.data[slot.key] as Data[] | undefined)?.[index] };
  };
  const listTextOf = (id: string | null): { key: string; index: number; field: string } | undefined => {
    const found = listItemOf(id);
    if (!found) return;
    const { el, slot, index, item } = found;
    const norm = (t: string) => t.replace(/[*~]/g, "").replace(/\s+/g, " ").trim();
    const text = norm(el.textContent ?? "");
    const field = slot.fields?.find((f) => ["text", "textarea"].includes(f.type) && typeof item?.[f.key] === "string" && norm(item[f.key] as string) === text);
    return field && text ? { key: slot.key, index, field: field.key } : undefined;
  };
  /** A photo inside one item of a list slot (e.g. a panelist's headshot): which list, which item and which image field. */
  const listImageOf = (id: string | null): { key: string; index: number; field: Slot } | undefined => {
    const found = listItemOf(id);
    if (!found || found.index < 0) return;
    const { el, slot, index, item } = found;
    const img = el.tagName === "IMG" ? el : el.querySelector("img");
    const shown = img?.getAttribute("src") ?? (el.style.backgroundImage || el.ownerDocument.defaultView?.getComputedStyle(el).backgroundImage || "");
    if (!shown || shown === "none") return;
    const images = slot.fields?.filter((f) => f.type === "image") ?? [];
    const field = images.find((f) => typeof item?.[f.key] === "string" && item[f.key] && decodeURI(shown).includes(item[f.key] as string)) ?? (images.length === 1 ? images[0] : undefined);
    return field && { key: slot.key, index, field };
  };
  const fit = stageSize.w ? Math.min((stageSize.w - 64) / size.width, (stageSize.h - 64) / size.height) : 0;
  const scale = fit * zoom;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const doc = () => frame.current?.contentDocument ?? null;
  const elOf = (id: string | null) => (id ? (doc()?.querySelector(`[data-el="${CSS.escape(id)}"]`) as HTMLElement | null) : null);
  const cqmin = Math.min(size.width, size.height) / 100;

  // ---- groups (stored as a group name on each member's style, so they save, undo and export like any other edit)
  const membersOf = (g: string, s: Styles = styles) => Object.keys(s).filter((id) => s[id]?.group === g);
  const groups = [...new Set(Object.values(styles).map((s) => s.group).filter((g): g is string => !!g))].sort();
  /** Clicking a grouped element selects its whole group (⌘-click selects just that element). */
  const expand = (id: string, single = false) => {
    const g = live.current.styles[id]?.group;
    return g && !single ? membersOf(g, live.current.styles) : [id];
  };

  useEffect(() => {
    assetCache ??= fetch("/api/assets").then((r) => r.json()).then((j) => j.assets as string[]);
    assetCache.then(setAssets);
  }, []);

  // ---- server render: only when content, variation or size change (styles are applied live in the iframe)
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designId: design.id, data, sizeId, variation, styles: {}, extras, fields }),
        signal: ctrl.signal,
      }).catch(() => null);
      if (res?.ok) setHtml(await res.text());
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [design.id, data, sizeId, variation, extras, fields]);

  // ---- stage size
  useEffect(() => {
    if (!stage.current) return;
    const ro = new ResizeObserver(([e]) => setStageSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(stage.current);
    return () => ro.disconnect();
  }, []);

  /** Canvas-pixel rect of an element (the iframe is unscaled inside, so its client rects are canvas px). */
  const rectOf = (el: HTMLElement): Rect => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };

  const measure = useCallback(() => {
    const d = doc();
    if (!d || !scale) return;
    const toBox = (r: Rect): Box => ({ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale });
    const rects = live.current.selection
      .map((id) => elOf(id))
      .filter((el): el is HTMLElement => !!el && el.getClientRects().length > 0)
      .map(rectOf);
    const hovEl = hover && !live.current.selection.includes(hover) ? elOf(hover) : null;
    setBoxes({
      sels: rects.map(toBox),
      all: rects.length > 1 ? toBox(union(rects)) : undefined,
      hov: hovEl && hovEl.getClientRects().length ? toBox(rectOf(hovEl)) : undefined,
    });
    setTick((t) => t + 1); // refresh inspector values read from the DOM (font size etc.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale, hover]);

  const audit = useCallback(() => {
    const d = doc();
    if (d) setIssues(runAudit(d));
  }, []);

  const describe = (el: HTMLElement) => {
    const cls = [...el.classList].filter((c) => !c.startsWith("tpl-")).slice(0, 2).join(".");
    const txt = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 28);
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${txt ? ` “${txt}”` : ""}`;
  };

  /** Layer tree: each element under its nearest editable parent, siblings in paint order (top-most first). */
  const readLayers = useCallback(() => {
    const d = doc();
    if (!d) return;
    const all = [...d.querySelectorAll<HTMLElement>("[data-el]")];
    const index = new Map(all.map((el, i) => [el, i]));
    const nodes: Record<string, Layer> = {};
    const roots: string[] = [];
    const z = (el: HTMLElement) => {
      const v = el.ownerDocument.defaultView!.getComputedStyle(el).zIndex;
      return v === "auto" ? 0 : Number(v) || 0;
    };
    for (const el of all) {
      const id = el.dataset.el!;
      const parentEl = el.parentElement?.closest<HTMLElement>("[data-el]") ?? null;
      const slot = slots.find((s) => s.key === id);
      const pos = el.ownerDocument.defaultView!.getComputedStyle(el).position;
      nodes[id] = { id, label: el.dataset.label ?? slot?.label ?? describe(el), isSlot: !!slot, parent: parentEl?.dataset.el ?? null, children: [], positioned: pos !== "static" };
      if (parentEl?.dataset.el && nodes[parentEl.dataset.el]) nodes[parentEl.dataset.el].children.push(id);
      else roots.push(id);
    }
    // paint order: higher z-index on top, then later in the document on top
    const order = (ids: string[]) =>
      ids.sort((a, b) => {
        const ea = elOf(a)!, eb = elOf(b)!;
        return z(eb) - z(ea) || index.get(eb)! - index.get(ea)!;
      });
    order(roots);
    Object.values(nodes).forEach((n) => order(n.children));
    setTree({ nodes, roots });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots]);

  // ---- apply style overrides live
  useLayoutEffect(() => {
    const d = doc();
    const tag = d?.getElementById("edit-styles");
    if (tag) tag.textContent = stylesCss(styles, palette);
    requestAnimationFrame(measure);
    const t = setTimeout(audit, 400);
    const t2 = setTimeout(readLayers, 60);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [styles, palette, measure, audit, html, readLayers]);

  useEffect(() => {
    requestAnimationFrame(measure);
  }, [selection, hover, measure, zoom]);

  // ---- persistence: only when the user presses Save (⌘S); leaving with unsaved edits asks first
  const latestSaved = useRef<Design>(design);
  const [savedKey, setSavedKey] = useState(() => JSON.stringify({ data: design.body?.data ?? {}, styles: design.styles ?? {}, extras: design.extras ?? [], fields: design.fields ?? [] }));
  const [leaving, setLeaving] = useState(false);
  const dirty = JSON.stringify({ data, styles, extras, fields }) !== savedKey;
  const save = useCallback(async () => {
    const { data: d, styles: s, extras: x, fields: fl } = live.current;
    setSaving(true);
    try {
      latestSaved.current = await fetchJson<Design>(`/api/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: d, styles: s, extras: x, fields: fl }),
      });
      setSavedKey(JSON.stringify({ data: d, styles: s, extras: x, fields: fl }));
      return true;
    } catch (e) {
      alert(`Could not save: ${(e as Error).message}`);
      return false;
    } finally {
      setSaving(false);
    }
  }, [design.id]);
  const saveRef = useRef(save);
  saveRef.current = save;
  // the size picked in the editor is only a view setting, so it's kept either way
  const close = () => onClose({ ...latestSaved.current, sizeId });
  const requestClose = () => (dirty ? setLeaving(true) : close());

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- history
  const snap = (): Snap => ({ data: live.current.data, styles: live.current.styles, extras: live.current.extras, fields: live.current.fields });
  const checkpoint = useCallback(() => {
    setPast((p) => [...p.slice(-80), snap()]);
    setFuture([]);
  }, []);
  const undo = useCallback(() => {
    setPast((p) => {
      if (!p.length) return p;
      const prev = p[p.length - 1];
      setFuture((f) => [snap(), ...f]);
      setData(prev.data);
      setExtras(prev.extras);
      setFields(prev.fields);
      setStyles(prev.styles);
      return p.slice(0, -1);
    });
  }, []);
  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f;
      const next = f[0];
      setPast((p) => [...p, snap()]);
      setData(next.data);
      setExtras(next.extras);
      setFields(next.fields);
      setStyles(next.styles);
      return f.slice(1);
    });
  }, []);

  /** Change the style of several elements as one undo step. */
  const patchMany = useCallback((ids: string[], patch: Partial<SlotStyle> | ((id: string, cur: SlotStyle) => Partial<SlotStyle>) | null, record = true) => {
    if (!ids.length) return;
    if (record) checkpoint();
    setStyles((s) => {
      const next = { ...s };
      for (const id of ids) {
        if (patch === null) {
          // reset keeps editor-only settings (group, lock)
          const { group, locked } = next[id] ?? {};
          if (group || locked) next[id] = { desc: next[id]?.desc, group, locked };
          else delete next[id];
          continue;
        }
        const el = elOf(id);
        const p = typeof patch === "function" ? patch(id, s[id] ?? {}) : patch;
        next[id] = { desc: s[id]?.desc ?? (el ? describe(el) : id), ...s[id], ...p };
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkpoint]);
  const patchStyle = useCallback((id: string, patch: Partial<SlotStyle> | null, record = true) => patchMany([id], patch, record), [patchMany]);

  const setSlot = useCallback((key: string, value: unknown) => {
    checkpoint();
    setData((d) => ({ ...d, [key]: value }));
  }, [checkpoint]);

  // ---- inline text editing
  const startEdit = useCallback((id: string) => {
    const field = fieldAt(live.current.allFields, id);
    // a linked text inside a pasted element is edited in the panel (its styling lives in the snapshot)
    if (field && field.leaf !== undefined) return setPanel("design");
    if (id.startsWith("paste-") && !field) return act.current.editPasted(id);
    const el = elOf(id);
    const listText = field || slotOf(id) ? undefined : listTextOf(id);
    const slot = field ? { key: field.key, type: "textarea", label: field.label } : listText ? { key: listText.key, type: "text" } : slotOf(id);
    if (!el || !slot || !["text", "textarea", "date"].includes(slot.type)) return;
    const key = slot.key;
    const items = () => (live.current.data[key] as Data[] | undefined) ?? [];
    const current = () => String((listText ? items()[listText.index]?.[listText.field] : live.current.data[key]) ?? "");
    setEditing(id);
    el.contentEditable = "true";
    el.textContent = current();
    el.focus();
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const sel = el.ownerDocument.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    const finish = (commit: boolean) => {
      el.removeEventListener("blur", onBlur);
      el.removeEventListener("keydown", onKey);
      el.contentEditable = "false";
      setEditing(null);
      const value = el.innerText.replace(/\n$/, "");
      if (commit && value !== current())
        setSlot(key, listText ? items().map((it, i) => (i === listText.index ? { ...it, [listText.field]: value } : it)) : value);
      else setHtml((h) => h + " "); // re-render to restore formatting
    };
    const onBlur = () => finish(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(false);
      if (e.key === "Enter" && !e.shiftKey && slot.type !== "textarea") {
        e.preventDefault();
        el.blur();
      }
    };
    el.addEventListener("blur", onBlur);
    el.addEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, setSlot]);

  /** Every element under a point, top-most first, including ones that normally ignore clicks. */
  const elementsAt = (x: number, y: number): string[] => {
    const d = doc();
    if (!d) return [];
    const st = d.createElement("style");
    st.textContent = ".canvas *{pointer-events:auto !important}";
    d.head.appendChild(st);
    const hits = d.elementsFromPoint(x, y);
    st.remove();
    const ids: string[] = [];
    for (const h of hits) {
      const id = (h as HTMLElement).dataset?.el;
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  };

  // ---- gestures (move / resize / rotate)
  /** Lines to snap to: canvas edges and centre, plus the edges/centres of other visible elements. */
  const snapTargets = (els: HTMLElement[]) => {
    const x = [0, size.width / 2, size.width];
    const y = [0, size.height / 2, size.height];
    doc()
      ?.querySelectorAll<HTMLElement>("[data-el]")
      .forEach((o) => {
        if (els.some((el) => o === el || o.contains(el) || el.contains(o)) || !o.getClientRects().length) return;
        const r = rectOf(o);
        if (r.w < 4 || r.h < 4 || r.w * r.h > size.width * size.height * 0.8) return;
        x.push(r.x, r.x + r.w / 2, r.x + r.w);
        y.push(r.y, r.y + r.h / 2, r.y + r.h);
      });
    return { x, y };
  };

  /** offset = screen minus window coordinates (needed to place the rotation centre in screen space). */
  const begin = useCallback((mode: Gesture["mode"], ids: string[], sx: number, sy: number, offset = { x: 0, y: 0 }) => {
    const free = ids.filter((id) => !live.current.styles[id]?.locked);
    const els = free.map((id) => elOf(id)).filter((el): el is HTMLElement => !!el && el.getClientRects().length > 0);
    if (!els.length) return;
    const rect = union(els.map(rectOf));
    const g: Gesture = {
      mode,
      ids: free,
      sx,
      sy,
      starts: Object.fromEntries(free.map((id) => [id, live.current.styles[id] ?? {}])),
      rect,
      targets: mode === "move" ? snapTargets(els) : { x: [], y: [] },
      moved: false,
    };
    if (mode === "rotate" && frame.current) {
      const f = frame.current.getBoundingClientRect();
      g.cx = offset.x + f.left + (rect.x + rect.w / 2) * scaleRef.current;
      g.cy = offset.y + f.top + (rect.y + rect.h / 2) * scaleRef.current;
    }
    gestureRef.current = g;
    setGesture(g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  type MoveEvent = Pick<PointerEvent, "screenX" | "screenY" | "buttons" | "shiftKey" | "altKey">;
  function onGestureMove(e: MoveEvent) {
    const g = gestureRef.current;
    if (!g) return;
    // released outside the window or the browser missed the release: stop instead of following the pointer
    if (e.buttons === 0) return endGesture();
    let mx = e.screenX - g.sx;
    let my = e.screenY - g.sy;
    if (!g.moved) {
      if (Math.hypot(mx, my) < DRAG_THRESHOLD) return;
      checkpoint();
      g.moved = true;
    }
    const s = scaleRef.current;
    const first = g.ids[0];
    if (g.mode === "move") {
      if (e.shiftKey) {
        if (Math.abs(mx) > Math.abs(my)) my = 0;
        else mx = 0;
      }
      let cx = mx / s;
      let cy = my / s;
      const lines: Guide[] = [];
      if (!e.altKey) {
        const snap = (pos: number[], targets: number[]) => {
          let best: { d: number; at: number } | null = null;
          for (const p of pos) for (const t of targets) if (Math.abs(t - p) < SNAP / s && (!best || Math.abs(t - p) < Math.abs(best.d))) best = { d: t - p, at: t };
          return best;
        };
        const r = g.rect;
        const bx = mx === 0 && e.shiftKey ? null : snap([r.x + cx, r.x + cx + r.w / 2, r.x + cx + r.w], g.targets.x);
        const by = my === 0 && e.shiftKey ? null : snap([r.y + cy, r.y + cy + r.h / 2, r.y + cy + r.h], g.targets.y);
        if (bx) {
          cx += bx.d;
          lines.push({ axis: "x", at: bx.at });
        }
        if (by) {
          cy += by.d;
          lines.push({ axis: "y", at: by.at });
        }
      }
      setGuides(lines);
      patchMany(g.ids, (id) => ({ dx: round((g.starts[id].dx ?? 0) + (cx / size.width) * 100, 100), dy: round((g.starts[id].dy ?? 0) + (cy / size.height) * 100, 100) }), false);
    } else if (g.mode === "width") {
      // right-edge handle: sets the box width (in % of the canvas width); text wraps inside it
      const visual = Math.max(20, g.rect.w + mx / s);
      setMaxWidth(first, (visual / (g.starts[first].scale ?? 1) / size.width) * 100, false);
    } else if (g.mode === "resize") {
      // scale is around the centre, so the corner follows the pointer when the width grows by twice the distance moved
      const grow = (2 * Math.max(mx, my * (g.rect.w / g.rect.h))) / s;
      const next = Math.max(0.15, Math.min(5, (g.starts[first].scale ?? 1) * ((g.rect.w + grow) / g.rect.w)));
      patchStyle(first, { scale: round(next, 100) }, false);
    } else if (g.cx !== undefined && g.cy !== undefined) {
      const a0 = Math.atan2(g.sy - g.cy, g.sx - g.cx);
      const a1 = Math.atan2(e.screenY - g.cy, e.screenX - g.cx);
      let deg = (g.starts[first].rotate ?? 0) + ((a1 - a0) * 180) / Math.PI;
      deg = ((deg + 540) % 360) - 180;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      else for (const t of [-180, -90, 0, 90, 180]) if (Math.abs(deg - t) < 3) deg = t;
      patchStyle(first, { rotate: round(deg, 1) || undefined }, false);
    }
  }

  function endGesture() {
    gestureRef.current = null;
    setGesture(null);
    setGuides([]);
  }
  // the iframe listeners are attached once per load, so they call the latest handlers through refs
  const moveRef = useRef(onGestureMove);
  moveRef.current = onGestureMove;
  const endGestureRef = useRef(endGesture);
  endGestureRef.current = endGesture;

  // ---- wire up iframe interactions after each load
  const onLoad = useCallback(() => {
    const d = doc();
    if (!d) return;
    const st = d.createElement("style");
    st.textContent = EDITOR_CSS;
    d.head.appendChild(st);
    const tag = d.getElementById("edit-styles");
    if (tag) tag.textContent = stylesCss(live.current.styles, palette);

    const pick = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.("[data-el]") as HTMLElement | null;
    d.addEventListener("pointerdown", (e) => {
      setMenu(null);
      if (live.current.editing || e.button !== 0) return;
      const cur = live.current.selection;
      // ⌥-click: select the next element underneath (cycles through everything stacked at that point)
      if (e.altKey) {
        e.preventDefault();
        const under = elementsAt(e.clientX, e.clientY);
        if (!under.length) return;
        const i = cur.length === 1 ? under.indexOf(cur[0]) : -1;
        setSelection([under[(i + 1) % under.length]]);
        return;
      }
      const el = pick(e.target);
      if (!el) {
        if (!e.shiftKey) setSelection([]);
        return;
      }
      e.preventDefault();
      // pressing inside the selected element keeps it, so a whole block can be dragged without grabbing a child (⌘ = the child)
      const only = cur.length === 1 ? elOf(cur[0]) : null;
      const id = only && only !== el && only.contains(el) && !e.metaKey ? cur[0] : el.dataset.el!;
      const ids = expand(id, e.metaKey);
      if (e.shiftKey) {
        const has = ids.every((x) => cur.includes(x));
        setSelection(has ? cur.filter((x) => !ids.includes(x)) : [...cur, ...ids.filter((x) => !cur.includes(x))]);
        return;
      }
      const dragIds = ids.every((x) => cur.includes(x)) && cur.length > ids.length ? cur : ids;
      if (dragIds !== cur) setSelection(ids);
      begin("move", dragIds, e.screenX, e.screenY);
      // Chrome keeps sending moves to the frame that got the press, so capture here and track the drag in the frame too
      try {
        (e.target as Element).setPointerCapture(e.pointerId);
      } catch {
        /* not capturable */
      }
    });
    d.addEventListener("pointerup", () => gestureRef.current && endGestureRef.current());
    d.addEventListener("pointercancel", () => gestureRef.current && endGestureRef.current());
    d.addEventListener("lostpointercapture", () => gestureRef.current && endGestureRef.current());
    d.addEventListener("pointermove", (e) => {
      if (gestureRef.current) return moveRef.current(e);
      setHover(pick(e.target)?.dataset.el ?? null);
    });
    d.addEventListener("pointerleave", () => setHover(null));
    d.addEventListener("dblclick", (e) => {
      const el = pick(e.target);
      if (el) startEdit(el.dataset.el!);
    });
    // right-click: list everything under the pointer, so elements hidden behind others can be picked
    d.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const ids = elementsAt(e.clientX, e.clientY);
      const f = frame.current?.getBoundingClientRect();
      if (f) setMenu({ x: f.left + e.clientX * scaleRef.current, y: f.top + e.clientY * scaleRef.current, ids, at: { x: round((e.clientX / d.documentElement.clientWidth) * 100, 100), y: round((e.clientY / d.documentElement.clientHeight) * 100, 100) } });
    });
    d.addEventListener("keydown", (e) => onKey(e));
    // trackpad pinch (and ⌘/Ctrl + scroll) zooms
    d.addEventListener("wheel", (e) => onWheel(e), { passive: false });
    requestAnimationFrame(measure);
    readLayers();
    setTimeout(audit, 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [palette, startEdit, measure, audit, begin, readLayers]);

  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => Math.max(0.25, Math.min(4, z * Math.exp(-e.deltaY * 0.01))));
  }
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ---- groups
  const makeGroup = useCallback((ids: string[]) => {
    if (ids.length < 2) return;
    const s = live.current.styles;
    let n = 1;
    while (Object.values(s).some((x) => x.group === `Group ${n}`)) n++;
    patchMany(ids, { group: `Group ${n}` });
  }, [patchMany]);
  const ungroup = useCallback((ids: string[]) => {
    const names = new Set(ids.map((id) => live.current.styles[id]?.group).filter(Boolean));
    const all = Object.keys(live.current.styles).filter((id) => names.has(live.current.styles[id]?.group));
    patchMany(all, { group: undefined });
  }, [patchMany]);
  function renameGroup(from: string, to: string) {
    const name = to.trim();
    setRenaming(null);
    if (!name || name === from) return;
    patchMany(membersOf(from), { group: name });
  }

  // ---- copy / paste / duplicate (the clipboard is kept in this browser, so copy in one post and paste in another)
  useEffect(() => {
    const sync = (e: StorageEvent) => e.key === CLIP_KEY && setClip(readClip());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const capture = (ids: string[]): (Captured & { group?: string })[] =>
    ids
      .map((id): (Captured & { group?: string }) | null => {
        const el = elOf(id);
        if (!el || !el.getClientRects().length) return null;
        const label = tree.nodes[id]?.label ?? id;
        return { ...captureElement(el, size.width, size.height, label.startsWith("Copy of") ? label : `Copy of ${label}`.slice(0, 80)), group: live.current.styles[id]?.group };
      })
      .filter((x): x is Captured & { group?: string } => !!x);

  function copy(ids = live.current.selection) {
    const items = capture(ids);
    if (!items.length) return;
    const c: Clip = { from: design.id, fromTitle: design.title, items };
    try {
      localStorage.setItem(CLIP_KEY, JSON.stringify(c));
    } catch {
      alert("Couldn't copy: this browser's storage is full or blocked.");
      return;
    }
    setClip(c);
    setNotice(`Copied ${items.length} element${items.length === 1 ? "" : "s"}. Open any post and press ⌘V to paste.`);
  }

  /** Add captured elements to this post. at = where the top-left of the pasted block goes (% of canvas). */
  function insert(items: Captured[], shift: { x: number; y: number }) {
    if (!items.length) return;
    checkpoint();
    const added: PastedElement[] = items.map((it) => ({
      id: `paste-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      html: it.html,
      x: round(Math.min(95, Math.max(-50, it.x + shift.x)), 100),
      y: round(Math.min(95, Math.max(-50, it.y + shift.y)), 100),
      w: it.w,
      h: it.h,
      label: it.label,
    }));
    setExtras((x) => [...x, ...added]);
    if (added.length > 1) {
      let n = 1;
      while (Object.values(live.current.styles).some((x) => x.group === `Group ${n}`)) n++;
      patchMany(added.map((a) => a.id), { group: `Group ${n}` }, false);
    }
    setSelection(added.map((a) => a.id));
    setPanel("design");
  }

  function paste(at?: { x: number; y: number }) {
    const c = readClip() ?? clip;
    if (!c?.items.length) return;
    const minX = Math.min(...c.items.map((i) => i.x));
    const minY = Math.min(...c.items.map((i) => i.y));
    // same position as in the source post; nudged when pasting into the same post so the copy is visible
    insert(c.items, at ? { x: at.x - minX, y: at.y - minY } : c.from === design.id ? { x: 2, y: 2 } : { x: 0, y: 0 });
  }

  function duplicate(ids = live.current.selection) {
    insert(capture(ids), { x: 2, y: 2 });
  }

  /** Delete: pasted elements are removed for good (undo brings them back); template elements are hidden (restorable). */
  function removeEls(ids: string[]) {
    if (!ids.length) return;
    const pastedIds = ids.filter((id) => id.startsWith("paste-"));
    const rest = ids.filter((id) => !id.startsWith("paste-"));
    checkpoint();
    if (pastedIds.length) {
      setExtras((x) => x.filter((e) => !pastedIds.includes(e.id)));
      setStyles((st) => Object.fromEntries(Object.entries(st).filter(([id]) => !pastedIds.includes(id))));
    }
    if (rest.length) patchMany(rest, { hidden: true }, false);
    setSelection([]);
  }

  /** Edit the text of a pasted element in place. */
  function editPasted(id: string) {
    const el = elOf(id);
    if (!el) return;
    setEditing(id);
    el.contentEditable = "true";
    el.focus();
    const finish = (commit: boolean) => {
      el.removeEventListener("blur", onBlur);
      el.removeEventListener("keydown", onKeyDown);
      el.contentEditable = "false";
      setEditing(null);
      if (commit) {
        const html = el.innerHTML;
        checkpoint();
        setExtras((x) => x.map((e) => (e.id === id ? { ...e, html } : e)));
      } else setHtml((h) => h + " ");
    };
    const onBlur = () => finish(true);
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && finish(false);
    el.addEventListener("blur", onBlur);
    el.addEventListener("keydown", onKeyDown);
  }

  // keyboard shortcuts and iframe listeners call the latest versions through this ref
  const act = useRef({ copy, paste, duplicate, removeEls, editPasted });
  act.current = { copy, paste, duplicate, removeEls, editPasted };

  // ---- layer order (siblings only: an element can't be stacked outside its parent)
  /** Re-stack siblings in the given order (top-most first) by giving each a z-index. */
  const restack = useCallback((orderTopFirst: string[]) => {
    const n = orderTopFirst.length;
    patchMany(orderTopFirst, (id) => {
      const i = orderTopFirst.indexOf(id);
      return { z: n - i, relative: tree.nodes[id] && !tree.nodes[id].positioned ? true : live.current.styles[id]?.relative };
    });
  }, [patchMany, tree]);
  const siblingsOf = (id: string) => {
    const p = tree.nodes[id]?.parent;
    return [...(p ? tree.nodes[p]?.children ?? [] : tree.roots)];
  };
  function moveInStack(id: string, dir: "front" | "back" | "up" | "down") {
    const sib = siblingsOf(id);
    const i = sib.indexOf(id);
    if (i < 0) return;
    sib.splice(i, 1);
    const at = dir === "front" ? 0 : dir === "back" ? sib.length : dir === "up" ? Math.max(0, i - 1) : Math.min(sib.length, i + 1);
    sib.splice(at, 0, id);
    restack(sib);
  }
  function dropRow(target: string, after: boolean) {
    const from = dragRow;
    setDragRow(null);
    setDrop(null);
    if (!from || from === target || tree.nodes[from]?.parent !== tree.nodes[target]?.parent) return;
    const sib = siblingsOf(from).filter((x) => x !== from);
    sib.splice(sib.indexOf(target) + (after ? 1 : 0), 0, from);
    restack(sib);
  }

  // ---- keyboard (parent window + iframe)
  const onKey = useCallback((e: KeyboardEvent) => {
    const { selection: cur, editing: ed, styles: s } = live.current;
    const target = e.target as HTMLElement;
    if (ed || target?.closest?.("input, textarea, select")) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveRef.current();
      return;
    }
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "c" && cur.length) {
      e.preventDefault();
      act.current.copy(cur);
      return;
    }
    if (mod && e.key.toLowerCase() === "v") {
      e.preventDefault();
      act.current.paste();
      return;
    }
    if (mod && e.key.toLowerCase() === "d" && cur.length) {
      e.preventDefault();
      act.current.duplicate(cur);
      return;
    }
    if (mod && e.key.toLowerCase() === "g") {
      e.preventDefault();
      if (e.shiftKey) ungroup(cur);
      else makeGroup(cur);
      return;
    }
    if (mod && (e.key === "=" || e.key === "+")) {
      e.preventDefault();
      setZoom((z) => Math.min(4, z * 1.25));
      return;
    }
    if (mod && e.key === "-") {
      e.preventDefault();
      setZoom((z) => Math.max(0.25, z / 1.25));
      return;
    }
    if (mod && e.key === "0") {
      e.preventDefault();
      setZoom(1);
      return;
    }
    if (e.key === "Escape") {
      setMenu(null);
      setSelection([]);
      return;
    }
    if (!cur.length) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      act.current.removeEls(cur);
    } else if (e.key === "Enter" && cur.length === 1) {
      startEdit(cur[0]);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const free = cur.filter((id) => !s[id]?.locked);
      const step = e.shiftKey ? 2 : e.altKey ? 0.05 : 0.25;
      const ddx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const ddy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      patchMany(free, (_id, c) => ({ dx: round((c.dx ?? 0) + ddx, 100), dy: round((c.dy ?? 0) + ddy, 100) }));
    }
  }, [patchMany, undo, redo, startEdit, makeGroup, ungroup]);

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  /** Add images to /assets from the editor, then put the first one into the image slot. */
  async function uploadImages(files: FileList | null, target: { folder?: string; set: (v: string) => void }) {
    const list = Array.from(files ?? []).filter((f) => /^image\//.test(f.type) || /\.svg$/i.test(f.name));
    if (!list.length) return;
    setBusy("upload");
    try {
      const added: string[] = [];
      for (const f of list) {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("folder", uploadFolder ?? target.folder ?? "uploads");
        added.push((await fetchJson<{ asset: string }>("/api/assets", { method: "POST", body: fd })).asset);
      }
      const next = [...added, ...assets.filter((a) => !added.includes(a))];
      setAssets(next);
      assetCache = Promise.resolve(next);
      setAssetQuery("");
      target.set(added[0]);
    } catch (e) {
      alert(`Couldn't upload: ${(e as Error).message.replace(/^\d+ /, "")}`);
    } finally {
      setBusy("");
    }
  }

  async function exportNow(format: "png" | "jpg" | "html") {
    setBusy(format);
    try {
      await download({ designId: design.id, data, styles, extras, sizeId, variation, format, filename: `${design.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${variation}-${sizeId}` });
    } catch (e) {
      alert(`Couldn't export: ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  }

  /** Text-only parts of a pasted snapshot (same order the renderer uses). */
  const leavesOf = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("*")].filter((e) => e.children.length === 0 && e.textContent?.trim());

  /** Turn plain text (written into the layout, or pasted) into a named field, editable in the Text panel and kept when saved as a template. */
  function makeField(id: string, name: string) {
    const el = elOf(id);
    const label = name.trim() || "Text";
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "text";
    let key = `${base}_text`;
    for (let n = 2; slots.some((x) => x.key === key) || allFields.some((x) => x.key === key) || key in data; n++) key = `${base}_text${n}`;
    let leaf: number | undefined;
    let text = el?.innerText.trim() ?? "";
    if (el && id.startsWith("paste-")) {
      const leaves = leavesOf(el);
      if (leaves.length > 1) {
        // default to the longest text (usually the value rather than a small label)
        leaf = leaves.reduce((best, e, i) => ((e.textContent?.length ?? 0) > (leaves[best].textContent?.length ?? 0) ? i : best), 0);
        text = leaves[leaf].textContent?.trim() ?? "";
      }
    }
    checkpoint();
    setFields((f) => [...f, { el: id, key, label, leaf }]);
    setData((d) => ({ ...d, [key]: text }));
  }

  /** Unlink: the element shows its original text again. */
  function removeField(id: string) {
    const field = fields.find((x) => x.el === id);
    if (!field) return;
    checkpoint();
    setFields((f) => f.filter((x) => x.el !== id));
    setData((d) => {
      const { [field.key]: _v, ...rest } = d;
      return rest;
    });
  }

  function setLeaf(id: string, leaf: number) {
    const f = fields.find((x) => x.el === id);
    if (!f) return; // links saved in the template keep their text part
    const el = elOf(id);
    if (!f || !el) return;
    // show the original text of the newly chosen part (the old one goes back to its own text on re-render)
    const text = leavesOf(el)[leaf]?.textContent?.trim() ?? "";
    checkpoint();
    setFields((all) => all.map((x) => (x.el === id ? { ...x, leaf } : x)));
    setData((d) => ({ ...d, [f.key]: text }));
  }

  /** Box width in % of canvas width (undefined = automatic). Inline / non-wrapping elements get what they need to wrap. */
  function setMaxWidth(id: string, pct: number | undefined, record = true) {
    const el = elOf(id);
    if (pct === undefined) return patchStyle(id, { maxWidth: undefined, inlineBlock: undefined, wrap: undefined }, record);
    const cs = el?.ownerDocument.defaultView?.getComputedStyle(el);
    const cur = live.current.styles[id] ?? {};
    patchStyle(
      id,
      {
        maxWidth: round(Math.min(100, Math.max(3, pct)), 10),
        inlineBlock: cur.inlineBlock || cs?.display === "inline" || undefined,
        wrap: cur.wrap || /nowrap|pre/.test(cs?.whiteSpace ?? "") || undefined,
      },
      record,
    );
  }

  // ---- inspector values
  const sel = selection.length === 1 ? selection[0] : null;
  const selEl = elOf(sel);
  const selSlot = slotOf(sel);
  const selStyle = (sel && styles[sel]) || {};
  const selGroup = selection.length ? styles[selection[0]]?.group : undefined;
  const wholeGroup = !!selGroup && selection.length > 1 && membersOf(selGroup).length === selection.length && selection.every((id) => styles[id]?.group === selGroup);
  const anyLocked = selection.some((id) => styles[id]?.locked);
  const hidden = Object.entries(styles).filter(([, s]) => s.hidden);
  const listImage = selSlot ? undefined : listImageOf(sel);
  const imageSlot = selSlot?.type === "image" ? selSlot : listImage?.field;
  /** The selected image: a slot of its own, or the photo of one list item. */
  const imageTarget = imageSlot && {
    folder: imageSlot.assetFolder,
    value: listImage ? (data[listImage.key] as Data[] | undefined)?.[listImage.index]?.[listImage.field.key] : data[imageSlot.key],
    set: (v: string) => (listImage ? setSlot(listImage.key, ((data[listImage.key] as Data[] | undefined) ?? []).map((it, i) => (i === listImage.index ? { ...it, [listImage.field.key]: v } : it))) : setSlot(imageSlot.key, v)),
  };
  const assetFolders = [...new Set(assets.filter((a) => !a.startsWith("fonts/")).map((a) => a.split("/").slice(0, -1).join("/")).filter(Boolean))].sort();
  const filteredAssets = assets
    .filter((a) => /photos|illustrations|logos|uploads/.test(a))
    .filter((a) => !assetQuery || a.toLowerCase().includes(assetQuery.toLowerCase()))
    .sort((a, b) => Number(!!imageSlot?.assetFolder && b.startsWith(imageSlot.assetFolder)) - Number(!!imageSlot?.assetFolder && a.startsWith(imageSlot.assetFolder)));
  const cs = selEl ? selEl.ownerDocument.defaultView?.getComputedStyle(selEl) : null;
  const hasText = !!selEl && !!selEl.textContent?.trim() && !imageSlot;
  const fontPx = cs ? parseFloat(cs.fontSize) : 0;
  const weight = selStyle.fontWeight ?? (cs ? Number(cs.fontWeight) : 400);
  const align = selStyle.align ?? (cs?.textAlign === "center" ? "center" : cs?.textAlign === "right" || cs?.textAlign === "end" ? "right" : "left");
  const lineHeight = selStyle.lineHeight ?? (cs && fontPx ? round(parseFloat(cs.lineHeight) / fontPx, 100) || 1.2 : 1.2);
  const letterSpacing = selStyle.letterSpacing ?? (cs && fontPx ? round((parseFloat(cs.letterSpacing) || 0) / fontPx, 1000) : 0);
  const uppercase = selStyle.uppercase ?? cs?.textTransform === "uppercase";
  const radius = selStyle.radius ?? (cs ? round((parseFloat(cs.borderTopLeftRadius) || 0) / cqmin, 10) : 0);
  const labelOf = (id: string) => tree.nodes[id]?.label ?? slotOf(id)?.label ?? id;

  const setFontPx = (px: number) => sel && patchStyle(sel, { fontSize: round(Math.max(4, px) / cqmin, 100) });
  type Edge = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
  /** Line up the selection with the canvas (as one block), or each element with the selection's outline. */
  function alignTo(where: Edge, to: "canvas" | "each" = "canvas") {
    const ids = selection.filter((id) => !styles[id]?.locked && elOf(id));
    if (!ids.length) return;
    const rects = Object.fromEntries(ids.map((id) => [id, rectOf(elOf(id)!)]));
    const box = union(Object.values(rects));
    const frameBox = to === "canvas" ? { x: 0, y: 0, w: size.width, h: size.height } : box;
    const shift = (r: Rect) => ({
      x: where === "left" ? frameBox.x - r.x : where === "hcenter" ? frameBox.x + frameBox.w / 2 - (r.x + r.w / 2) : where === "right" ? frameBox.x + frameBox.w - (r.x + r.w) : 0,
      y: where === "top" ? frameBox.y - r.y : where === "vcenter" ? frameBox.y + frameBox.h / 2 - (r.y + r.h / 2) : where === "bottom" ? frameBox.y + frameBox.h - (r.y + r.h) : 0,
    });
    const blockShift = shift(box);
    patchMany(ids, (id, c) => {
      const d = to === "canvas" ? blockShift : shift(rects[id]);
      return { dx: round((c.dx ?? 0) + (d.x / size.width) * 100, 100), dy: round((c.dy ?? 0) + (d.y / size.height) * 100, 100) };
    });
  }

  const canvasW = size.width * scale;
  const canvasH = size.height * scale;
  const innerW = Math.max(stageSize.w, canvasW + 64);
  const innerH = Math.max(stageSize.h, canvasH + 64);
  const query = layerQuery.trim().toLowerCase();

  const alignButtons = (to: "canvas" | "each") => (
    <div className="mb-2 grid grid-cols-6 gap-1">
      {([["left", AlignStartVertical, "left edges"], ["hcenter", AlignCenterVertical, "centres (horizontal)"], ["right", AlignEndVertical, "right edges"], ["top", AlignStartHorizontal, "top edges"], ["vcenter", AlignCenterHorizontal, "middles (vertical)"], ["bottom", AlignEndHorizontal, "bottom edges"]] as const).map(([w, Icon, t]) => (
        <button key={w} onClick={() => alignTo(w, to)} disabled={anyLocked && selection.length === 1} title={to === "canvas" ? `Align to canvas: ${t}` : `Line up the selected elements: ${t}`} className="grid place-items-center rounded-md border border-slate-300 py-1.5 text-slate-600 hover:border-brand hover:text-brand disabled:opacity-40">
          <Icon size={15} />
        </button>
      ))}
    </div>
  );

  /** One row of the layer tree (recursive; a plain function so rows aren't remounted mid-drag). */
  const layerRow = (id: string, depth: number): ReactNode => {
    const n = tree.nodes[id];
    if (!n) return null;
    const s = styles[id] ?? {};
    const open = !collapsed.has(id);
    const isSel = selection.includes(id);
    const droppable = dragRow && dragRow !== id && tree.nodes[dragRow]?.parent === n.parent;
    return (
      <li key={id}>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            setDragRow(id);
          }}
          onDragEnd={() => {
            setDragRow(null);
            setDrop(null);
          }}
          onDragOver={(e) => {
            if (!droppable) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            setDrop({ id, after: e.clientY > r.top + r.height / 2 });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (droppable) dropRow(id, drop?.id === id ? drop.after : false);
          }}
          onMouseEnter={() => setHover(id)}
          onMouseLeave={() => setHover(null)}
          className={`group relative flex items-center gap-0.5 rounded py-1 pr-1 ${isSel ? "bg-blue-100 text-navy" : "hover:bg-slate-50"} ${s.hidden ? "opacity-50" : ""} ${dragRow === id ? "opacity-40" : ""}`}
          style={{ paddingLeft: 2 + Math.min(depth, 8) * 12 }}
        >
          {drop?.id === id && <span className={`absolute left-0 right-0 h-0.5 bg-brand ${drop.after ? "-bottom-px" : "-top-px"}`} />}
          <GripVertical size={12} className="shrink-0 cursor-grab text-slate-300 opacity-0 group-hover:opacity-100" />
          {n.children.length ? (
            <button onClick={() => setCollapsed((c) => { const x = new Set(c); if (x.has(id)) x.delete(id); else x.add(id); return x; })} className="shrink-0 text-slate-400 hover:text-navy">
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          ) : (
            <span className="w-[13px] shrink-0" />
          )}
          <button
            onClick={(e) => {
              const ids = e.shiftKey ? (isSel ? selection.filter((x) => x !== id) : [...selection, id]) : [id];
              setSelection(ids);
            }}
            className={`min-w-0 flex-1 truncate text-left text-xs ${n.isSlot ? "font-semibold" : "text-slate-600"}`}
            title={`${n.label}\nShift+click to add to the selection · drag to change the stacking order`}
          >
            {n.label}
          </button>
          {s.group && <span className="shrink-0 rounded bg-violet-100 px-1 text-[9px] font-semibold text-violet-700" title={`In ${s.group}`}>{s.group.replace(/^Group /, "G")}</span>}
          <button onClick={() => patchStyle(id, { locked: !s.locked || undefined })} title={s.locked ? "Unlock" : "Lock (can't be moved by accident)"} className={`shrink-0 rounded p-0.5 ${s.locked ? "text-slate-700" : "text-slate-300 opacity-0 group-hover:opacity-100"}`}>
            {s.locked ? <Lock size={12} /> : <LockOpen size={12} />}
          </button>
          <button onClick={() => patchStyle(id, { hidden: !s.hidden || undefined })} title={s.hidden ? "Show" : "Hide"} className={`shrink-0 rounded p-0.5 ${s.hidden ? "text-slate-700" : "text-slate-300 opacity-0 group-hover:opacity-100"}`}>
            {s.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
        </div>
        {open && n.children.length > 0 && (
          <ul>{n.children.map((c) => layerRow(c, depth + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-100">
      {/* ---------- top bar ---------- */}
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <button onClick={requestClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          ← Back
        </button>
        <span className="truncate font-semibold text-navy">{design.title}</span>
        <button
          onClick={save}
          disabled={!dirty || saving}
          title="Save changes (⌘S)"
          className="rounded-md bg-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand disabled:bg-slate-200 disabled:text-slate-500"
        >
          {saving ? "Saving…" : dirty ? "Save" : "Saved ✓"}
        </button>
        {dirty && !saving && <span className="text-xs font-medium text-amber-700">Unsaved changes</span>}
        {clip && (
          <button
            onClick={() => paste()}
            title={`Paste ${clip.items.length} element${clip.items.length === 1 ? "" : "s"} copied from “${clip.fromTitle}” (⌘V)`}
            className="flex items-center gap-1.5 rounded-md border border-brand/40 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-navy hover:bg-blue-100"
          >
            <ClipboardPaste size={14} /> Paste {clip.items.length > 1 ? `${clip.items.length} elements` : ""}
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <button onClick={undo} disabled={!past.length} title="Undo (⌘Z)" className="rounded-md border border-slate-300 px-2.5 py-1 disabled:opacity-40">↶</button>
          <button onClick={redo} disabled={!future.length} title="Redo (⇧⌘Z)" className="rounded-md border border-slate-300 px-2.5 py-1 disabled:opacity-40">↷</button>
          <div className="flex rounded-lg border border-slate-300 p-0.5">
            {lib.settings.variations.map((v) => (
              <button key={v} onClick={() => setVariation(v)} className={`rounded-md px-2.5 py-1 capitalize ${variation === v ? "bg-navy text-white" : "text-slate-600"}`}>
                {v}
              </button>
            ))}
          </div>
          <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1">
            {sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} ({s.width}×{s.height})
              </option>
            ))}
          </select>
          {(["png", "jpg", "html"] as const).map((f) => (
            <button key={f} disabled={!!busy} onClick={() => exportNow(f)} className="rounded-md bg-accent px-2.5 py-1 text-xs font-semibold uppercase text-white disabled:opacity-50">
              {busy === f ? "…" : f}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ---------- stage ---------- */}
        <div className="relative min-w-0 flex-1">
          <div ref={stage} className="absolute inset-0 overflow-auto">
            <div className="relative" style={{ width: innerW, height: innerH }} onPointerDown={(e) => e.target === e.currentTarget && !e.shiftKey && setSelection([])}>
              {scale > 0 && (
                <div className="absolute shadow-xl" style={{ width: canvasW, height: canvasH, left: (innerW - canvasW) / 2, top: (innerH - canvasH) / 2 }}>
                  {html && (
                    <iframe
                      ref={frame}
                      title="editor"
                      srcDoc={html}
                      onLoad={onLoad}
                      sandbox="allow-same-origin allow-scripts"
                      className="absolute left-0 top-0 origin-top-left border-0 bg-white"
                      style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
                    />
                  )}
                  {boxes.hov && !gesture && <div className="pointer-events-none absolute border border-dashed border-brand/70" style={boxes.hov} />}
                  {guides.map((g, i) => (
                    <div
                      key={i}
                      className="pointer-events-none absolute bg-pink-500"
                      style={g.axis === "x" ? { left: g.at * scale, top: 0, width: 1, height: canvasH } : { top: g.at * scale, left: 0, height: 1, width: canvasW }}
                    />
                  ))}
                  {!editing && selection.length > 1 && (
                    <>
                      {boxes.sels.map((b, i) => <div key={i} className="pointer-events-none absolute border border-brand" style={b} />)}
                      {boxes.all && (
                        <div className={`pointer-events-none absolute border-2 border-dashed ${wholeGroup ? "border-violet-500" : "border-brand"}`} style={boxes.all}>
                          <span className={`absolute -top-6 left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] text-white ${wholeGroup ? "bg-violet-600" : "bg-brand"}`}>
                            {wholeGroup ? selGroup : `${selection.length} selected`}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  {!editing && sel && boxes.sels[0] && (
                    <div className={`pointer-events-none absolute border-2 ${selStyle.locked ? "border-dashed border-slate-400" : "border-brand"}`} style={boxes.sels[0]}>
                      <span className="absolute -top-6 left-0 flex items-center gap-1 whitespace-nowrap rounded bg-brand px-1.5 py-0.5 text-[10px] text-white">
                        {selStyle.locked && <Lock size={10} />}
                        {labelOf(sel)}
                      </span>
                      {!selStyle.locked && (
                        <>
                          {/* large handles that are easy to hit with a trackpad */}
                          <span
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              begin("resize", [sel], e.screenX, e.screenY);
                            }}
                            className="pointer-events-auto absolute -bottom-2.5 -right-2.5 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-brand bg-white shadow"
                            title="Drag to resize"
                          />
                          <span
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              begin("width", [sel], e.screenX, e.screenY);
                            }}
                            className="pointer-events-auto absolute -right-2 top-1/2 h-7 w-3 -translate-y-1/2 cursor-ew-resize rounded-full border-2 border-brand bg-white shadow"
                            title="Drag to set the width (long text wraps onto more lines)"
                          />
                          <span
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              begin("rotate", [sel], e.screenX, e.screenY, { x: e.screenX - e.clientX, y: e.screenY - e.clientY });
                            }}
                            className="pointer-events-auto absolute -top-9 left-1/2 grid h-5 w-5 -translate-x-1/2 cursor-grab place-items-center rounded-full border-2 border-brand bg-white text-brand shadow"
                            title="Drag to rotate (Shift = 15° steps)"
                          >
                            <RotateCcw size={10} />
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {notice && (
            <div className="absolute bottom-16 left-4 z-10 flex max-w-md items-center gap-2 rounded-lg bg-navy px-3 py-2 text-xs text-white shadow-lg">
              {notice}
              <button onClick={() => setNotice("")} className="text-white/60 hover:text-white">×</button>
            </div>
          )}
          {/* zoom */}
          <div className="absolute bottom-4 left-4 z-10 flex items-center gap-1 rounded-lg bg-white p-1 text-xs shadow ring-1 ring-slate-200">
            <button onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))} title="Zoom out (⌘−)" className="rounded p-1 hover:bg-slate-100"><Minus size={14} /></button>
            <span className="w-12 text-center tabular-nums">{Math.round(scale * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(4, z * 1.25))} title="Zoom in (⌘+), or pinch on the trackpad" className="rounded p-1 hover:bg-slate-100"><Plus size={14} /></button>
            <button onClick={() => setZoom(1)} title="Fit to screen (⌘0)" className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-slate-100"><Maximize size={13} /> Fit</button>
            <button onClick={() => fit && setZoom(1 / fit)} title="Actual size" className="rounded px-1.5 py-1 hover:bg-slate-100">100%</button>
          </div>
        </div>

        {/* ---------- inspector ---------- */}
        <aside className="flex w-[340px] shrink-0 flex-col border-l border-slate-200 bg-white text-sm">
          <div className="flex border-b border-slate-200 text-xs font-semibold">
            {([["design", "Design", SlidersHorizontal], ["layers", "Layers", Layers]] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setPanel(k)} className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 ${panel === k ? "border-b-2 border-brand text-navy" : "text-slate-500 hover:text-navy"}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {panel === "layers" ? (
              <>
                <input value={layerQuery} onChange={(e) => setLayerQuery(e.target.value)} placeholder="Find an element…" className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs" />
                <p className="mb-3 text-[11px] text-slate-400">
                  Top of the list = in front. <b>Drag rows</b> to change what&apos;s in front of what. Click to select, <b>Shift+click</b> to select several, then <b>Group</b> them.
                </p>

                {groups.length > 0 && !query && (
                  <section className="mb-3">
                    <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Groups</h3>
                    <ul className="flex flex-col gap-0.5">
                      {groups.map((g) => {
                        const ids = membersOf(g);
                        const isSel = ids.length > 0 && ids.every((id) => selection.includes(id));
                        const allHidden = ids.every((id) => styles[id]?.hidden);
                        const allLocked = ids.every((id) => styles[id]?.locked);
                        return (
                          <li key={g} className={`group flex items-center gap-1 rounded px-1.5 py-1 ${isSel ? "bg-violet-100" : "hover:bg-slate-50"}`}>
                            <Group size={13} className="shrink-0 text-violet-600" />
                            {renaming === g ? (
                              <input
                                autoFocus
                                defaultValue={g}
                                onBlur={(e) => renameGroup(g, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") renameGroup(g, (e.target as HTMLInputElement).value);
                                  if (e.key === "Escape") setRenaming(null);
                                }}
                                className="min-w-0 flex-1 rounded border border-brand px-1 text-xs"
                              />
                            ) : (
                              <button onClick={() => setSelection(ids)} onDoubleClick={() => setRenaming(g)} title="Click to select · double-click to rename" className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-violet-800">
                                {g} <span className="font-normal text-slate-400">({ids.length})</span>
                              </button>
                            )}
                            <button onClick={() => patchMany(ids, { locked: !allLocked || undefined })} title={allLocked ? "Unlock group" : "Lock group"} className={`rounded p-0.5 ${allLocked ? "text-slate-700" : "text-slate-300 opacity-0 group-hover:opacity-100"}`}>
                              {allLocked ? <Lock size={12} /> : <LockOpen size={12} />}
                            </button>
                            <button onClick={() => patchMany(ids, { hidden: !allHidden || undefined })} title={allHidden ? "Show group" : "Hide group"} className={`rounded p-0.5 ${allHidden ? "text-slate-700" : "text-slate-300 opacity-0 group-hover:opacity-100"}`}>
                              {allHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            <button onClick={() => ungroup(ids)} title="Ungroup" className="rounded p-0.5 text-slate-300 opacity-0 hover:text-red-600 group-hover:opacity-100"><Ungroup size={12} /></button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Elements</h3>
                {query ? (
                  <ul>
                    {Object.values(tree.nodes)
                      .filter((n) => n.label.toLowerCase().includes(query))
                      .map((n) => (
                        <li key={n.id}>
                          <button onClick={() => setSelection([n.id])} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} className={`w-full truncate rounded px-1.5 py-1 text-left text-xs ${selection.includes(n.id) ? "bg-blue-100" : "hover:bg-slate-50"}`}>
                            {n.label}
                          </button>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <ul onDragLeave={(e) => e.currentTarget === e.target && setDrop(null)}>{tree.roots.map((id) => layerRow(id, 0))}</ul>
                )}
              </>
            ) : selection.length === 0 ? (
              <>
                <h2 className="mb-2 font-semibold text-navy">Nothing selected</h2>
                <p className="mb-3 text-xs text-slate-500">
                  Click anything on the graphic, or pick it from <button onClick={() => setPanel("layers")} className="font-semibold text-brand hover:underline">Layers</button>.
                </p>
                <ul className="mb-5 flex flex-col gap-1.5 text-[11px] text-slate-500">
                  <li><b>Something hidden behind another element?</b> <b>Right-click</b> on that spot to list everything there, <b>⌥-click</b> to pick the next one underneath, or use <b>Layers</b>.</li>
                  <li><b>Copy &amp; paste between posts:</b> select something and press <b>⌘C</b>, open another post&apos;s editor and press <b>⌘V</b> (or right-click → Paste here). <b>⌘D</b> duplicates.</li>
                  <li><b>Shift+click</b> selects several elements; <b>⌘G</b> groups them (⇧⌘G ungroups). Click a grouped element to select its whole group, or ⌘-click to pick just that one.</li>
                  <li><b>Drag</b> to move. It snaps to the centre, the edges and other elements. <b>Shift</b> moves in a straight line, <b>⌥ Option</b> turns snapping off.</li>
                  <li>The <b>round corner handle</b> resizes and the <b>top handle</b> rotates. <b>Double-click</b> text to edit it.</li>
                  <li><b>Arrow keys</b> nudge · <b>⌘Z</b> undo · <b>⌘S</b> save · <b>pinch</b> or ⌘ + / − to zoom.</li>
                </ul>
                {hidden.length > 0 && (
                  <section className="mb-5">
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Removed elements</h3>
                    <ul className="flex flex-col gap-1">
                      {hidden.map(([id, s]) => (
                        <li key={id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
                          <span className="truncate text-xs">{s.desc ?? id}</span>
                          <button onClick={() => patchStyle(id, { hidden: undefined })} className="shrink-0 text-xs text-brand hover:underline">Restore</button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            ) : selection.length > 1 ? (
              <>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-1.5 truncate font-semibold text-navy">
                      {wholeGroup ? <><Group size={15} className="text-violet-600" /> {selGroup}</> : `${selection.length} elements selected`}
                    </h2>
                    <p className="truncate text-[11px] text-slate-400">{selection.map(labelOf).join(" · ")}</p>
                  </div>
                  <button onClick={() => setSelection([])} className="text-slate-400 hover:text-slate-700">×</button>
                </div>
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {wholeGroup ? (
                    <>
                      <Chip onClick={() => ungroup(selection)}><Ungroup size={12} /> Ungroup</Chip>
                      <Chip onClick={() => setRenaming(selGroup!)}>Rename</Chip>
                    </>
                  ) : (
                    <Chip onClick={() => makeGroup(selection)} active><Group size={12} /> Group (⌘G)</Chip>
                  )}
                  <Chip onClick={() => patchMany(selection, { locked: !anyLocked || undefined })} active={anyLocked}>
                    {anyLocked ? <Lock size={12} /> : <LockOpen size={12} />} {anyLocked ? "Unlock" : "Lock"}
                  </Chip>
                  <Chip onClick={() => copy(selection)}><Copy size={12} /> Copy</Chip>
                  <Chip onClick={() => duplicate(selection)}><CopyPlus size={12} /> Duplicate</Chip>
                  <Chip danger onClick={() => removeEls(selection)}>
                    <Trash2 size={12} /> Delete
                  </Chip>
                </div>
                {renaming && renaming === selGroup && (
                  <input
                    autoFocus
                    defaultValue={selGroup}
                    onBlur={(e) => renameGroup(selGroup!, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renameGroup(selGroup!, (e.target as HTMLInputElement).value);
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    className="mb-3 w-full rounded-md border border-brand px-2 py-1 text-sm"
                  />
                )}
                <Section title="Position on the canvas">{alignButtons("canvas")}</Section>
                <Section title="Line them up with each other">{alignButtons("each")}</Section>
                <p className="text-[11px] text-slate-400">Drag any of them to move them all · arrow keys nudge all · colours and text are changed one element at a time.</p>
              </>
            ) : sel ? (
              <>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold text-navy">{labelOf(sel)}</h2>
                    <p className="truncate text-[11px] text-slate-400">{selEl ? describe(selEl) : sel}</p>
                  </div>
                  <button onClick={() => setSelection([])} className="text-slate-400 hover:text-slate-700">×</button>
                </div>
                {selStyle.group && (
                  <p className="mb-3 flex items-center gap-1.5 rounded-md bg-violet-50 px-2 py-1.5 text-xs text-violet-800">
                    <Group size={13} /> Part of <b>{selStyle.group}</b>
                    <button onClick={() => setSelection(membersOf(selStyle.group!))} className="ml-auto font-semibold hover:underline">Select group</button>
                  </p>
                )}
                <div className="mb-4 flex flex-wrap gap-1.5">
                  <Chip onClick={() => patchStyle(sel, { locked: !selStyle.locked || undefined })} active={!!selStyle.locked}>
                    {selStyle.locked ? <Lock size={12} /> : <LockOpen size={12} />} {selStyle.locked ? "Locked" : "Lock"}
                  </Chip>
                  {selEl?.parentElement?.closest("[data-el]") && (
                    <Chip onClick={() => setSelection([(selEl.parentElement!.closest("[data-el]") as HTMLElement).dataset.el!])}>Select parent</Chip>
                  )}
                  <Chip onClick={() => copy([sel])}><Copy size={12} /> Copy</Chip>
                  <Chip onClick={() => duplicate([sel])}><CopyPlus size={12} /> Duplicate</Chip>
                  {styles[sel] && <Chip onClick={() => patchStyle(sel, null)}><RotateCcw size={12} /> Reset</Chip>}
                  <Chip danger onClick={() => removeEls([sel])}>
                    <Trash2 size={12} /> Delete
                  </Chip>
                </div>

                {hasText && (
                  <Section title="Text" icon={<Type size={13} />}>
                    {((selSlot && ["text", "textarea"].includes(selSlot.type)) || (!selSlot && listTextOf(sel))) && (
                      <button onClick={() => startEdit(sel)} className="mb-2 w-full rounded-md border border-dashed border-slate-300 px-2 py-1.5 text-left text-xs text-slate-500 hover:border-brand">
                        ✎ Edit the words (or double-click them on the canvas)
                      </button>
                    )}
                    {selSlot?.type === "date" && (
                      <input type="date" value={String(data[sel] ?? "").slice(0, 10)} onChange={(e) => setSlot(sel, e.target.value)} className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1.5" />
                    )}
                    <div className="mb-2 flex items-center gap-2">
                      <span className="w-14 shrink-0 text-xs text-slate-500">Size</span>
                      <Stepper value={Math.round(fontPx)} onChange={setFontPx} step={2} suffix="px" />
                      <select value={WEIGHTS.includes(weight) ? weight : 400} onChange={(e) => patchStyle(sel, { fontWeight: Number(e.target.value) })} className="min-w-0 flex-1 rounded-md border border-slate-300 px-1.5 py-1 text-xs">
                        {WEIGHTS.map((w) => <option key={w} value={w}>{WEIGHT_NAMES[w]}</option>)}
                      </select>
                    </div>
                    <div className="mb-2 flex items-center gap-2">
                      <span className="w-14 shrink-0 text-xs text-slate-500">Align</span>
                      <div className="flex rounded-md border border-slate-300 p-0.5">
                        {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]] as const).map(([a, Icon]) => (
                          <button key={a} onClick={() => patchStyle(sel, { align: a })} title={`Align ${a}`} className={`rounded p-1 ${align === a ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}><Icon size={14} /></button>
                        ))}
                      </div>
                      <button onClick={() => patchStyle(sel, { uppercase: !uppercase })} title="UPPERCASE" className={`rounded-md border p-1.5 ${uppercase ? "border-navy bg-navy text-white" : "border-slate-300 text-slate-600"}`}><CaseUpper size={14} /></button>
                    </div>
                    <Range label="Line height" value={lineHeight} min={0.7} max={2.2} step={0.05} fmt={(v) => v.toFixed(2)} onStart={checkpoint} onChange={(v) => patchStyle(sel, { lineHeight: v }, false)} />
                    <Range label="Letter spacing" value={letterSpacing} min={-0.1} max={0.4} step={0.005} fmt={(v) => `${(v * 100).toFixed(1)}%`} onStart={checkpoint} onChange={(v) => patchStyle(sel, { letterSpacing: v }, false)} />
                    <h4 className="mb-1 mt-3 text-[11px] font-semibold text-slate-500">Colour</h4>
                    <Swatches colors={lib.colors} value={selStyle.color} onPick={(c) => patchStyle(sel, { color: c })} />
                    <p className="mt-1 text-[11px] text-slate-400">*word* = accent highlight · ~text~ = strikethrough</p>
                  </Section>
                )}

                {hasText && sel && !selSlot && !listImage && (() => {
                  const field = fieldAt(allFields, sel);
                  const own = !!field && fields.includes(field);
                  const leaves = field?.leaf !== undefined && selEl ? leavesOf(selEl) : [];
                  return (
                    <Section title="Editable field" icon={<SlidersHorizontal size={13} />}>
                      {!field ? (
                        <button
                          onClick={() => makeField(sel, prompt("Name this field (e.g. Headline, Date):", "")?.trim() ?? "")}
                          className="w-full rounded-md border border-dashed border-slate-300 px-2 py-1.5 text-left text-xs text-slate-500 hover:border-brand"
                        >
                          + Make this text an editable field
                        </button>
                      ) : (
                        <>
                          <p className="text-xs font-medium text-navy">{field.label}</p>
                          {leaves.length > 1 && own && (
                            <label className="mt-1.5 block text-[11px] text-slate-500">
                              Which text in this element
                              <select value={field.leaf} onChange={(e) => setLeaf(sel, Number(e.target.value))} className="mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs">
                                {leaves.map((l, i) => <option key={i} value={i}>{(i === field.leaf ? String(data[field.key] ?? "") : l.textContent?.trim() ?? "").slice(0, 50)}</option>)}
                              </select>
                            </label>
                          )}
                          <label className="mt-1.5 block text-[11px] text-slate-500">
                            Text in this post
                            <textarea rows={2} value={String(data[field.key] ?? "")} onChange={(e) => setSlot(field.key, e.target.value)} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-xs" />
                          </label>
                          {own && <Chip danger onClick={() => removeField(sel)}>Remove field</Chip>}
                        </>
                      )}
                      <p className="mt-1.5 text-[11px] text-slate-400">Fields show up in the Text panel and stay editable when you <b>Save as template</b>.</p>
                    </Section>
                  );
                })()}

                {imageSlot && (
                  <Section title="Image">
                    <div
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes("Files")) {
                          e.preventDefault();
                          setDropImg(true);
                        }
                      }}
                      onDragLeave={() => setDropImg(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDropImg(false);
                        uploadImages(e.dataTransfer.files, imageTarget!);
                      }}
                      onPaste={(e) => e.clipboardData.files.length && uploadImages(e.clipboardData.files, imageTarget!)}
                      className={`mb-2 rounded-lg border-2 border-dashed p-2 text-center text-xs ${dropImg ? "border-brand bg-blue-50" : "border-slate-300"}`}
                    >
                      <input ref={imgInput} type="file" accept="image/*,.svg" multiple hidden onChange={(e) => { uploadImages(e.target.files, imageTarget!); e.target.value = ""; }} />
                      <button type="button" onClick={() => imgInput.current?.click()} disabled={busy === "upload"} className="inline-flex items-center gap-1.5 rounded-md bg-navy px-3 py-1.5 font-semibold text-white hover:bg-brand disabled:opacity-50">
                        <ImagePlus size={14} /> {busy === "upload" ? "Uploading…" : "Upload image"}
                      </button>
                      <p className="mt-1 text-[11px] text-slate-500">or drop / paste an image here</p>
                      <label className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-slate-500">
                        Save to
                        <select value={uploadFolder ?? imageSlot.assetFolder ?? "uploads"} onChange={(e) => setUploadFolder(e.target.value)} className="max-w-[170px] rounded border border-slate-300 px-1 py-0.5 text-[11px]">
                          {[...new Set([imageSlot.assetFolder ?? "uploads", "uploads", ...assetFolders])].map((f) => <option key={f} value={f}>assets/{f}</option>)}
                        </select>
                      </label>
                    </div>
                    <input value={assetQuery} onChange={(e) => setAssetQuery(e.target.value)} placeholder="Search assets…" className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs" />
                    <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto">
                      {filteredAssets.map((a) => (
                        <button
                          key={a}
                          title={a}
                          onClick={() => imageTarget!.set(a)}
                          className={`aspect-square overflow-hidden rounded ring-2 ${imageTarget!.value === a ? "ring-brand" : "ring-transparent hover:ring-slate-300"}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/assets/${a}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </Section>
                )}

                <Section title="Arrange">
                  {alignButtons("canvas")}
                  <div className="mb-3 grid grid-cols-4 gap-1 text-[11px]">
                    <button onClick={() => moveInStack(sel, "front")} className="flex items-center justify-center gap-0.5 rounded-md border border-slate-300 py-1 hover:border-brand" title="Bring to front (of its neighbours)"><ArrowUpToLine size={12} /> Front</button>
                    <button onClick={() => moveInStack(sel, "up")} className="flex items-center justify-center gap-0.5 rounded-md border border-slate-300 py-1 hover:border-brand" title="Bring forward one step"><ArrowUp size={12} /> Up</button>
                    <button onClick={() => moveInStack(sel, "down")} className="flex items-center justify-center gap-0.5 rounded-md border border-slate-300 py-1 hover:border-brand" title="Send backward one step"><ArrowDown size={12} /> Down</button>
                    <button onClick={() => moveInStack(sel, "back")} className="flex items-center justify-center gap-0.5 rounded-md border border-slate-300 py-1 hover:border-brand" title="Send to back (of its neighbours)"><ArrowDownToLine size={12} /> Back</button>
                  </div>
                  <div className="mb-2 grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-500">
                      Move X (% of width)
                      <Stepper value={selStyle.dx ?? 0} step={0.25} onChange={(v) => patchStyle(sel, { dx: round(v, 100) })} disabled={!!selStyle.locked} />
                    </label>
                    <label className="text-[11px] text-slate-500">
                      Move Y (% of height)
                      <Stepper value={selStyle.dy ?? 0} step={0.25} onChange={(v) => patchStyle(sel, { dy: round(v, 100) })} disabled={!!selStyle.locked} />
                    </label>
                  </div>
                  <Range label="Size" value={selStyle.scale ?? 1} min={0.15} max={3} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onStart={checkpoint} onChange={(v) => patchStyle(sel, { scale: v }, false)} disabled={!!selStyle.locked} />
                  <div className="mb-2">
                    <Range
                      label={selStyle.maxWidth ? "Width (% of canvas width)" : "Width: automatic"}
                      value={selStyle.maxWidth ?? (selEl && size.width > 0 ? round((selEl.offsetWidth / size.width) * 100, 10) : 50)}
                      min={3}
                      max={100}
                      step={0.5}
                      fmt={(v) => `${v}%`}
                      onStart={checkpoint}
                      onChange={(v) => setMaxWidth(sel, v, false)}
                      disabled={!!selStyle.locked}
                    />
                    <div className="-mt-1 flex items-center gap-1.5 text-[11px]">
                      {[40, 60, 80, 100].map((p) => (
                        <button key={p} disabled={!!selStyle.locked} onClick={() => setMaxWidth(sel, p)} className={`rounded border px-1.5 py-0.5 ${selStyle.maxWidth === p ? "border-brand bg-blue-50 text-navy" : "border-slate-300 text-slate-600 hover:border-brand"}`}>{p}%</button>
                      ))}
                      {selStyle.maxWidth && <button onClick={() => setMaxWidth(sel, undefined)} className="ml-auto text-brand hover:underline">Automatic</button>}
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">Make the box wider or narrower (it can go wider than its container): long titles wrap inside it. Or drag the handle on the right edge of the selection.</p>
                  </div>
                  <Range label="Rotate" value={selStyle.rotate ?? 0} min={-180} max={180} step={1} fmt={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => patchStyle(sel, { rotate: v || undefined }, false)} disabled={!!selStyle.locked} />
                </Section>

                <Section title="Fill & effects">
                  <Swatches colors={lib.colors} value={selStyle.bg} onPick={(c) => patchStyle(sel, { bg: c })} />
                  <p className="mb-2 mt-1 text-[11px] text-slate-400">Brand palette only. Colours apply to every variation.</p>
                  <Range label="Opacity" value={selStyle.opacity ?? 1} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onStart={checkpoint} onChange={(v) => patchStyle(sel, { opacity: v }, false)} />
                  <Range label="Rounded corners" value={radius} min={0} max={20} step={0.5} fmt={(v) => `${v}`} onStart={checkpoint} onChange={(v) => patchStyle(sel, { radius: v }, false)} />
                </Section>
              </>
            ) : null}

            <section className="mt-2 border-t border-slate-200 pt-3">
              <h3 className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-400">
                Accessibility check
                <span className={issues.length ? "text-amber-600" : "text-emerald-600"}>{issues.length ? `${issues.length} issue${issues.length > 1 ? "s" : ""}` : "All clear"}</span>
              </h3>
              {issues.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {issues.slice(0, 12).map((i, n) => (
                    <li key={n} className="rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                      <b className="font-semibold">{i.type.replace("-", " ")}</b>: {i.el}, {i.detail}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[11px] text-slate-400">Checks contrast, text size, text clipped by the canvas and graphics behind text in this variation.</p>
            </section>
          </div>
        </aside>
      </div>

      {/* Full-screen capture layer while dragging: every move and release lands here, wherever the pointer is. */}
      {gesture && (
        <div
          className={`fixed inset-0 z-[55] ${gesture.mode === "move" ? "cursor-move" : gesture.mode === "resize" ? "cursor-nwse-resize" : gesture.mode === "width" ? "cursor-ew-resize" : "cursor-grabbing"}`}
          onPointerMove={(e) => onGestureMove(e.nativeEvent)}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
          onContextMenu={(e) => {
            e.preventDefault();
            endGesture();
          }}
        />
      )}

      {/* right-click menu: everything under the pointer, top-most first */}
      {menu && (
        <div className="fixed inset-0 z-[58]" onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div
            className="absolute w-64 rounded-xl bg-white p-1.5 text-xs shadow-2xl ring-1 ring-slate-200"
            style={{ left: Math.min(menu.x, window.innerWidth - 270), top: Math.max(8, Math.min(menu.y, window.innerHeight - 110 - menu.ids.length * 30)) }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <p className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400"><MousePointerClick size={12} /> Everything here (front to back)</p>
            {menu.ids.map((id) => (
              <button
                key={id}
                onMouseEnter={() => setHover(id)}
                onMouseLeave={() => setHover(null)}
                onClick={() => {
                  setSelection([id]);
                  setPanel("design");
                  setMenu(null);
                }}
                className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-blue-50 ${selection.includes(id) ? "font-semibold text-navy" : "text-slate-700"}`}
              >
                <span className="min-w-0 flex-1 truncate">{labelOf(id)}</span>
                {styles[id]?.group && <span className="rounded bg-violet-100 px-1 text-[9px] font-semibold text-violet-700">{styles[id]!.group}</span>}
                {styles[id]?.locked && <Lock size={11} className="text-slate-400" />}
              </button>
            ))}
            <div className="mt-1 grid grid-cols-2 gap-1 border-t border-slate-100 pt-1.5">
              <button disabled={!selection.length} onClick={() => { copy(selection); setMenu(null); }} className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">
                <Copy size={12} /> Copy{selection.length > 1 ? ` (${selection.length})` : ""}
              </button>
              <button disabled={!clip} onClick={() => { paste(menu.at); setMenu(null); }} className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">
                <ClipboardPaste size={12} /> Paste here
              </button>
            </div>
            {selection.length === 1 && menu.ids.includes(selection[0]) && (
              <div className="mt-1 grid grid-cols-2 gap-1 border-t border-slate-100 pt-1.5">
                <button onClick={() => { moveInStack(selection[0], "front"); setMenu(null); }} className="rounded-md px-2 py-1.5 text-left hover:bg-slate-100">Bring to front</button>
                <button onClick={() => { moveInStack(selection[0], "back"); setMenu(null); }} className="rounded-md px-2 py-1.5 text-left hover:bg-slate-100">Send to back</button>
              </div>
            )}
          </div>
        </div>
      )}

      {leaving && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/40 p-4" onClick={() => setLeaving(false)}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-navy">Save your changes?</h2>
            <p className="mt-2 text-sm text-slate-600">You edited this post since the last save. If you don&apos;t save, the post stays exactly as it was before.</p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button autoFocus onClick={() => setLeaving(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Keep editing
              </button>
              <button onClick={close} className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
                Discard changes
              </button>
              <button
                disabled={saving}
                onClick={async () => {
                  if (await save()) close();
                }}
                className="rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save and close"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-4 border-t border-slate-100 pt-3">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{icon}{title}</h3>
      {children}
    </section>
  );
}

function Chip({ children, onClick, active, danger }: { children: ReactNode; onClick: () => void; active?: boolean; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${danger ? "bg-red-50 text-red-700 hover:bg-red-100" : active ? "bg-navy text-white" : "border border-slate-300 text-slate-700 hover:border-brand"}`}
    >
      {children}
    </button>
  );
}

/** Number box with − / + buttons, for precise changes without dragging. */
function Stepper({ value, onChange, step, suffix, disabled }: { value: number; onChange: (v: number) => void; step: number; suffix?: string; disabled?: boolean }) {
  // draft only while typing; otherwise always show the live value
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  const commit = () => {
    const n = Number(text);
    if (draft !== null && !Number.isNaN(n) && n !== value) onChange(n);
    setDraft(null);
  };
  return (
    <span className={`flex items-center rounded-md border border-slate-300 ${disabled ? "opacity-40" : ""}`}>
      <button type="button" disabled={disabled} onClick={() => onChange(round(value - step, 100))} className="px-1.5 py-1 text-slate-500 hover:text-navy"><Minus size={12} /></button>
      <input
        value={text}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="w-12 min-w-0 bg-transparent text-center text-xs tabular-nums outline-none"
      />
      {suffix && <span className="pr-1 text-[10px] text-slate-400">{suffix}</span>}
      <button type="button" disabled={disabled} onClick={() => onChange(round(value + step, 100))} className="px-1.5 py-1 text-slate-500 hover:text-navy"><Plus size={12} /></button>
    </span>
  );
}

function Range({ label, value, min, max, step, fmt, onChange, onStart, disabled }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void; onStart: () => void; disabled?: boolean }) {
  return (
    <label className={`mb-2 block text-[11px] text-slate-500 ${disabled ? "opacity-40" : ""}`}>
      <span className="flex justify-between">
        {label}
        <span className="tabular-nums text-slate-700">{fmt(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={Number.isFinite(value) ? value : min} disabled={disabled} onPointerDown={onStart} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#0462D1]" />
    </label>
  );
}

function Swatches({ colors, value, onPick }: { colors: TemplatesResponse["colors"]; value?: string; onPick: (c: string | undefined) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <button onClick={() => onPick(undefined)} title="Theme default" className={`h-6 rounded border px-1.5 text-[10px] ${!value ? "border-brand text-brand" : "border-slate-300 text-slate-500"}`}>
        Auto
      </button>
      {Object.entries(colors).map(([k, c]) => (
        <button
          key={k}
          title={`${c.label} ${c.hex}`}
          onClick={() => onPick(k)}
          className={`h-6 w-6 rounded-full ring-2 ring-offset-1 ${value === k ? "ring-brand" : "ring-transparent"}`}
          style={{ background: c.hex, boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 12%)" }}
        />
      ))}
    </div>
  );
}
