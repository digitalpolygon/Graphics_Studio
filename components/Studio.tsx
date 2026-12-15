"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Preview from "./Preview";
import { useToast } from "./ui";
import { defaultsOf, download, fetchJson, sizesFor, type Design, type TemplatesResponse } from "@/lib/client";

/** Template page: preview Light/Dark/Mixed at any size, export, or open it in the canvas editor. */
export default function Studio({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const [res, setRes] = useState<TemplatesResponse | null>(null);
  const [data, setData] = useState<Record<string, unknown>>({});
  const [sizeId, setSizeId] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    fetchJson<TemplatesResponse>("/api/templates").then((r) => {
      setRes(r);
      setSizeId(r.settings.defaultSize);
      const t = r.templates.find((x) => x.id === id);
      if (t) setData(defaultsOf(t));
    });
  }, [id]);

  if (!res) return <div className="p-8 text-slate-500">Loading…</div>;
  const meta = res.templates.find((t) => t.id === id);
  if (!meta) return <div className="p-8">Template not found. <Link href="/posts?tab=templates" className="text-brand underline">Back</Link></div>;
  const sizes = sizesFor(res.settings.sizes, "social");
  const size = sizes.find((s) => s.id === sizeId) ?? sizes[0];
  const variations = res.settings.variations;

  async function customize(variation = variations[0]) {
    setBusy("customize");
    const d = await fetchJson<Design>("/api/designs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: id, sizeId }),
    });
    router.push(`/generate?d=${d.id}&edit=${variation}`);
  }

  async function exportOne(variation: string, format: "png" | "jpg" | "html") {
    setBusy(`${variation}-${format}`);
    try {
      await download({ templateId: id, data, sizeId, variation, format });
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex min-h-screen">
      <section className="flex-1 min-w-0 p-8">
        <Link href="/posts?tab=templates" className="text-sm text-brand hover:underline">← Templates</Link>
        <header className="mt-2 mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-navy">{meta.name}</h1>
            <p className="text-sm text-slate-500 max-w-2xl">{meta.description}</p>
          </div>
          <div className="flex items-center gap-3">
          <button onClick={() => customize()} disabled={!!busy} className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy === "customize" ? "Opening…" : "Customize on canvas"}
          </button>
          <label className="text-sm text-slate-600">
            Size{" "}
            <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} className="ml-1 rounded-md border border-slate-300 bg-white px-2 py-1.5">
              {sizes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.width}×{s.height})
                </option>
              ))}
            </select>
          </label>
          </div>
        </header>

        <div className={`grid gap-6 ${size.width / size.height > 1.3 ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1 lg:grid-cols-3"}`}>
          {variations.map((v) => (
            <figure key={v} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <Preview spec={{ templateId: id, data, sizeId, variation: v }} size={size} className="rounded-md ring-1 ring-slate-100" />
              <figcaption className="mt-3 flex items-center justify-between">
                <span className="text-sm font-semibold capitalize text-navy">{v}</span>
                <span className="flex gap-1">
                  {(["png", "jpg", "html"] as const).map((f) => (
                    <button
                      key={f}
                      disabled={!!busy}
                      onClick={() => exportOne(v, f)}
                      className="rounded-md bg-navy px-2.5 py-1 text-xs font-medium uppercase text-white hover:bg-brand disabled:opacity-50"
                    >
                      {busy === `${v}-${f}` ? "…" : f}
                    </button>
                  ))}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
        <p className="mt-4 text-xs text-slate-400">PNG and JPG export at {res.settings.exportScale}× ({size.width * res.settings.exportScale}×{size.height * res.settings.exportScale}px).</p>
      </section>

    </div>
  );
}
