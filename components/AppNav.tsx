"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, ViewTransition } from "react";
import { Check, ChevronsUpDown, Clapperboard, Images, LayoutGrid, LogOut, LayoutTemplate, Newspaper, Palette, PanelLeftClose, PanelLeftOpen, Plus, Presentation, Settings, Shirt, Sparkles } from "lucide-react";

const NAV = [
  { href: "/generate", label: "Create", icon: Sparkles },
  { href: "/blog", label: "Blog posts", icon: Newspaper },
  // made and rendered on a computer (needs ffmpeg); the live app shows the pushed videos
  { href: "/videos", label: "Videos", icon: Clapperboard },
  { href: "/posts", label: "Posts", icon: LayoutGrid },
  { href: "/library", label: "Templates", icon: LayoutTemplate },
  { href: "/merch", label: "Merch & print", icon: Shirt },
  { href: "/speaker-kit", label: "Speaker kit", icon: Presentation },
  { href: "/gallery", label: "Gallery", icon: Images },
  { href: "/brands", label: "Brands", icon: Palette },
  { href: "/settings", label: "Settings", icon: Settings },
];

type BrandSummary = { id: string; name: string; logo: { main?: string; mark?: string; stacked?: string }; colors: Record<string, { hex: string }> };

/* Collapsed or not, remembered in this browser (a per-viewer convenience: it renders expanded without storage). */
const KEY = "studio.navCollapsed";
const listeners = new Set<() => void>();
const readCollapsed = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
function setCollapsed(v: boolean) {
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {}
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export default function AppNav() {
  const path = usePathname();
  const router = useRouter();
  const [auth, setAuth] = useState(false);
  const [brands, setBrands] = useState<{ active: string; brands: BrandSummary[] } | null>(null);
  const [menu, setMenu] = useState(false);
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  useEffect(() => {
    fetch("/api/auth/login").then((r) => r.json()).then((r) => setAuth(!!r.enabled), () => {});
  }, []);
  // the brand switcher; the Brands page announces changes
  useEffect(() => {
    const load = () => fetch("/api/brands").then((r) => r.json()).then(setBrands, () => {});
    load();
    window.addEventListener("brands-changed", load);
    return () => window.removeEventListener("brands-changed", load);
  }, []);
  // other fixed UI (the selection bar) centres itself in the space next to the sidebar
  useEffect(() => {
    document.documentElement.style.setProperty("--nav-w", collapsed ? "4.25rem" : "14rem");
  }, [collapsed]);
  // Ctrl/⌘ + \ toggles the sidebar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "\\" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setCollapsed(!readCollapsed());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (path === "/login") return null;

  async function switchBrand(id: string) {
    setMenu(false);
    if (id === brands?.active) return;
    await fetch("/api/brands", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: id }) });
    // every page loads its posts, templates and previews for the active brand
    window.location.reload();
  }
  const current = brands?.brands.find((b) => b.id === brands.active);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }
  // labels fade out and stay put, so the icons don't move while the width animates
  const label = `whitespace-nowrap transition-opacity duration-200 ${collapsed ? "pointer-events-none opacity-0" : "opacity-100"}`;
  return (
    <aside
      className={`sticky top-0 z-30 flex h-screen shrink-0 flex-col overflow-hidden bg-gradient-to-b from-navy via-navy to-[#06246a] px-3 py-5 text-white shadow-xl shadow-navy/20 transition-[width] duration-300 ease-out ${collapsed ? "w-[4.25rem]" : "w-56"}`}
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand/40 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 -left-10 h-48 w-48 rounded-full bg-accent/25 blur-3xl" />
      <Link href="/generate" title={collapsed ? "Graphics Studio" : undefined} className="group relative mb-5 flex items-center gap-2.5 px-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" className="h-9 w-9 shrink-0 rounded-lg transition duration-500 group-hover:rotate-[-8deg] group-hover:scale-110" />
        <span className={`leading-tight ${label}`}>
          <b className="block text-[15px]">Graphics</b>
          <span className="block text-xs font-medium text-orange-300">Studio</span>
        </span>
      </Link>
      <div className="relative mb-5">
        <button
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          title={collapsed ? `Brand: ${current?.name ?? "…"}` : "Switch brand"}
          className="flex w-full items-center gap-2.5 rounded-lg bg-white/10 px-1.5 py-1.5 text-left ring-1 ring-white/15 transition hover:bg-white/15"
        >
          <BrandIcon brand={current} />
          <span className={`min-w-0 flex-1 ${label}`}>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-white/50">Brand</span>
            <span className="block truncate text-sm font-semibold">{current?.name ?? "…"}</span>
          </span>
          <ChevronsUpDown size={14} className={`shrink-0 text-white/60 ${label}`} />
        </button>
        {menu && brands && (
          <div className="fixed z-50 mt-1 w-56 rounded-lg bg-white p-1 text-sm text-slate-700 shadow-xl ring-1 ring-slate-200">
            {brands.brands.map((b) => (
              <button key={b.id} onClick={() => switchBrand(b.id)} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-slate-100">
                <BrandIcon brand={b} light />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                {b.id === brands.active && <Check size={14} className="text-emerald-600" />}
              </button>
            ))}
            <div className="my-1 h-px bg-slate-100" />
            <Link href="/brands" onClick={() => setMenu(false)} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-slate-600 hover:bg-slate-100">
              <Plus size={14} className="mx-1.5" /> Add or edit brands
            </Link>
          </div>
        )}
      </div>
      <nav className="relative flex flex-col gap-1">
        {NAV.map(({ href, label: text, icon: Icon }) => {
          const on = path === href || path.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              title={collapsed ? text : undefined}
              aria-label={text}
              className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${on ? "text-navy" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
            >
              {/* one highlight, morphed from the old link to the new one on navigation (globals.css: .nav-morph) */}
              {on && (
                <ViewTransition name="nav-active" share="nav-morph" default="none">
                  <span className="absolute inset-0 rounded-lg bg-white shadow-lg shadow-black/20" />
                </ViewTransition>
              )}
              <Icon size={18} strokeWidth={on ? 2.2 : 1.8} className="relative shrink-0 transition-transform duration-300 group-hover:scale-110" />
              <span className={`relative ${label}`}>{text}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto" />
      <div className="relative flex flex-col gap-1">
        {auth && (
          <button onClick={signOut} title={collapsed ? "Sign out" : undefined} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/10 hover:text-white">
            <LogOut size={16} className="shrink-0" /> <span className={label}>Sign out</span>
          </button>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar (Ctrl/⌘ + \\)" : "Collapse sidebar (Ctrl/⌘ + \\)"}
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white"
        >
          {collapsed ? <PanelLeftOpen size={16} className="shrink-0" /> : <PanelLeftClose size={16} className="shrink-0" />}
          <span className={label}>Collapse sidebar</span>
        </button>
      </div>
    </aside>
  );
}

/** A brand's mark or logo on a white tile, or its initial on its primary colour. */
function BrandIcon({ brand, light }: { brand?: BrandSummary; light?: boolean }) {
  const src = brand && (brand.logo.mark ?? brand.logo.stacked ?? brand.logo.main);
  if (src)
    return (
      <span className={`grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md bg-white p-1 ${light ? "ring-1 ring-slate-200" : ""}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/assets/${src}`} alt="" className="max-h-full max-w-full object-contain" />
      </span>
    );
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-sm font-bold text-white" style={{ background: brand?.colors.primary?.hex ?? "#4F46E5" }}>
      {brand?.name.trim().charAt(0).toUpperCase() ?? ""}
    </span>
  );
}
