"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

/* ---------------------------------------------------------------- toasts */

type Toast = { id: number; kind: "ok" | "err" | "info"; text: string };
const ToastCtx = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

/* ---------------------------------------------------------------- confirm dialog */

type ConfirmOpts = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** If set, the user must type this exact text to enable the confirm button. */
  typeToConfirm?: string;
};
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState("");
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "err" ? 7000 : 3500);
  }, []);

  const confirm = useCallback(
    (o: ConfirmOpts) =>
      new Promise<boolean>((resolve) => {
        setTyped("");
        setDialog({ ...o, resolve });
      }),
    [],
  );

  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const canConfirm = !dialog?.typeToConfirm || typed.trim() === dialog.typeToConfirm;

  return (
    <ToastCtx.Provider value={toast}>
      <ConfirmCtx.Provider value={confirm}>
        {children}
        {dialog && (
          <div className="fixed inset-0 z-[100] grid animate-fade place-items-center bg-navy/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
            <div role="alertdialog" aria-modal className="w-full max-w-md animate-pop rounded-2xl bg-white p-6 shadow-2xl">
              <div className="flex gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${dialog.danger ? "bg-red-50 text-red-600" : "bg-blue-50 text-brand"}`}>
                  {dialog.danger ? <AlertTriangle size={20} /> : <Info size={20} />}
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-navy">{dialog.title}</h2>
                  {dialog.body && <div className="mt-1 text-sm text-slate-600">{dialog.body}</div>}
                </div>
              </div>
              {dialog.typeToConfirm && (
                <label className="mt-4 block text-sm text-slate-600">
                  Type <b className="font-mono text-red-600">{dialog.typeToConfirm}</b> to confirm
                  <input
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && canConfirm && close(true)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono focus:border-red-500 focus:outline-none"
                  />
                </label>
              )}
              <div className="mt-6 flex justify-end gap-2">
                <button autoFocus={!dialog.typeToConfirm} onClick={() => close(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button
                  disabled={!canConfirm}
                  onClick={() => close(true)}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 ${dialog.danger ? "bg-red-600 hover:bg-red-700" : "bg-navy hover:bg-brand"}`}
                >
                  {dialog.confirmLabel ?? "Confirm"}
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="pointer-events-none fixed bottom-[calc(1rem+var(--queue-h,0px))] right-4 z-[110] flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex max-w-sm animate-toast items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-lg ring-1 ${
                t.kind === "err" ? "bg-red-50 text-red-800 ring-red-200" : t.kind === "info" ? "bg-white text-slate-700 ring-slate-200" : "bg-navy text-white ring-navy"
              }`}
            >
              {t.kind === "err" ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
              <span className="flex-1">{t.text}</span>
              <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} className="opacity-60 hover:opacity-100">
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

/* ---------------------------------------------------------------- small building blocks */

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "accent" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" }) {
  const v = {
    primary: "bg-navy text-white shadow-sm hover:bg-brand hover:shadow-md hover:shadow-brand/25",
    accent: "bg-gradient-to-r from-accent to-orange-500 text-white shadow-sm shadow-accent/30 hover:shadow-md hover:shadow-accent/40 hover:brightness-110",
    secondary: "bg-white text-slate-700 ring-1 ring-slate-300 hover:ring-brand hover:text-navy",
    ghost: "text-slate-600 hover:bg-slate-100",
    danger: "bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50",
  }[variant];
  const s = size === "sm" ? "px-2.5 py-1 text-xs gap-1" : "px-3.5 py-2 text-sm gap-1.5";
  return <button {...props} className={`inline-flex items-center justify-center rounded-lg font-medium transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 ${v} ${s} ${className}`} />;
}

/* ---------------------------------------------------------------- page chrome (one look for every page) */

type IconType = React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;

/** The sticky frosted header at the top of a page: icon, title, one-line description, actions, then optional tabs/filters. */
export function PageHeader({ icon: Icon, title, description, actions, children }: {
  icon: IconType;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={`glass sticky top-0 z-20 border-b border-slate-200/70 px-8 pt-5 ${children ? "" : "pb-5"}`}>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex min-w-[20rem] flex-1 items-center gap-3.5">
          <PageIcon icon={Icon} />
          <div className="min-w-0">
            <h1 className="bg-gradient-to-r from-navy via-brand to-accent bg-clip-text text-2xl font-bold tracking-tight text-transparent">{title}</h1>
            {description && <p className="max-w-3xl text-sm text-slate-500">{description}</p>}
          </div>
        </div>
        {actions && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-4 flex flex-wrap items-end justify-between gap-3">{children}</div>}
    </header>
  );
}

/** The gradient icon tile used by page and panel titles. */
export function PageIcon({ icon: Icon, small }: { icon: IconType; small?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-navy to-brand text-white shadow-md shadow-brand/25 ${small ? "h-8 w-8" : "h-11 w-11"}`}>
      <Icon size={small ? 16 : 20} strokeWidth={2} />
    </span>
  );
}

/** Underlined tabs for a page header; the orange underline slides to the chosen tab. */
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={`relative flex items-center gap-2 px-3 pb-3 text-sm font-medium transition-colors ${on ? "text-navy" : "text-slate-500 hover:text-navy"}`}
          >
            {o.label}
            {o.count !== undefined && (
              <span className={`rounded-full px-1.5 text-[11px] tabular-nums transition-colors ${on ? "bg-navy text-white" : "bg-slate-100 text-slate-500"}`}>{o.count}</span>
            )}
            <span className={`absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-gradient-to-r from-accent to-orange-400 transition-transform duration-300 ${on ? "scale-x-100" : "scale-x-0"}`} />
          </button>
        );
      })}
    </div>
  );
}

/** The left column of pages with their own sub-navigation (Templates, Gallery, Settings). */
export function SidePanel({ icon, title, action, children, className = "w-64" }: { icon: IconType; title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <nav className={`glass sticky top-0 flex h-screen shrink-0 flex-col gap-1 overflow-y-auto border-r border-slate-200/70 p-4 ${className}`}>
      <div className="mb-4 flex items-center gap-2.5">
        <PageIcon icon={icon} small />
        <h1 className="flex-1 text-lg font-bold tracking-tight text-navy">{title}</h1>
        {action}
      </div>
      {children}
    </nav>
  );
}

/** One entry in a SidePanel. */
export function SideItem({ on, onClick, children, className = "" }: { on: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-left text-sm transition-all duration-200 ${on ? "bg-navy text-white shadow-md shadow-navy/20" : "text-slate-700 hover:translate-x-0.5 hover:bg-white/80"} ${className}`}
    >
      {children}
    </button>
  );
}

/** A pill switch between a few options (filters, formats, view modes). */
export function Segmented<T extends string>({ value, options, onChange, title }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; title?: string }) {
  return (
    <div title={title} className="inline-flex rounded-lg bg-slate-100/90 p-0.5 text-sm ring-1 ring-slate-200/60">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition-all duration-200 ${value === v ? "bg-white text-navy shadow-sm" : "text-slate-500 hover:text-navy"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Shown while a page loads its data. */
export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="grid min-h-[60vh] animate-fade place-items-center">
      <span className="flex items-center gap-2.5 rounded-full bg-white/80 px-4 py-2 text-sm font-medium text-slate-500 shadow-sm ring-1 ring-slate-200">
        <Loader2 size={16} className="animate-spin text-brand" /> {label}
      </span>
    </div>
  );
}

/** A floating bar at the bottom of the screen with actions for the selected items. */
export function SelectionBar({ count, noun = "item", onClear, children }: { count: number; noun?: string; onClear: () => void; children: ReactNode }) {
  if (!count) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4" style={{ paddingLeft: "calc(var(--nav-w, 14rem) + 1rem)" }}>
      <div role="toolbar" aria-label="Selection" className="pointer-events-auto flex animate-rise flex-wrap items-center gap-2 rounded-2xl bg-navy/95 p-2 pl-4 text-white shadow-2xl shadow-navy/40 ring-1 ring-white/10 backdrop-blur">
        <span key={count} className="animate-pop text-sm font-semibold tabular-nums">{count} {noun}{count === 1 ? "" : "s"} selected</span>
        <button onClick={onClear} className="mr-1 rounded-md px-2 py-1 text-xs text-white/60 transition hover:bg-white/10 hover:text-white" title="Clear selection (Esc)">Clear</button>
        <span className="h-6 w-px bg-white/15" />
        {children}
      </div>
    </div>
  );
}
