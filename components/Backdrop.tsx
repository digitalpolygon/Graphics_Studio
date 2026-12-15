"use client";

import { useEffect, useRef } from "react";

// The app's navy, blue and orange, faint enough to sit behind cards and text.
const COLORS = ["2 25 74", "4 98 209", "248 104 3"];
const LINK = 130; // px: particles closer than this are joined by a line

/**
 * The app's background: soft brand-coloured glows plus a slow particle field behind every page.
 * Cheap by design: one canvas, ~1 particle per 22k px² (capped), paused while the tab is hidden,
 * and a single still frame when the user prefers reduced motion.
 */
export default function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = { x: -1e4, y: -1e4 };
    let w = 0, h = 0, raf = 0;
    let dots: { x: number; y: number; vx: number; vy: number; r: number; c: string }[] = [];

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas!.clientWidth;
      h = canvas!.clientHeight;
      canvas!.width = w * dpr;
      canvas!.height = h * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(90, Math.round((w * h) / 22_000));
      dots = Array.from({ length: n }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
        r: 1 + Math.random() * 1.8,
        c: COLORS[i % 7 === 0 ? 2 : i % 2],
      }));
    }

    function frame() {
      ctx!.clearRect(0, 0, w, h);
      for (const d of dots) {
        if (!still) {
          // drift, and ease gently away from the pointer
          const dx = d.x - mouse.x, dy = d.y - mouse.y, dist = Math.hypot(dx, dy);
          if (dist < 120) {
            d.vx += (dx / dist) * 0.02;
            d.vy += (dy / dist) * 0.02;
          }
          d.vx = Math.max(-0.6, Math.min(0.6, d.vx * 0.995));
          d.vy = Math.max(-0.6, Math.min(0.6, d.vy * 0.995));
          d.x = (d.x + d.vx + w) % w;
          d.y = (d.y + d.vy + h) % h;
        }
        ctx!.beginPath();
        ctx!.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx!.fillStyle = `rgb(${d.c} / 0.35)`;
        ctx!.fill();
      }
      ctx!.lineWidth = 0.6;
      for (let i = 0; i < dots.length; i++) {
        for (let j = i + 1; j < dots.length; j++) {
          const a = dots[i], b = dots[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist > LINK) continue;
          ctx!.strokeStyle = `rgb(4 98 209 / ${0.12 * (1 - dist / LINK)})`;
          ctx!.beginPath();
          ctx!.moveTo(a.x, a.y);
          ctx!.lineTo(b.x, b.y);
          ctx!.stroke();
        }
      }
      if (!still && !document.hidden) raf = requestAnimationFrame(frame);
    }

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    };
    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    const onResize = () => {
      resize();
      if (still) frame();
    };

    resize();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-brand/15 blur-3xl" />
      <div className="absolute -right-32 top-1/3 h-[28rem] w-[28rem] rounded-full bg-accent/10 blur-3xl" />
      <div className="absolute -bottom-48 left-1/3 h-[30rem] w-[30rem] rounded-full bg-navy/10 blur-3xl" />
      <canvas ref={ref} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
