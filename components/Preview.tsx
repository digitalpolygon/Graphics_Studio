"use client";

import { useEffect, useRef, useState } from "react";
import type { RenderSpec, Size } from "@/lib/client";

/**
 * Live preview: renders the template server-side (same HTML the exporter screenshots)
 * and shows it in a sandboxed iframe scaled to fit the container width. It renders only once scrolled near the
 * viewport, so long grids don't render every template at once.
 */
export default function Preview({
  spec,
  size,
  className = "",
  debounceMs = 120,
  onFrame,
}: {
  spec: RenderSpec;
  size: Pick<Size, "width" | "height">;
  className?: string;
  debounceMs?: number;
  onFrame?: (iframe: HTMLIFrameElement) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState("");
  const [boxW, setBoxW] = useState(0);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState(false);
  const key = JSON.stringify(spec);

  useEffect(() => {
    if (seen || !box.current) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: "400px" });
    io.observe(box.current);
    return () => io.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!seen) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: key,
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error((await res.json()).error ?? res.statusText);
        setHtml(await res.text());
        setError("");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      }
    }, debounceMs);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, debounceMs, seen]);

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setBoxW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const scale = boxW ? boxW / size.width : 0;

  return (
    <div ref={box} className={`relative w-full overflow-hidden bg-white ${className}`} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {html && scale > 0 && (
        <iframe
          ref={frame}
          title="preview"
          srcDoc={html}
          onLoad={() => frame.current && onFrame?.(frame.current)}
          sandbox="allow-same-origin allow-scripts"
          className="absolute top-0 left-0 border-0 origin-top-left pointer-events-none"
          style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
        />
      )}
      {!html && !error && <div className="absolute inset-0 animate-pulse bg-slate-100" />}
      {error && <div className="absolute inset-0 grid place-items-center p-4 text-xs text-red-600">{error}</div>}
    </div>
  );
}
